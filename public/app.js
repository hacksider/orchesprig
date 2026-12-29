import { types, inPorts, sample, validateDraft, validateLookup } from './graph.js';
import { createCanvas, trackLibraryDrag } from './canvas.js';
import { esc, icon, tool } from './icons.js';
import * as view from './views.js';

const $ = selector => document.querySelector(selector);
const main = $('#main'), dialog = $('#dialog'), menu = $('#menu');
const narrow = matchMedia('(max-width: 1099px)');
let page = 'workflows', data, flow, canvas, selected, toastTimer, onConfirm;
let undo = [], redo = [], saving, dirty = false, running = false, navigating = false;
let panelRequest = 0;
const nodeById = id => flow.graph.nodes.find(n => n.id === id);
const flowPath = id => '/workflows/' + id;
const post = (path,body) => api(path,'POST',body);

function notify(text) {
  const toast = $('#toast');
  clearTimeout(toastTimer);
  toast.textContent = text;
  toast.hidden = false;
  toastTimer = setTimeout(()=>toast.hidden=true,4200);
}
async function api(path, method='GET', body) {
  let response;
  try {
    response = await fetch('/api'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  } catch {
    throw new Error('Local server unavailable. Check that node server.js is running.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}

function hideMenu() { menu.hidden=true; }
function popup(button,html) {
  const box = button.getBoundingClientRect();
  menu.innerHTML = html;
  menu.hidden = false;
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.max(8,Math.min(box.left,innerWidth-w-8))+'px';
  menu.style.top = Math.max(8, box.bottom+h+8 < innerHeight ? box.bottom+6 : box.top-h-6)+'px';
}
function modal(title,content,confirm,submit,danger=false) {
  onConfirm = submit;
  dialog.innerHTML = `<div class="panel-title"><h2 id="dialog-title">${esc(title)}</h2>${tool('dismiss','close','Close')}</div>
    <form id="modal-form"><div class="modal-body">${content}</div>
    ${confirm?`<div class="panel-footer"><button type="button" class="btn" data-action="dismiss">Cancel</button>
      <button class="btn ${danger?'destructive':'primary'}">${confirm}</button></div>`:''}</form>`;
  dialog.setAttribute('aria-labelledby','dialog-title');
  dialog.showModal();
  dialog.querySelector('input:not([type=hidden]),textarea')?.focus();
}
function errorMessage(error) {
  if (!dialog.open) return notify(error.message);
  let el = dialog.querySelector('.request-error');
  if (!el) {
    el = document.createElement('div');
    el.className='error request-error';
    dialog.querySelector('.modal-body').prepend(el);
  }
  el.textContent=error.message;
  el.scrollIntoView({block:'nearest'});
}
function status(text, glyph='cloud') {
  if ($('#saved')) $('#saved').innerHTML = icon(glyph,17) + text;
}
function updateHistory() {
  if (!canvas) return;
  for (const button of main.querySelectorAll('[data-action="undo"]')) button.disabled = !undo.length;
  for (const button of main.querySelectorAll('[data-action="redo"]')) button.disabled = !redo.length;
}
// Coalesce edits while a previous snapshot is in flight. Keep dirty state on failure.
async function flush() {
  if (saving) return saving;
  if (!dirty) return;
  saving = (async () => {
    status('Saving…','clock');
    while (dirty) {
      dirty=false;
      const saved = await api(flowPath(flow.id),'PUT',flow);
      flow.revision = saved.revision;
      flow.updated = saved.updated;
      const item = data.workflows.find(w => w.id===flow.id);
      Object.assign(item,{revision:flow.revision,updated:flow.updated,nodes:saved.graph.nodes.length,name:saved.name});
    }
    status('Saved locally');
  })();
  try { await saving; }
  catch (error) { dirty=true; status('Unsaved · retry','alert'); throw error; }
  finally { saving=null; }
}
function closePanel() {
  panelRequest++;
  selected=null;
  canvas?.select(null);
  if ($('#panel')) {
    $('#panel').hidden=true;
    $('#panel').innerHTML='';
  }
}
function panel(html) {
  closePanel();
  $('#panel').innerHTML=html;
  $('#panel').hidden=false;
}
function configure(id) {
  canvas.cancel();
  const n=nodeById(id);
  panel(view.inspector(n,data,flow.graph));
  selected=id;
  canvas.select(id);
}
function change(fn,mode='edit') {
  const next=structuredClone(flow.graph);
  fn(next);
  if (JSON.stringify(next)===JSON.stringify(flow.graph)) return;
  try { validateDraft(next); }
  catch (error) { notify(error.message); canvas.render(); return; }
  if (mode==='edit') {
    undo.push(flow.graph);
    if (undo.length>60) undo.shift();
    redo=[];
  }
  closePanel();
  canvas.cancel();
  flow.graph=next;
  dirty=true;
  canvas.result(null);
  updateHistory();
  flush().catch(errorMessage);
}
function restore(from,to) {
  if (!from.length) return;
  to.push(flow.graph);
  change(g=>Object.assign(g,from.pop()),'history');
  canvas.fit();
}
function edgeMenu(button,key) {
  const edge=flow.graph.edges.find(e=>e.id===key);
  const insert=['transform','search','database','api'].map(type=>
    view.menuItem('insert',types[type].icon,types[type].label,key,'data-type="'+type+'"')).join('');
  popup(button,(edge.port==='input'?'<small>Insert step</small>'+insert+'<hr>':'')+
    view.menuItem('disconnect','close','Disconnect',key,'class="danger"'));
}
function readLookup(values) {
  const source=values.get('dbSource');
  if (source==='') return {field:values.get('field')};
  const database=data.databases.find(s=>s.id===source);
  const table=database?.catalog[values.get('dbTable')];
  if (!table) throw new Error('Choose a database and a table.');
  const config={source,schema:table.schema,table:table.name,match:values.get('match'),operator:values.get('operator'),
    columns:values.getAll('columns'),rowLimit:Number(values.get('rowLimit'))};
  validateLookup(config);
  return config;
}
function selectTable(source,index=-1) {
  const table=data.databases.find(s=>s.id===source)?.catalog[index];
  const config={source,schema:table?.schema,table:table?.name};
  $('#lookup').innerHTML=view.databaseFields(config,data.databases);
}
function applyConfig(form) {
  const values = new FormData(form);
  const name=values.get('name').trim();
  if (!name) throw new Error('Enter a node name.');
  change(g=>{
    const n=g.nodes.find(item=>item.id===form.dataset.id);
    n.name=name;
    for (const port of inPorts(n.type)) {
      const from=values.get('connect-'+port);
      if (from) g.edges.push({id:crypto.randomUUID(),from,to:n.id,port});
    }
    if (n.type==='database') {
      n.config=readLookup(values);
      return;
    }
    for (const key of Object.keys(n.config)) {
      if (key==='enabledFor') n.config[key]=values.has(key)?data.providers.search:'';
      else if (key==='limit') n.config[key]=Number(values.get(key));
      else n.config[key]=values.get(key);
    }
  });
  closePanel();
}
async function history() {
  panel(view.panelTitle('Run history',icon('history'))+'<div class="panel-body">Loading…</div>');
  const token=panelRequest;
  const updated=await api('/workspace');
  if (token!==panelRequest) return;
  data.runs=updated.runs;
  const runs = data.runs.filter(r=>r.workflow===flow.id);
  panel(view.panelTitle('Run history',icon('history'))+`<div class="panel-body run-list">${view.rows(runs)}</div>`);
}
async function showRun(id) {
  const token=panelRequest;
  const run=await api('/runs/'+id);
  if (token!==panelRequest) return;
  if (page==='workflows') panel(view.panelTitle('Run details','',true)+view.trace(run));
  else modal('Run details',view.trace(run));
}
async function run() {
  if (running || navigating) return;
  if ($('#configure')) {
    if (!$('#configure').reportValidity()) return;
    applyConfig($('#configure'));
  }
  running=true;
  const button=$('[data-action="run"]'), html=button.innerHTML;
  button.disabled=true;
  button.innerHTML=icon('clock',16)+'Running…';
  try {
    await flush();
    const snapshot = flow.graph;
    const result=await post(flowPath(flow.id)+'/runs',{revision:flow.revision});
    const { steps, ...summary }=result;
    data.runs.unshift(summary);
    if (snapshot===flow.graph) {
      canvas.result(result);
      panel(view.panelTitle('Run details','',true)+view.trace(result));
    } else notify('Run finished for a previous revision. Open Run history to view it.');
  } finally { button.innerHTML=html; button.disabled=false; running=false; }
}
function library(open) {
  $('.builder').classList.toggle('collapsed',!open);
  $('.shade').hidden=!(narrow.matches && open);
  if (open && narrow.matches) closePanel();
  if (!narrow.matches) requestAnimationFrame(()=>canvas?.fit());
}
narrow.addEventListener('change',()=>{if (canvas) library(!narrow.matches);});
function bindEditor() {
  canvas=createCanvas($('.canvas'),{
    flow:()=>flow,config:()=>data.providers,notify,change,configure,edgeMenu,closePanel
  });
  updateHistory();
  library(!narrow.matches);
  $('#filter').addEventListener('input',event=>{
    const term=event.target.value.toLowerCase().trim();
    for (const button of main.querySelectorAll('.lib-item'))
      button.hidden=!button.textContent.toLowerCase().includes(term);
    for (const group of main.querySelectorAll('.catalog details')) {
      group.hidden=!group.querySelector('button:not([hidden])');
      if (term) group.open=true;
    }
    $('#no-match').hidden=!!$('.catalog button:not([hidden])');
  });
  $('.library').addEventListener('pointerdown',startLibraryDrag);
  $('.library').addEventListener('keydown',event=>{
    const item=event.target.closest('.lib-item');
    if (!item || event.key!=='Enter' || event.repeat || event.ctrlKey || event.metaKey || cancelLibraryDrag) return;
    event.preventDefault();
    if (narrow.matches) library(false);
    canvas.add(item.dataset.id);
  });
}

let cancelLibraryDrag;
function startLibraryDrag(event) {
  const btn=event.target.closest('.lib-item');
  if (!btn || event.button!==0 || !event.isPrimary || cancelLibraryDrag) return;
  const builder=btn.closest('.builder'), surface=builder.querySelector('.canvas');
  let ghost;
  function overWorkspace(e) {
    const target=document.elementFromPoint(e.clientX,e.clientY);
    return target?.closest('.canvas')===surface &&
      !target.closest('.canvas-tools,.minimap,.mobile-bar,.connect-hint,.show-library');
  }
  function move(e) {
    if (!ghost) {
      ghost=btn.cloneNode(true);
      ghost.classList.add('drag-ghost');
      ghost.setAttribute('aria-hidden','true');
      ghost.tabIndex=-1;
      document.body.append(ghost);
      builder.classList.add('library-drag');
    }
    // Reveal the full canvas only after the pointer leaves the narrow library drawer.
    if (narrow.matches && e.clientX>=btn.closest('.library').getBoundingClientRect().right)
      builder.classList.add('drawer-away');
    ghost.style.left=Math.min(e.clientX+10,innerWidth-ghost.offsetWidth-6)+'px';
    ghost.style.top=Math.max(4,e.clientY-ghost.offsetHeight-10)+'px';
    surface.classList.toggle('drop-target',overWorkspace(e));
  }
  function finish(e) {
    const drop=e && overWorkspace(e);
    ghost?.remove();
    builder.classList.remove('library-drag','drawer-away');
    surface.classList.remove('drop-target');
    cancelLibraryDrag=null;
    if (!drop) return;
    if (narrow.matches) library(false);
    canvas.drop(btn.dataset.id,e);
  }
  cancelLibraryDrag=trackLibraryDrag(btn,event,move,finish);
}

async function navigate(next='workflows',id=flow?.id) {
  if (running) return notify('Wait for this run to finish.');
  if (navigating) return;
  navigating=true;
  try {
    await flush();
    const updated=await api('/workspace');
    try { id ||= localStorage.getItem('orchesprig-flow'); } catch { /* Storage is optional. */ }
    if (!updated.workflows.some(w=>w.id===id))
      id=(updated.workflows.find(w=>w.name==='Customer Support Agent') || updated.workflows[0]).id;
    const nextFlow=next==='workflows' ? await api(flowPath(id)) : null;
    data=updated;
    closePanel();
    cancelLibraryDrag?.();
    canvas?.destroy();
    canvas=null;
    page=next;
    $('#header').innerHTML=view.header(page);
    main.className=page;
    if (page==='workflows') {
      if (flow?.id!==id || flow?.revision!==nextFlow.revision) {undo=[];redo=[];}
      flow=nextFlow;
      try { localStorage.setItem('orchesprig-flow',id); } catch { /* Workflows live in SQLite. */ }
      main.innerHTML=view.editor(flow);
      bindEditor();
      document.title=flow.name+' · Orchesprig';
    } else {
      main.innerHTML='<div class="page">'+view[page](data)+'</div>';
      document.title=page[0].toUpperCase()+page.slice(1)+' · Orchesprig';
    }
  } finally { navigating=false; }
}
const flowActions = id => view.menuItem('rename','edit','Rename',id) +
  view.menuItem('duplicate-flow','copy','Duplicate workflow',id) +
  (data.workflows.length>1 ? view.menuItem('delete-flow','trash','Delete workflow',id,'class="danger"') : '');
function flowDialog(action,id) {
  const item=data.workflows.find(w=>w.id===id);
  if (action==='delete-flow') {
    modal('Delete workflow?',`<p class="detail">This permanently removes <b>${esc(item.name)}</b> and its stored runs.</p>`,'Delete',async()=>{
      await flush();
      await api(flowPath(id),'DELETE',{revision:item.revision});
      await navigate(page);
    },true);
    return;
  }
  const create=action==='create', rename=action==='rename';
  const name=create?'Untitled workflow':rename?item.name:item.name.slice(0,57)+' (copy)';
  const title=create?'New workflow':rename?'Rename workflow':'Duplicate workflow';
  modal(title,view.field('Workflow name','name',name,'required maxlength="64"') +
    (create?view.select('Start with','kind','empty',['empty','support','orders','search'],['Empty canvas','Customer Support Agent','Order Lookup','Web Search (disabled)']):''),
    rename?'Save name':'Create workflow',async values=>{
      await flush();
      if (create) {
        const result=await post('/workflows',values);
        await navigate('workflows',result.id);
      } else {
        const source=await api(flowPath(id));
        if (rename) {
          await api(flowPath(id),'PUT',{...source,name:values.name,revision:item.revision});
          await navigate(page);
        } else {
          // Duplicating a workflow never grants a new node consent to send a query.
          for (const n of source.graph.nodes) if (n.type==='search') n.config.enabledFor='';
          const result=await post('/workflows',{name:values.name,graph:source.graph});
          await navigate('workflows',result.id);
        }
      }
    });
  dialog.querySelector('input').select();
}
function articles() { modal('Knowledge articles',view.documentList(data)); }
async function refreshDocuments(documents) {
  data.documents=documents;
  if (page==='integrations') main.innerHTML='<div class="page">'+view.integrations(data)+'</div>';
  canvas?.result(null);
  articles();
}
function displayDatabases(databases) {
  data.databases=databases;
  if (page==='integrations') main.innerHTML='<div class="page">'+view.integrations(data)+'</div>';
  if (dialog.open) modal('Databases',view.databaseList(databases));
}
function connectDatabase() {
  const inspector=$('#lookup');
  modal('Connect database',view.databaseForm(),'Connect',async values=>{
    const form=$('#modal-form');
    const {id,databases}=await post('/databases',values);
    data.databases=databases;
    if (inspector?.isConnected && form.isConnected && dialog.open) {
      selectTable(id);
      notify('Connected. Choose a table to query.');
    } else if (form.isConnected) displayDatabases(databases);
  });
}
async function locationFields(engine) {
  $('#location-fields').innerHTML=view.locationFields(engine);
  if (engine==='sqlite') return;
  const status=$('#driver-status');
  try {
    const drivers=await post('/databases/drivers',{});
    status.textContent=drivers.includes(engine)?'Matching ODBC driver detected.':
      'No matching ODBC driver detected. Check the driver and Python architecture before connecting.';
    status.className=drivers.includes(engine)?'hint driver-ok':'error';
  } catch(error) {
    status.className='error';
    status.textContent=error.message;
  }
}
function queryTable(id,index,values={}) {
  const source=data.databases.find(s=>s.id===id);
  modal('Query table',view.queryTable(source,index,values),'Preview',async ({input},fields)=>{
    const config=readLookup(fields);
    const form=$('#modal-form');
    const result=await post('/databases/'+id+'/preview',{config,input});
    if (!dialog.open || !form.isConnected) return;
    modal('Query results',view.databaseResult(result)+
      '<div class="db-actions"><button type="button" class="text-btn" id="edit-query">Edit query</button>'+
      '<button type="button" class="btn primary" id="use-query">Use in workflow</button></div>');
    $('#edit-query').onclick=()=>queryTable(id,index,{...config,input});
    $('#use-query').onclick=()=>{
      const name=(source.name+' · '+config.table).slice(0,64);
      modal('Create lookup workflow',view.field('Workflow name','name',name,'required maxlength="64"')+
        '<p class="hint">The search value will be saved in Chat Input. The workflow will only run when you start it.</p>',
        'Create workflow',async values=>{
          const graph=sample('orders');
          graph.nodes.find(n=>n.type==='input').config.message=input;
          graph.nodes.find(n=>n.type==='database').config=config;
          const created=await post('/workflows',{name:values.name,graph});
          await navigate('workflows',created.id);
        });
    };
  });
}
function previewDatabase() {
  const config=readLookup(new FormData($('#configure')));
  const source=data.databases.find(s=>s.id===config.source);
  const title=esc(source.name)+' · '+esc(config.schema+'.'+config.table);
  modal('Preview query',`<p class="hint">${title}</p>`+
    view.field('Search value for '+esc(config.match),'input','','required maxlength="4000" autocomplete="off"')+
    '<p class="hint">Reads up to five rows. This preview skips downstream steps and run history.</p>',
    'Preview',async ({input})=>{
      const form=$('#modal-form');
      const result=await post('/databases/'+config.source+'/preview',{config,input});
      if (dialog.open && form.isConnected) modal('Query results',view.databaseResult(result)+
        '<button class="text-btn" type="button" data-action="preview-database">Try another value</button>');
    });
}
async function action(button) {
  const {action:key,id,type}=button.dataset;
  hideMenu();
  if (running && ['delete-flow','rename','duplicate-flow','create'].includes(key)) return notify('Wait for this run to finish.');
  switch(key) {
    case 'page': return navigate(id);
    case 'navigation': return popup(button,view.links(page));
    case 'workspace': return modal('Local workspace',`<p class="detail">Orchesprig runs on this computer. Node stores workflows, recent run data and articles in SQLite. This single-user prototype has no authentication. Avoid entering secrets.</p>
      <button class="text-btn" data-action="help">${icon('help',17)}Help & shortcuts</button>`);
    case 'workflows': return popup(button,`<small>Workflows</small>${data.workflows.map(w=>view.menuItem('open-flow',w.id===flow.id?'check':'flow',w.name,w.id)).join('')}<hr>${view.menuItem('create','plus','New workflow')}${flowActions(flow.id)}`);
    case 'flow-options': return popup(button,flowActions(id));
    case 'open-flow': return navigate('workflows',id);
    case 'rename': case 'duplicate-flow': case 'create': case 'delete-flow': return flowDialog(key,id);
    case 'help': return modal('Help & shortcuts',view.help());
    case 'dismiss': return dialog.close();
    case 'save': await flush(); return notify('Saved to local SQLite · revision '+flow.revision);
    case 'run': return run();
    case 'history': return history();
    case 'trace': return showRun(id);
    case 'close-panel': return closePanel();
    case 'undo': return restore(undo,redo);
    case 'redo': return restore(redo,undo);
    case 'library': return library($('.builder').classList.contains('collapsed'));
    case 'start-input': return canvas.add('input');
    case 'cancel-wire': return canvas.cancel();
    case 'insert': return canvas.insert(id,type);
    case 'disconnect': return change(g=>{g.edges=g.edges.filter(e=>e.id!==id);});
    case 'node-menu': {
      const n=button.closest('[data-node]').dataset.node;
      return popup(button,view.menuItem('configure','sliders','Configure',n)+view.menuItem('copy-node','copy','Duplicate',n)+
        view.menuItem('remove-node','trash','Delete node',n,'class="danger"'));
    }
    case 'configure': return configure(id);
    case 'copy-node': {
      const original=structuredClone(nodeById(id));
      if (original.type==='search') original.config.enabledFor='';
      return canvas.add(original.type,null,original);
    }
    case 'remove-node': return removeNode(id);
    case 'hand': case 'pointer': return canvas.setHand(key==='hand');
    case 'in': return canvas.zoom(1.2);
    case 'out': return canvas.zoom(1/1.2);
    case 'zoom-reset': return canvas.resetZoom();
    case 'toggle-view': return canvas.toggleView();
    case 'fit': return canvas.fit();
    case 'setup': return modal(types[id].label,view.setup(id));
    case 'databases': return modal('Databases',view.databaseList(data.databases));
    case 'query-table': return queryTable(id,Number(button.dataset.index));
    case 'connect-database': return connectDatabase();
    case 'preview-database': return previewDatabase();
    case 'refresh-database': {
      button.disabled=true;
      button.textContent='Refreshing…';
      try { displayDatabases(await post('/databases/'+id+'/refresh',{})); }
      finally { button.disabled=false; button.textContent='Refresh schema'; }
      return;
    }
    case 'disconnect-database': return modal('Disconnect database?',
      `<p class="detail">Disconnect <b>${esc(data.databases.find(s=>s.id===id).name)}</b>? Nodes that use it will need a new source. The original database and past run results will stay intact.</p>`,
      'Disconnect',async()=>displayDatabases(await api('/databases/'+id,'DELETE',{})),true);
    case 'documents': return articles();
    case 'article': return modal('Add article',view.articleForm(),'Add article',async values=>
      refreshDocuments(await post('/documents',values)));
    case 'delete-article': return modal('Delete article?',`<p class="detail">Remove “${esc(data.documents.find(d=>d.id===Number(id)).title)}” from this collection? Existing run history will be retained.</p>`,
      'Delete',async()=>refreshDocuments(await api('/documents/'+id,'DELETE',{})),true);
  }
}
function removeNode(id) {
  change(g=>{
    g.nodes=g.nodes.filter(n=>n.id!==id);
    g.edges=g.edges.filter(e=>e.from!==id && e.to!==id);
  });
}
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target)) hideMenu();});
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-action]');
  if (button) action(button).catch(errorMessage);
});
document.addEventListener('change',e=>{
  const {name,value}=e.target;
  if (name==='engine') locationFields(value);
  if (name==='dbSource') selectTable(value);
  if (name==='dbTable') selectTable($('#lookup [name=dbSource]').value,Number(value));
  if (name==='operation') $('#transform-template').hidden=value!=='Template';
  if (name==='provider') {
    $('#model-fields').hidden=value==='template';
    $('#template-note').hidden=value!=='template';
  }
});
document.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.target;
  try {
    if (form.id==='configure') return applyConfig(form);
    if (!onConfirm) return;
    const submit=form.querySelector('.panel-footer .btn:last-child');
    if (submit.disabled) return;
    const label=submit.textContent;
    submit.disabled=true;
    if (label==='Connect') submit.textContent='Reading schema…';
    if (label==='Preview') submit.textContent='Querying…';
    try {
      const fields=new FormData(form);
      await onConfirm(Object.fromEntries(fields),fields);
      if (form.isConnected) dialog.close();
    } finally { submit.disabled=false; submit.textContent=label; }
  } catch(error) { if (form.isConnected) errorMessage(error); }
});
document.addEventListener('keydown',e=>{
  if (dialog.open) return;
  const ctrl=e.ctrlKey||e.metaKey, key=e.key.toLowerCase();
  if (key==='escape') {
    if (cancelLibraryDrag) return cancelLibraryDrag();
    if (!menu.hidden) return hideMenu();
    canvas?.cancel();
    if (narrow.matches && canvas) library(false);
    return closePanel();
  }
  if (!canvas) return;
  if (ctrl && key==='enter') { e.preventDefault(); return run().catch(errorMessage); }
  if (e.target.closest('input,textarea,select')) return;
  if (ctrl && ['z','y'].includes(key)) {
    e.preventDefault();
    return key==='y' || e.shiftKey ? restore(redo,undo) : restore(undo,redo);
  }
  if (ctrl || e.altKey) return;
  if (key==='/') { e.preventDefault(); library(true); $('#filter').focus(); }
  if (key==='delete' && selected) removeNode(selected);
  if (key==='f') canvas.fit();
  if (key==='h' || key==='v') canvas.setHand(key==='h');
  if (key===' ' && !e.target.closest('button,summary')) { e.preventDefault(); canvas.setSpace(true); }
});
document.addEventListener('keyup',e=>{ if (e.key===' ') canvas?.setSpace(false); });
window.addEventListener('blur',()=>canvas?.setSpace(false));
window.addEventListener('beforeunload',e=>{
  if (dirty || saving) { e.preventDefault(); e.returnValue=true; }
});
navigate().catch(error=>{
  main.innerHTML=`<div class="loading">${esc(error.message)} <button class="btn" data-action="page" data-id="workflows">Retry</button></div>`;
});
