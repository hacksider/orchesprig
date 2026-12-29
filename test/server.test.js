import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../server.js';
import { node, sample, executionOrder } from '../public/graph.js';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.listening && new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
async function workspace(t, options = {}) {
  const server = createApp({ file: ':memory:', ...options });
  const base = await listen(t, server);
  async function api(path, method = 'GET', body, expected = method === 'POST' ? 201 : 200) {
    const response = await fetch(base + '/api/' + path, { method,
      body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  }
  const info = await api('workspace');
  const path = 'workflows/' + info.workflows[0].id;
  let flow = await api(path);
  return { base, api, info, path, server, flow,
    async save(graph) { flow = await api(path, 'PUT', { ...flow, graph }); return flow; },
    run: () => api(path + '/runs', 'POST', { revision: flow.revision })
  };
}
function chain(type, config, message = 'hello world') {
  return { nodes: [node('input','a',0,0,{message}),node(type,'b',300,0,config),node('output','c',600,0)],
    edges: [{id:'ab',from:'a',to:'b',port:'input'},{id:'bc',from:'b',to:'c',port:'input'}] };
}
const output = run => run.steps.at(-1)?.output;

test('sample executes on Node and workflow edits, documents and traces survive restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'orchesprig-test-'));
  const file = join(dir, 'test.sqlite');
  const w = await workspace(t, { file });
  const run = await w.run();
  assert.equal(run.status, 'succeeded');
  assert.deepEqual(run.steps.map(s => s.type), ['input','model','knowledge','agent','output']);
  assert.match(output(run), /link expires after 30 minutes/);
  const graph = sample();
  graph.nodes[0].config.message = 'coriander';
  graph.nodes[0].x = 42;
  const saved = await w.save(graph);
  assert.match((await w.run()).error, /No matching articles/);
  await w.api('documents','POST',{collection:'Support articles',title:'Coriander',body:'Fresh herb'});
  assert.match(output(await w.run()), /Fresh herb/);
  await new Promise(resolve => w.server.close(resolve));
  const again = await workspace(t, { file });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(again.flow, saved);
  assert.equal(again.info.runs.length, 3);
  assert.deepEqual(await again.api('runs/' + run.id), run);
  assert.match(output(await again.run()), /Fresh herb/);
});

test('rejects malformed drafts, cycles and stale edits, keeps incomplete drafts with failed runs', async t => {
  const w = await workspace(t);
  for (const mutate of [
    g => g.nodes[0].type = 'unknown', g => g.nodes[0].x = '5',
    g => g.nodes[1].config.template = 3, g => g.nodes[1].id = g.nodes[0].id,
    g => g.edges[0].to = 'gone', g => g.edges[0].port = 'model',
    g => g.edges.push({ ...g.edges[0], id: 'second' })
  ]) {
    const graph = sample();
    mutate(graph);
    await w.api(w.path, 'PUT', { ...w.flow, graph }, 400);
  }
  const cycle = chain('transform');
  cycle.edges[0].from = 'b';
  assert.throws(() => executionOrder(cycle), /Loops/);
  const graph = sample();
  graph.edges.pop();
  await w.save(graph);
  await w.api(w.path,'PUT',w.flow,409);
  await w.api(w.path + '/runs','POST',{revision:1},409);
  const failed = await w.run();
  assert.equal(failed.status,'failed');
  assert.match(failed.error, /outgoing/);
  assert.deepEqual(await w.api('runs/' + failed.id), failed);
  await w.save(sample('empty'));
  assert.match((await w.run()).error, /Chat Input/);
});

test('real text transformations, branches, SQLite lookups and loopback API', async t => {
  const w = await workspace(t);
  const g = chain('transform',{operation:'Uppercase'},'café');
  g.nodes.push(node('output','other',600,200));
  g.edges.push({id:'aux',from:'a',to:'other',port:'input'});
  await w.save(g);
  const run = await w.run();
  assert.deepEqual(run.steps.map(s => s.output), ['café','CAFÉ','CAFÉ','café']);
  await w.save(chain('transform',{template:'Result: {{input}}!'},'$&'));
  assert.equal(output(await w.run()), 'Result: $&!');
  await w.save(sample('orders'));
  assert.equal(JSON.parse(output(await w.run())).tracking,'TRK-8216');
  await w.save(chain('database',{},'missing'));
  assert.match((await w.run()).error,/not found/);
  await w.save(chain('api'));
  assert.deepEqual(JSON.parse(output(await w.run())),{characters:11,words:2});
});

test('model and web search report unconfigured endpoints; provider URLs come only from Node', async t => {
  const w = await workspace(t);
  const g = sample();
  g.nodes[3].config.provider = 'openai';
  await w.save(g);
  assert.match((await w.run()).error,/ORCHESPRIG_MODEL_URL/);
  await w.save(chain('search',{enabledFor:'http://127.0.0.1:1/search'}));
  assert.match((await w.run()).error,/ORCHESPRIG_SEARCH_URL/);
  assert.throws(() => createApp({modelUrl:'https://example.invalid'}), /loopback/);
  assert.throws(() => createApp({searchUrl:'http://example.invalid'}), /HTTPS/);
});

test('local OpenAI-compatible stub receives rendered context and input, errors never fall back', async t => {
  const requests = [];
  const base = await listen(t, createServer(async (req,res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    requests.push([req.method, req.url, JSON.parse(text)]);
    res.end(requests.length === 1 ? JSON.stringify({choices:[{message:{content:'stub completion'}}]}) : '{}');
  }));
  const w = await workspace(t, {modelUrl:base + '/v1/chat/completions'});
  const g = sample();
  g.nodes[3].config.provider = 'openai';
  await w.save(g);
  assert.match((await w.run()).error, /model ID/);
  assert.equal(requests.length,0);
  g.nodes[3].config.model = 'local-test';
  await w.save(g);
  assert.equal(output(await w.run()), 'stub completion');
  const [method, path, body] = requests[0];
  assert.equal(method,'POST');
  assert.equal(path,'/v1/chat/completions');
  assert.equal(body.model,'local-test');
  assert.match(body.messages[0].content, /reset link/);
  assert.equal(body.messages[1].content,g.nodes[0].config.message);
  assert.match((await w.run()).error,/no chat completion/);
});

test('SearXNG requires persistent endpoint-specific opt-in, returns structured results downstream', async t => {
  const calls = [];
  const base = await listen(t,createServer((req,res) => {
    calls.push(req.url);
    res.end(JSON.stringify({results:[
      {title:'invalid',url:'javascript:bad()'},
      {title:'First',url:'https://example.invalid/help',content:'Search snippet'},
      {title:'Next',url:'https://example.invalid/two',content:'Second'}
    ]}));
  }));
  const searchUrl = base + '/search';
  const w = await workspace(t,{searchUrl});
  const g = chain('search',{limit:1},'one & two?');
  assert.equal(w.info.providers.search,searchUrl);
  for (const enabledFor of ['',base + '/changed']) {
    g.nodes[1].config.enabledFor = enabledFor;
    await w.save(g);
    assert.match((await w.run()).error,/disabled/);
  }
  assert.equal(calls.length,0);
  g.nodes[1].config.enabledFor = searchUrl;
  await w.save(g);
  for (let i=0; i<2; i++) {
    const run = await w.run();
    const results = [{title:'First',url:'https://example.invalid/help',snippet:'Search snippet'}];
    assert.deepEqual(run.steps[1].results,results);
    assert.deepEqual(JSON.parse(output(run)),results);
    assert.equal(calls[i],'/search?q=one+%26+two%3F&format=json');
  }
  g.nodes[1].config.enabledFor = '';
  await w.save(g);
  assert.match((await w.run()).error,/disabled/);
  assert.equal(calls.length,2);
});

test('search HTTP, invalid JSON, empty, malformed, redirect, and timeout failures are explicit', async t => {
  const responses = [[403,'no'],[200,'bad'],[200,'{"results":[]}'],[200,'{}'],[302,''],[200,'slow']];
  const base = await listen(t,createServer((req,res) => {
    const [code, body] = responses.shift();
    res.writeHead(code, {Location:'/redirected'});
    if (body === 'slow') setTimeout(() => res.end(body),300);
    else res.end(body);
  }));
  const searchUrl = base + '/search';
  const w = await workspace(t,{searchUrl, timeout:150});
  await w.save(chain('search',{enabledFor:searchUrl}));
  for (const expected of [/403/,/valid JSON/,/no usable results/,/results array/,/Redirects/,/timed out/]) {
    const run = await w.run();
    assert.equal(run.status,'failed');
    assert.match(run.error,expected);
    assert.equal(run.steps.at(-1).type,'search');
  }
});

test('private files and cross-origin requests are blocked; safe workflow creation and removal', async t => {
  const w = await workspace(t);
  for (const path of ['/server.js','/.orchesprig/workspace.sqlite','/.git/config','/lib/store.js'])
    assert.equal((await fetch(w.base + path)).status,404);
  assert.equal((await fetch(w.base + '/api/workspace',{headers:{Origin:'http://example.invalid'}})).status,403);
  await w.api(w.path,'DELETE',{revision:1},400);
  const created = await w.api('workflows','POST',{name:'Another',kind:'orders'});
  await w.api('workflows/' + created.id,'DELETE',{revision:1});
  assert.equal((await w.api('workspace')).workflows.length,1);
});
test('the Web Search template is off by default and preflight checks all branches before sending data', async t => {
  let calls=0;
  const base=await listen(t,createServer((req,res)=>{
    calls++;
    res.end(JSON.stringify({results:[]}));
  }));
  const searchUrl=base+'/search';
  const w=await workspace(t,{searchUrl});
  const created=await w.api('workflows','POST',{name:'Web Search',kind:'search'});
  assert.equal(created.graph.nodes[1].config.enabledFor,'');
  const path='workflows/'+created.id;
  const failed=await w.api(path+'/runs','POST',{revision:created.revision});
  assert.equal(failed.status,'failed');
  assert.equal(failed.steps[0].type,'search');
  assert.match(failed.error,/disabled/);
  const g=created.graph;
  g.nodes[1].config.enabledFor=searchUrl;
  g.nodes.push(node('search','second',300,200),node('output','end',600,200));
  g.edges.push({id:'extra',from:'request',to:'second',port:'input'},{id:'out',from:'second',to:'end',port:'input'});
  await w.save(g);
  assert.match((await w.run()).error,/disabled/);
  assert.equal(calls,0);
});

test('workflow history is bounded independently and stale revisions cannot remove data', async t => {
  const w=await workspace(t);
  const first=await w.run();
  const other=await w.api('workflows','POST',{name:'Other',kind:'orders'});
  const otherRun=await w.api('workflows/'+other.id+'/runs','POST',{revision:1});
  for (let i=0;i<100;i++) await w.run();
  const data=await w.api('workspace');
  assert.equal(data.runs.length,101);
  assert.equal(data.workflows.find(f=>f.id===w.flow.id).runs,100);
  assert.deepEqual(await w.api('runs/'+otherRun.id),otherRun);
  await w.api('runs/'+first.id,'GET',undefined,404);
  await w.api(w.path,'DELETE',{revision:0},409);
  await w.api('workflows/'+other.id,'DELETE',{revision:1});
  await w.api('runs/'+otherRun.id,'GET',undefined,404);
  assert.equal((await w.api('workspace')).runs.length,100);
});

test('the HTTP server exposes the browser module graph, rejects non-JSON writes and keeps its data private', async t=>{
  const w=await workspace(t);
  for (const file of ['','style.css','sprig.svg','graph.js','canvas.js','views.js','app.js','icons.js']) {
    const response=await fetch(w.base+'/'+file);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-security-policy'),/default-src 'self'/);
    assert.ok((await response.text()).length>100);
  }
  const response=await fetch(w.base+'/api/workflows',{method:'POST',body:'{}'});
  assert.equal(response.status,415);
  await w.api('workflows','POST',{name:'Bad',graph:null},400);
  await w.api('workflows','POST',{name:'Bad',kind:'unknown'},400);
  await w.api('documents','POST',{title:'Blank',collection:'Support articles',body:'  '},400);
  const added=await w.api('documents','POST',{title:'Local',collection:'Support articles',body:'Example'});
  const after=await w.api('documents/'+added.at(-1).id,'DELETE',{});
  assert.deepEqual(after,w.info.documents);
});
const exampleQuery = {source:'sample',schema:'temp',table:'customers',match:'region',
  operator:'Equals',columns:['name','plan'],rowLimit:10};
const preview = (w,config,input,expected=200) =>
  w.api('databases/'+config.source+'/preview','POST',{config,input},expected);

test('choosing a table, search column, match type, fields and row cap controls step output', async t=>{
  const w=await workspace(t);
  const expected=[{name:'Avery Chen',plan:'Business'},{name:'Jordan Lee',plan:'Standard'}];
  const result=await preview(w,exampleQuery,' West ');
  assert.deepEqual(JSON.parse(result.output),expected);
  assert.equal((await w.api('workspace')).runs.length,0);
  assert.deepEqual(JSON.parse((await preview(w,{...exampleQuery,rowLimit:1},'West')).output),[expected[0]]);
  assert.equal((await preview(w,exampleQuery,"' OR 1=1 --")).output,'[]');
  await w.save(chain('database',exampleQuery,'West'));
  const run=await w.run();
  assert.equal(run.status,'succeeded');
  assert.deepEqual(run.steps[1].database,{name:'Sample tables',table:'temp.customers',
    columns:['name','plan'],count:2,limit:10});
  assert.deepEqual(JSON.parse(output(run)),expected);
  assert.deepEqual(await w.api('runs/'+run.id),run);
  const config={...exampleQuery,match:'email',operator:'Starts with'};
  const graph=chain('database',config,'jordan');
  graph.nodes.splice(2,0,node('transform','d',450,0,{template:'Found {{input}}'}));
  graph.edges[1].to='d';
  graph.edges.push({id:'dc',from:'d',to:'c',port:'input'});
  await w.save(graph);
  assert.equal(output(await w.run()),'Found '+JSON.stringify([expected[1]]));
});

test('query validation blocks raw SQL, extra settings, internal tables and invalid projections', async t=>{
  const w=await workspace(t);
  for (const patch of [{columns:[]},{columns:['plan','plan']},{columns:Array.from({length:21},(_,i)=>String(i))},
    {rowLimit:0},{rowLimit:101},{rowLimit:'1'},{rowLimit:1.1},{sql:'SELECT 1'},{operator:'IN'},{source:null}]) {
    const config={...exampleQuery,...patch};
    await w.api(w.path,'PUT',{...w.flow,graph:chain('database',config)},400);
    await w.api('databases/sample/preview','POST',{config,input:'a'},400);
  }
  for (const patch of [{table:'workflows',schema:'main',match:'id',columns:['graph']},
      {table:'orders --'},{match:'email OR 1=1'},{columns:['*']},{schema:'main'}]) {
    const config={...exampleQuery,...patch};
    assert.match((await preview(w,config,'x',400)).error,/unavailable/);
    await w.save(chain('database',config));
    assert.match((await w.run()).error,/unavailable/);
  }
  for (const input of ['  ',123,null,'a'.repeat(4001)]) await preview(w,exampleQuery,input,400);
  await w.api('databases/other/preview','POST',{config:exampleQuery,input:'x'},400);
  await w.api('databases/sample','DELETE',{},404);
});

test('real SQLite file stays read-only, receives bound literal values and is read fresh after a restart', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'orchesprig-catalog-'));
  const file=join(dir,'app.sqlite'), location=join(dir,'local.db');
  const db=new DatabaseSync(location);
  db.exec(`CREATE TABLE "Sales records" ("customer""name" TEXT, region TEXT, ref INTEGER, ignored BLOB);
    CREATE VIEW everything AS SELECT * FROM "Sales records";
    INSERT INTO "Sales records" VALUES ('100%_! off','West',9007199254740993,x'01'),
      ('100xy! off','West',123,NULL), ('Other','East',NULL,NULL);`);
  db.close();
  const original=readFileSync(location);
  const w=await workspace(t,{file});
  const entry={name:'Sales',engine:'sqlite',location};
  const {databases,id}=await w.api('databases','POST',entry);
  assert.equal(databases.length,2);
  assert.deepEqual(databases[1],{name:'Sales',engine:'sqlite',id,
    catalog:[{schema:'main',name:'Sales records',columns:['customer"name','region','ref']}]});
  await w.api('databases','POST',entry,400);
  const config={...exampleQuery,source:id,schema:'main',table:'Sales records',
    match:'customer"name',operator:'Contains',columns:['ref']};
  assert.equal((await preview(w,config,"x' OR 1=1 --")).output,'[]');
  assert.equal((await preview(w,config,'Other')).output,'[{"ref":null}]');
  assert.equal((await preview(w,config,'100')).database.count,2);
  await w.save(chain('database',config,'%_!'));
  const run=await w.run();
  assert.equal(output(run),'[{"ref":"9007199254740993"}]');
  assert.deepEqual(readFileSync(location),original);
  await new Promise(resolve=>w.server.close(resolve));
  const next=await workspace(t,{file});
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.deepEqual(next.info.databases,databases);
  const writer=new DatabaseSync(location);
  writer.exec(`UPDATE "Sales records" SET ref=75 WHERE ref>1000`);
  assert.equal(output(await next.run()),'[{"ref":75}]');
  writer.exec(`ALTER TABLE "Sales records" RENAME COLUMN ref TO invoice`);
  writer.close();
  assert.match((await next.run()).error,/unavailable/);
  await preview(next,{...config,columns:['invoice']},'Other',400);
  const refreshed=await next.api('databases/'+id+'/refresh','POST',{},200);
  assert.equal(refreshed[1].catalog[0].columns.at(-1),'invoice');
  await next.save(chain('database',{...config,columns:['invoice']},'%_!'));
  assert.equal(output(await next.run()),'[{"invoice":75}]');
  assert.equal((await next.api('databases/'+id,'DELETE',{})).length,1);
  assert.match((await next.run()).error,/disconnected/);
  assert.deepEqual(await next.api('runs/'+run.id),run);
  assert.ok(readFileSync(location).length>0);
});

test('rejects inaccessible or unsupported files and credential-like connection strings before connecting',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'orchesprig-path-'));
  const file=join(dir,'private.sqlite'), bad=join(dir,'empty.db');
  writeFileSync(bad,'not a database');
  const w=await workspace(t,{file,readOdbc:()=>assert.fail('unexpected connection')});
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const location of [file,bad,join(dir,'missing.db'),'relative.db','//example.invalid/share/db.db','file:///db.sqlite']) {
    const reply=await w.api('databases','POST',{name:'Test',engine:'sqlite',location},400);
    assert.ok(!reply.error.includes(location));
  }
  for (const connection of [{engine:'__proto__'}, {engine:'mongodb'},{location:'DSN=Sales;UID=admin'},
      {location:'postgres://unused'},{password:'unused'},{location:'sales\nexample'}])
    await w.api('databases','POST',{name:'Test',engine:'postgres',location:'Example',...connection},400);
  assert.equal((await w.api('workspace')).databases.length,1);
});

for (const [engine,quote] of [['postgres','"'],['mysql','\x60'],['sqlserver','[']]) {
  test(engine+' ODBC queries use the correct dialect, scoped metadata and bound values via a local stub', async t=>{
    const calls=[];
    const close=engine==='sqlserver'?']':quote;
    const q=name=>quote+name.replaceAll(close,close+close)+close;
    const table='Order'+close+'s';
    const column='price'+close;
    const w=await workspace(t,{readOdbc:async(source,request)=>{
      assert.equal(source.engine,engine);
      assert.equal(source.location,'Test DSN');
      calls.push(request);
      if (!request.params.length) return [['sales',table,'item'],['sales',table,column]];
      return [[12],[15]];
    }});
    const {id,databases}=await w.api('databases','POST',{name:'Catalog',engine,location:'Test DSN'});
    assert.equal(databases[1].location,undefined);
    assert.match(calls[0].sql,/FROM information_schema\.columns/);
    if (engine==='mysql') assert.match(calls[0].sql,/DATABASE\(\)/);
    const config={...exampleQuery,source:id,schema:'sales',table,match:'item',columns:[column],rowLimit:2};
    const value="A ' OR 1=1 --";
    await w.save(chain('database',config,value));
    const run=await w.run();
    assert.deepEqual(JSON.parse(output(run)),[{[column]:12},{[column]:15}]);
    const select=engine==='sqlserver'?'SELECT TOP (2) ':'SELECT ';
    const from=' FROM '+q('sales')+'.'+q(table)+' WHERE ';
    assert.equal(calls.at(-1).sql,select+q(column)+from+q('item')+' = ?'+(engine==='sqlserver'?'':' LIMIT 2'));
    assert.deepEqual(calls.at(-1).params,[value]);
    assert.equal(calls.at(-1).maxRows,2);
    await preview(w,{...config,operator:'Contains'},'a!_%[');
    assert.match(calls.at(-1).sql,/LIKE \? ESCAPE '!'/);
    assert.deepEqual(calls.at(-1).params,[engine==='sqlserver'?'%a!!!_!%![%':'%a!!!_!%[%']);
    const before=calls.length;
    await preview(w,{...config,columns:['other']},value,400);
    assert.equal(calls.length,before);
  });
}
test('preview caps rows at five, refuses binary and oversized data and reports removed files',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'orchesprig-preview-'));
  const location=join(dir,'inventory.sqlite3');
  const writer=new DatabaseSync(location);
  writer.exec(`CREATE TABLE items (sku TEXT, region TEXT, notes);
    INSERT INTO items VALUES ('A','E',1),('B','E',2),('C','E',3),('D','E',4),('E','E',5),('F','E',6),
    ('G','W',x'99'),('H','N',printf('%33000s','x'));`);
  writer.close();
  const w=await workspace(t);
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {id}=await w.api('databases','POST',{name:'inventory',engine:'sqlite',location});
  const config={...exampleQuery,source:id,schema:'main',table:'items',columns:['notes'],rowLimit:100};
  const result=await preview(w,config,'E');
  assert.equal(JSON.parse(result.output).length,5);
  assert.equal(result.database.limit,5);
  assert.match((await preview(w,config,'W',400)).error,/Binary/);
  assert.match((await preview(w,config,'N',400)).error,/too large/);
  assert.deepEqual((await w.api('workspace')).runs,[]);
  await w.save(chain('database',config,'E'));
  assert.equal(JSON.parse(output(await w.run())).length,6);
  rmSync(location);
  const run=await w.run();
  assert.equal(run.status,'failed');
  assert.match(run.error,/file unavailable/);
  assert.equal(run.steps.at(-1).type,'database');
  assert.equal(run.error.includes(location),false);
});

test('driver discovery is opt-in and does not query a source or reveal DSN names',async t=>{
  let checks=0;
  const w=await workspace(t,{detectDrivers:()=>{checks++;return ['postgres','mysql'];},
    readOdbc:()=>assert.fail('driver probe must not connect')});
  assert.equal(checks,0);
  assert.deepEqual(await w.api('databases/drivers','POST',{},200),['postgres','mysql']);
  assert.equal(checks,1);
  assert.equal((await w.api('workspace')).databases.length,1);
});
