import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Invalid, sample, validateLookup } from './public/graph.js';
import { openStore } from './lib/store.js';
import { providers } from './lib/providers.js';
import { execute } from './lib/execute.js';
import { databaseService } from './lib/databases.js';
import { detectedEngines } from './lib/readers.js';

const assets = new Map([
  ['/', 'text/html'], ['/style.css', 'text/css'], ['/sprig.svg', 'image/svg+xml'],
  ...['app', 'canvas', 'graph', 'icons', 'views'].map(name => ['/' + name + '.js', 'text/javascript'])
]);
async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
    throw new Invalid('Send a JSON request.', 415);
  const buffers = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1024 * 1024) throw new Invalid('Request is too large.', 413);
    buffers.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(buffers).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Invalid body */ }
  throw new Invalid('Expected a JSON object.');
}

export function createApp({ file = fileURLToPath(new URL('./.orchesprig/workspace.sqlite', import.meta.url)), ...settings } = {}) {
  const adapters = providers(settings);
  const store = openStore(file);
  const databases = databaseService(store, file, settings.readOdbc);
  const busy = new Set();
  const server = createServer(async (req, res) => {
    const send = (data, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const { method, headers } = req;
      const port = server.address().port;
      const origin = 'http://127.0.0.1:' + port;
      if (!['127.0.0.1:' + port, 'localhost:' + port].includes(headers.host) ||
          (headers.origin && headers.origin !== 'http://' + headers.host))
        throw new Invalid('Use the local workspace origin.', 403);
      const path = new URL(req.url, origin).pathname;
      if (method === 'GET' && assets.has(path)) {
        const file = path === '/' ? '/index.html' : path;
        const body = await readFile(new URL('./public' + file, import.meta.url));
        res.writeHead(200, { 'Content-Type': assets.get(path) + '; charset=utf-8' });
        return res.end(body);
      }
      if (method === 'GET') {
        if (path === '/api/workspace') return send({ workflows: store.list(), runs: store.history(),
          documents: store.documents(), providers: adapters.config, databases: databases.list() });
        const flow = path.match(/^\/api\/workflows\/([\w-]+)$/);
        if (flow) return send(store.get(flow[1]));
        const run = path.match(/^\/api\/runs\/([\w-]+)$/);
        if (run) return send(store.run(run[1]));
      }
      if (['POST','PUT','DELETE'].includes(method)) {
        const body = await readBody(req);
        const source = path.match(/^\/api\/databases\/([\w-]+)$/);
        if (source && method === 'DELETE') {
          databases.disconnect(source[1]);
          return send(databases.list());
        }
        if (method === 'POST') {
          if (path === '/api/databases/drivers') return send(await (settings.detectDrivers || detectedEngines)());
          if (path === '/api/databases') {
            const id = await databases.connect(body);
            return send({id,databases:databases.list()},201);
          }
          const preview = path.match(/^\/api\/databases\/([\w-]+)\/preview$/);
          if (preview) {
            validateLookup(body.config);
            if (body.config.source!==preview[1] || typeof body.input!=='string' || body.input.length>4000)
              throw new Invalid('Check the database and enter a search value of up to 4,000 characters.');
            return send(await databases.lookup({...body.config,rowLimit:Math.min(5,body.config.rowLimit)},body.input));
          }
          const refresh = path.match(/^\/api\/databases\/([\w-]+)\/refresh$/);
          if (refresh) {
            await databases.refresh(refresh[1]);
            return send(databases.list());
          }
          if (path === '/api/tools/time') return send({ utc: new Date().toISOString() });
          if (path === '/api/tools/statistics') {
            if (typeof body.input !== 'string') throw new Invalid('Expected text.');
            return send({ characters: [...body.input].length, words: body.input.match(/\S+/gu)?.length || 0 });
          }
          if (path === '/api/documents') {
            store.addDocument(body);
            return send(store.documents(), 201);
          }
          if (path === '/api/workflows') {
            if (body.graph === undefined && !['support','orders','search','empty'].includes(body.kind))
              throw new Invalid('Choose a workflow template.');
            return send(store.create(body.name, body.graph === undefined ? sample(body.kind) : body.graph), 201);
          }
          const run = path.match(/^\/api\/workflows\/([\w-]+)\/runs$/);
          if (run) {
            const id = run[1];
            const workflow = store.checkRevision(id, body.revision);
            if (busy.has(id)) throw new Invalid('This workflow is already running.', 409);
            busy.add(id);
            try { return send(await execute(workflow, { adapters, store, origin, databases }), 201); }
            finally { busy.delete(id); }
          }
        }
        const flow = path.match(/^\/api\/workflows\/([\w-]+)$/);
        if (flow && method === 'PUT') return send(store.save(flow[1], body));
        if (flow && method === 'DELETE') {
          if (busy.has(flow[1])) throw new Invalid('Wait for this run to finish.', 409);
          store.remove(flow[1], body.revision);
          return send({ removed: true });
        }
        const article = path.match(/^\/api\/documents\/(\d+)$/);
        if (article && method === 'DELETE') {
          store.deleteDocument(Number(article[1]));
          return send(store.documents());
        }
      }
      throw new Invalid('Not found.', 404);
    } catch (error) {
      if (error instanceof Invalid) return send({ error: error.message }, error.status);
      console.error(error);
      send({ error: 'Local server error. Check the Node console.' }, 500);
    }
  });
  server.on('close', () => store.close());
  return server;
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 4317);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be 1–65535.');
  const server = createApp({ searchUrl: process.env.ORCHESPRIG_SEARCH_URL, modelUrl: process.env.ORCHESPRIG_MODEL_URL });
  server.listen(port, '127.0.0.1', () => console.log('Orchesprig running at http://127.0.0.1:' + port));
}
