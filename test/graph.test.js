import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executionOrder, connectionProblem, sample, node, validateDraft } from '../public/graph.js';
import { placeNode, bounds, trackLibraryDrag } from '../public/canvas.js';
import { trace, inspector, editor, databaseFields, databaseResult, databaseList, queryTable } from '../public/views.js';

test('library entries expose drag handles without a click-to-add action', () => {
  const markup=editor({name:'Example'});
  const items=markup.match(/<button [^>]*class="lib-item"[^>]*>/g);
  assert.ok(items?.length);
  for (const item of items) {
    assert.match(item,/data-id="\w+"/);
    assert.match(item,/title="Drag /);
    assert.doesNotMatch(item, /data-action=|onclick=/);
  }
  assert.match(markup,/data-action="start-input"/);
});

test('library drag requires deliberate travel and a release from the original pointer', () => {
  function gesture(pointerType='touch') {
    const item=new EventTarget(), view=new EventTarget();
    item.ownerDocument={defaultView:view};
    item.setPointerCapture=id=>item.capture=id;
    item.hasPointerCapture=id=>item.capture===id;
    item.releasePointerCapture=()=>item.capture=null;
    const start={pointerType,pointerId:1,clientX:10,clientY:20};
    const previews=[],finished=[];
    const cancel=trackLibraryDrag(item,start,e=>previews.push(e.clientX),e=>finished.push(e?.clientX ?? null));
    const send=(type,x=10,id=1)=>item.dispatchEvent(Object.assign(new Event(type),{...start,clientX:x,pointerId:id}));
    return {send,previews,finished,cancel,view,item};
  }
  for (const pointerType of ['mouse','pen','touch']) {
    const tap=gesture(pointerType);
    tap.send('pointermove',14);
    tap.send('pointerup',14);
    assert.deepEqual(tap.previews,[]);
    assert.deepEqual(tap.finished,[null]);
    const drag=gesture(pointerType);
    drag.send('pointermove',150);
    drag.send('pointerup',150,2);
    assert.deepEqual(drag.finished,[]);
    drag.send('pointerup',280);
    drag.send('pointerup',280);
    assert.deepEqual(drag.finished,[280]);
    assert.equal(drag.item.capture,null);
  }
  for (const reason of ['pointercancel','lostpointercapture','blur','escape','return-to-start']) {
    const g=gesture();
    g.send('pointermove',19);
    assert.deepEqual(g.previews,[]);
    g.send('pointermove',220);
    if (reason==='blur') g.view.dispatchEvent(new Event('blur'));
    else if (reason==='escape') g.cancel();
    else if (reason==='return-to-start') g.send('pointerup',11);
    else g.send(reason,220);
    g.send('pointerup',220);
    assert.deepEqual(g.finished,[null],reason);
    assert.equal(g.item.capture,null);
  }
});

test('automatic placement follows the text path and puts resources under the agent', () => {
  const graph = sample('empty');
  for (const type of ['input','agent','model','knowledge','output']) {
    const n = node(type,type,0,0);
    Object.assign(n,placeNode(n,graph,{ x:116, y:104 }));
    graph.nodes.push(n);
  }
  const [input, agent, model, knowledge, output] = graph.nodes;
  assert.equal(input.y,output.y);
  assert.ok(input.x + 232 < agent.x && agent.x + 268 < output.x);
  assert.ok(model.y === knowledge.y && model.y > agent.y+208 && model.x+248 < knowledge.x);
  assert.deepEqual(bounds(graph.nodes), {x:0,y:0,w:920,h:452});
  validateDraft(graph);
});

test('server and picker enforce compatible, empty, acyclic ports with fan-out', () => {
  const { nodes, edges }=sample();
  const problem=(from,to,port='input')=>connectionProblem(nodes,edges,{from,to,port});
  assert.match(problem('request','response'),/in use/);
  assert.match(problem('engine','response'),/Incompatible/);
  assert.match(problem('docs','assistant','model'),/Incompatible/);
  assert.match(problem('response','assistant'),/Incompatible/);
  nodes.push(node('transform','first',0,0),node('transform','second',0,0));
  edges.push({id:'between',from:'first',to:'second',port:'input'});
  assert.match(problem('second','first'),/Loops/);
  assert.equal(problem('request','first'),'');
  const markup=inspector(nodes[5],{providers:{}},{nodes,edges});
  assert.match(markup,/value="request"/);
  assert.doesNotMatch(markup,/value="second"/);
});

test('execution is independent of node order, requires the model but permits no knowledge source', () => {
  const g=sample();
  g.nodes.reverse();
  g.edges.reverse();
  const ordered=executionOrder(g).map(n=>n.id);
  for (const e of g.edges) assert.ok(ordered.indexOf(e.from)<ordered.indexOf(e.to));
  g.nodes=g.nodes.filter(n=>n.type!=='knowledge');
  g.edges=g.edges.filter(e=>e.port!=='knowledge');
  assert.equal(executionOrder(g).length,4);
  g.nodes=g.nodes.filter(n=>n.type!=='model');
  g.edges=g.edges.filter(e=>e.port!=='model');
  assert.throws(()=>executionOrder(g),/model port/);
});

test('stored provider text and names render as escaped content, including clickable search results', () => {
  const results=[{title:'<img src=x>',url:'https://example.invalid/?a=1&b=2',snippet:'<script>bad()</script>'}];
  const markup=trace({status:'succeeded',started:0,duration:1,name:'<h1>hostile</h1>',revision:1,steps:[
    {id:'s',name:'Web Search',type:'search',duration:1,results,provider:'http://127.0.0.1/search',output:JSON.stringify(results)},
    {id:'o',name:'Output',type:'output',status:'succeeded',duration:0,sourceId:'s',output:JSON.stringify(results)}
  ]});
  assert.doesNotMatch(markup,/<script>|<img |<h1>|undefined/);
  assert.match(markup,/&lt;script&gt;/);
  assert.match(markup,/rel="noopener noreferrer" href="https:\/\/example.invalid\/\?a=1&amp;b=2"/);
});
test('database settings, direct lookup and results escape schema names and row values',()=>{
  const table={schema:'main',name:'<script>table</script>',columns:['id','<b>name</b>']};
  const source={name:'<img src=x>',engine:'sqlite',id:'test',catalog:[table]};
  const config={source:'test',schema:'main',table:table.name,match:'id',operator:'Equals',columns:table.columns,rowLimit:10};
  const output=JSON.stringify([{id:null,'<b>name</b>':'<svg onload="test()">' }]);
  const markup=databaseResult({output,database:{name:source.name,table:table.name,columns:table.columns,limit:10}});
  assert.match(markup,/&lt;svg onload=/);
  assert.match(markup,/<em>null<\/em>/);
  assert.match(databaseFields(config,[]),/disconnected/);
  assert.match(databaseFields(config,[source]),/checked/);
  assert.match(databaseFields({...config,columns:['gone']},[source]),/unavailable/);
  for(const html of [markup,databaseFields(config,[source]),databaseList([source]),queryTable(source,0,config)]) {
    assert.doesNotMatch(html,/<script>|<img |<svg onload=|<b>name<\/b>|undefined/);
    assert.match(html,/&lt;script&gt;table/);
  }
});
