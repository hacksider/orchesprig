import { randomUUID } from 'node:crypto';
import { executionOrder, Invalid } from '../public/graph.js';

const stop = new Set('a an i me my you your we do does how what where when why can is am are this that to of for the and on in it with please'.split(' '));
function tokens(text) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(s => !stop.has(s)));
}

export function retrieve(docs, collection, query, limit) {
  const words = tokens(query);
  return docs.filter(d => d.collection === collection).map(doc => {
    const title = tokens(doc.title), body = tokens(doc.body);
    let score = 0;
    for (const word of words) score += (title.has(word) ? 3 : 0) + (body.has(word) ? 1 : 0);
    return { ...doc, score };
  }).filter(d => d.score).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit);
}

function render(template, input, context) {
  if (!template.trim()) throw new Invalid('Enter a template.');
  if (/{{\s*context\s*}}/.test(template) && !context)
    throw new Invalid('The template uses {{context}}. Connect a Knowledge Base or remove this placeholder.');
  return template.replace(/{{\s*(input|context)\s*}}/g, (_, key) => key === 'input' ? input : context);
}

function transform(config, input) {
  switch (config.operation) {
    case 'Uppercase': return input.toUpperCase();
    case 'Lowercase': return input.toLowerCase();
    case 'Trim': return input.trim();
    case 'Word count': return String(input.match(/\S+/gu)?.length || 0);
    case 'Template': return render(config.template, input);
  }
}

async function evaluate(n, args, { store, adapters, origin, docs, databases }) {
  const c = n.config, input = args.input;
  switch (n.type) {
    case 'input':
      if (!c.message.trim()) throw new Invalid('Enter a message in ' + n.name + '.');
      return { output: c.message };
    case 'model':
      adapters.checkModel(c);
      return { output: c.provider === 'template' ? 'Local template · no AI inference' : 'Local model · ' + c.model };
    case 'knowledge': {
      const count = docs.filter(d => d.collection === c.collection).length;
      return { output: c.collection + ' · ' + count + ' articles available for keyword retrieval' };
    }
    case 'agent': {
      const { model, knowledge } = args;
      const matches = knowledge ? retrieve(docs, knowledge.collection, input, knowledge.limit) : [];
      if (knowledge && !matches.length)
        throw new Invalid('No matching articles in ' + knowledge.collection + '. Try another query or add a document in Integrations.');
      const context = matches.map(d => d.title + '\n' + d.body).join('\n\n');
      const prompt = render(c.template, input, context);
      if (prompt.length > 32000) throw new Invalid('Rendered template is too large. Shorten it or use fewer articles.');
      const output = model.provider === 'template' ? prompt : await adapters.complete(model, prompt, input);
      return { output, sources: matches.map(d => d.title), mode: model.provider === 'template' ? 'Local template' : model.model };
    }
    case 'transform': return { output: transform(c, input) };
    case 'database': {
      if (c.source) return databases.lookup(c,input);
      const order = store.order(input.trim().toUpperCase());
      if (!order) throw new Invalid('Order not found. Use ORD-1042, ORD-1043 or ORD-1044.');
      return { output: c.field === 'Order details' ? JSON.stringify(order) :
        c.field === 'Order status' ? order.status : order.tracking ?? 'Not assigned' };
    }
    case 'api': return { output: JSON.stringify(await adapters.localAPI(origin, c.route, input)) };
    case 'search': {
      const results = await adapters.search(c, input);
      return { output: JSON.stringify(results), provider: adapters.config.search, results };
    }
    case 'output': {
      if (c.format === 'Text') return { output: input };
      try { return { output: JSON.stringify(JSON.parse(input), null, 2) }; }
      catch { throw new Invalid('Input is not valid JSON. Choose Text in the output settings.'); }
    }
  }
}

function elapsed(start) { return Math.round((performance.now() - start) * 100) / 100; }
export async function execute(workflow, services) {
  const { id, name, revision, graph } = workflow;
  const start = performance.now();
  const run = { id: randomUUID(), workflow: id, name, revision, started: Date.now(), status: 'succeeded', steps: [] };
  const values = new Map();
  let step, since, size = 0;
  try {
    const ordered = executionOrder(graph);
    // Preflight every opt-in before any outbound request, including on parallel branches.
    for (const n of ordered) {
      if (n.type !== 'model' && n.type !== 'search') continue;
      since = performance.now();
      step = { id:n.id, name:n.name, type:n.type };
      if (n.type === 'search') services.adapters.checkSearch(n.config);
      if (n.type === 'model') services.adapters.checkModel(n.config);
      step = null;
    }
    const context = { ...services, docs: services.store.documents() };
    for (const n of ordered) {
      since = performance.now();
      const args = {};
      for (const e of graph.edges.filter(e => e.to === n.id)) args[e.port] = values.get(e.from);
      step = { id: n.id, name: n.name, type: n.type, input: args.input };
      if (n.type === 'output') step.sourceId = graph.edges.find(e => e.to === n.id).from;
      if (since - start > 60000) throw new Invalid('Run time limit reached.');
      const result = await evaluate(n, args, context);
      size += result.output.length;
      if (result.output.length > 32000 || size > 256000)
        throw new Invalid('Output is too large. Shorten the input or reduce the number of results.');
      values.set(n.id, ['model', 'knowledge'].includes(n.type) ? n.config : result.output);
      run.steps.push({ ...step, ...result, status: 'succeeded', duration: elapsed(since) });
      step = null;
    }
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    run.status = 'failed';
    run.error = error.message;
    if (step) run.steps.push({ ...step, error: error.message, status: 'failed', duration: elapsed(since) });
  }
  run.duration = elapsed(start);
  services.store.record(run);
  return run;
}
