import { types, options, collections, inPorts, connectionProblem, databaseEngines, matchModes } from './graph.js';
import { esc, tool, icon } from './icons.js';

const date = time => new Date(time).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
const duration = ms => ms >= 1000 ? (ms/1000).toFixed(2)+' s' : ms < 1 ? '<1 ms' : Math.round(ms)+' ms';
const tile = (t, size=18) => `<span class="tile ${types[t].color}">${icon(types[t].icon,size)}</span>`;
export const menuItem = (action, glyph, label, key='', attr='') =>
  `<button data-action="${action}" data-id="${key}" ${attr}>${icon(glyph,16)}<span>${esc(label)}</span></button>`;
export const nav = { dashboard: 'dashboard', workflows: 'flow', integrations: 'blocks', team: 'team' };
export const links = page => Object.entries(nav).map(([name,glyph]) =>
  `<button data-action="page" data-id="${name}" ${page===name?'aria-current="page"':''}>${icon(glyph,18)}${name[0].toUpperCase()+name.slice(1)}</button>`).join('');
export function header(page) {
  return `${tool('navigation','menu','Open navigation','id="nav-toggle"')}
    <button class="brand" data-action="page" data-id="workflows"><img src="/sprig.svg" width="34" height="34" alt="">Orchesprig</button>
    <nav>${links(page)}</nav>
    <div class="right"><button class="server" data-action="workspace"><i></i>Local server</button>
      <span class="separator"></span><button class="avatar" data-action="workspace" aria-label="Local workspace details" title="Local workspace">LW</button>
    </div>`;
}

function library() {
  return `<div class="library-header"><h2>Node library</h2>${tool('library','panel','Collapse library')}</div>
    <label class="filter">${icon('search',17)}<input type="search" id="filter" placeholder="Search nodes" aria-label="Search nodes"><kbd>/</kbd></label>
    <div class="catalog">${[...new Set(Object.values(types).map(t=>t.group))].map(group => `
      <details open><summary>${group}${icon('down',14)}</summary>
        ${Object.entries(types).filter(([,t])=>t.group===group).map(([type,t])=>
          `<button type="button" class="lib-item" data-id="${type}" title="Drag ${t.label} onto the workspace" aria-description="Drag to the workspace or press Enter to add">${tile(type,17)}${t.label}${icon('grip',16)}</button>`).join('')}
      </details>`).join('')}
      <p id="no-match" hidden>No matching nodes</p>
    </div>
    <button class="help" data-action="help">${icon('help',18)}Help & shortcuts${icon('keyboard',18)}</button>`;
}
export function editor(flow) {
  return `<div class="toolbar">
    <button data-action="workflows" class="flow-picker" aria-label="Choose or manage workflows">
      <span class="flow-icon">${icon('flow',19)}</span><span id="flow-name">${esc(flow.name)}</span>${icon('down',16)}
    </button>
    <span class="separator"></span><button id="saved" data-action="save">${icon('cloud',17)}Saved locally</button>
    <div class="right">
      ${tool('undo','undo','Undo (Ctrl+Z)','disabled')+tool('redo','redo','Redo (Ctrl+Shift+Z)','disabled')}
      <span class="separator"></span>
      <button class="btn" data-action="history" title="Run history">${icon('history',17)}<span>Run history</span></button>
      <button class="btn primary" data-action="run" title="Run workflow (Ctrl+Enter)">${icon('play',15)}<span>Run<span class="long"> workflow</span></span></button>
    </div>
  </div>
  <section class="builder">
    <div class="shade" hidden data-action="library"></div>
    <aside class="library">${library()}</aside>
    <div class="canvas" aria-label="Workflow canvas">
      <div class="stage"><svg class="wires" width="1" height="1"></svg><div class="inserts"></div><div class="cards"></div></div>
      <div class="mobile-bar">
        <button class="show-library btn" data-action="library">${icon('panel',17)}Nodes</button>
        <div class="mobile-history">${tool('undo','undo','Undo (Ctrl+Z)','disabled')+tool('redo','redo','Redo (Ctrl+Shift+Z)','disabled')}</div>
        <button class="toggle-view btn" data-action="toggle-view"></button>
      </div>
      <div class="compact-steps"></div>
      <div class="empty-canvas" hidden><span class="tile purple">${icon('flow',24)}</span><h2>Start a workflow</h2>
        <p>Add an input, then connect it to a tool or output.</p><button class="btn" data-action="start-input">${icon('plus')}Add Chat Input</button>
      </div>
      <button class="connect-hint" hidden data-action="cancel-wire">Select a matching port ${icon('close',15)}</button>
      <div class="canvas-tools">
        <div>${tool('pointer','pointer','Select nodes (V)','data-mode="pointer"')+tool('hand','hand','Pan canvas (H)','data-mode="hand"')}</div>
        <div>${tool('out','minus','Zoom out')}<button class="zoom" data-action="zoom-reset" title="Reset zoom">100%</button>${tool('in','plus','Zoom in')}<span class="separator"></span>${tool('fit','fit','Fit workflow (F)')}</div>
      </div>
      <button class="minimap" aria-label="Recenter canvas" title="Click to recenter"></button>
    </div>
    <aside id="panel" hidden></aside>
  </section>`;
}
export const panelTitle = (title, glyph='', back=false) =>
  `<div class="panel-title">${back?tool('history','back','Return to history'):glyph}<h2>${esc(title)}</h2>${tool('close-panel','close','Close panel')}</div>`;
export function field(label,name,value,extra='') {
  return `<label class="field">${label}<input type="text" name="${name}" value="${esc(value)}" ${extra}></label>`;
}
const area = (label,key,value,rows=4) => `<label class="field">${label}<textarea name="${key}" rows="${rows}" maxlength="4000">${esc(value)}</textarea></label>`;
export const select = (label,key,value,list=options[key],labels=list) => `<label class="field">${label}
  <select name="${key}">${list.map((v,i)=>`<option value="${esc(v)}" ${value===v?'selected':''}>${esc(labels[i])}</option>`).join('')}</select></label>`;
const tip = text => `<p class="hint">${text}</p>`;
const count = c => select('Maximum results','limit',c.limit,[1,2,3,4,5]);
function settings(n, data) {
  const c = n.config, { model, search } = data.providers;
  switch (n.type) {
    case 'input': return area('Message','message',c.message,6) + tip('The server passes this text to all connected steps.');
    case 'agent': return area('Prompt template','template',c.template,6) + tip('Use <code>{{input}}</code> for the incoming text and <code>{{context}}</code> for retrieved articles. The local template returns the rendered text. A connected model server receives it as a system prompt alongside the input.');
    case 'model': return select('Provider','provider',c.provider,options.provider,['Local template','OpenAI-compatible · local']) +
      `<div id="model-fields" ${c.provider==='template'?'hidden':''}>${field('Model ID','model',c.model,'maxlength="120"')}
        ${tip(model ? 'Prompts go to '+esc(model) : 'Unconfigured. Set ORCHESPRIG_MODEL_URL to a local chat completions endpoint and restart Node.')}</div>
       <div id="template-note" ${c.provider!=='template'?'hidden':''}>${tip('Formats the agent template with local data. No model inference or external request.')}</div>`;
    case 'knowledge': return select('Collection','collection',c.collection) + count(c) + tip('The agent uses incoming text to find articles by keyword. Matches in titles have extra weight.') +
      '<button class="text-btn" type="button" data-action="documents">Manage articles</button>';
    case 'transform': return select('Operation','operation',c.operation) + `<div id="transform-template" ${c.operation==='Template'?'':'hidden'}>
      ${area('Text template','template',c.template)}${tip('Use <code>{{input}}</code> to include the previous step’s text.')}</div>`;
    case 'search': return `<div class="note"><strong>SearXNG</strong><p>${esc(search || 'No provider endpoint configured.')}</p></div>
      ${tip('When enabled, each run sends incoming text as a query to this SearXNG instance, which may forward it to search engines. Results pass downstream as JSON with titles, URLs and snippets.')}
      <label class="check"><input type="checkbox" name="enabledFor" ${search?'':'disabled'} ${search && search===c.enabledFor?'checked':''}>Enable web search</label>
      ${!search?tip('Set ORCHESPRIG_SEARCH_URL and restart Node to enable this option.'):''}${count(c)}`;
    case 'api': return select('Local endpoint','route',c.route) + tip('Makes a POST request to this Node server. Text statistics returns word and character counts. Server time returns the current UTC timestamp.');
    case 'database': return '<div id="lookup">'+databaseFields(c,data.databases)+'</div>';
    case 'output': return select('Format','format',c.format) + tip('The full response is stored with the run. Pretty JSON requires valid JSON text.');
  }
}
const connectButton = '<button class="text-btn" type="button" data-action="connect-database">'+icon('plus',15)+'Connect database</button>';
const qualifiedName = t => t.schema+'.'+t.name;
export function databaseFields(c,databases) {
  const source=databases.find(s=>s.id===c.source);
  const missing=!!c.source && !source;
  const ids=['',...databases.map(s=>s.id)];
  const names=['Sample orders · preset',...databases.map(s=>s.name+' · '+databaseEngines[s.engine])];
  if (missing) { ids.push(c.source); names.push('Disconnected source'); }
  let html=select('Data source','dbSource',c.source||'',ids,names)+connectButton;
  if (missing) return html+tip('This source is disconnected. Select a new source and table.');
  if (!source) return html+select('Order lookup','field',c.field||options.field[0])+
    tip('Try ORD-1042, ORD-1043 or ORD-1044. Choose Sample tables or connect a database to select your own columns.');
  const tables=source.catalog;
  const index=tables.findIndex(t=>t.schema===c.schema && t.name===c.table);
  html+=select('Table','dbTable',index,[-1,...tables.map((_,i)=>i)],
    ['Choose a table…',...tables.map(qualifiedName)]);
  if (index===-1) return html+tip(c.table?'This table is no longer available. Select another table.':
    'Choose a table to search its columns. The incoming text supplies the search value.');
  return html+queryFields(c,tables[index]);
}
function queryFields(c,table,standalone=false) {
  const fields=table.columns;
  const stale=c.columns?.some(name=>!fields.includes(name)) || (c.match && !fields.includes(c.match));
  const match=fields.includes(c.match)?c.match:'';
  const sampleTip=c.source==='sample'?(c.table==='customers'?' Try region equals West.':' Try id equals ORD-1042.'):'';
  return (stale?'<div class="error">Some columns are unavailable. Review the selection.</div>':'')+
    '<div class="query-pair">'+select('Search column','match',match,['',...fields],['Choose…',...fields])+
    select('Match type','operator',c.operator||matchModes[0],matchModes)+'</div>'+
    (standalone?field('Search value','input',c.input||'','required maxlength="4000" autocomplete="off"')+tip('Preview reads up to five rows without saving a run.'+sampleTip):
      tip('Searches for the incoming text.'+sampleTip))+
    `<fieldset class="query-columns"><legend>Return columns <small>Up to 20</small></legend><div>
      ${fields.map(name=>`<label class="check"><input name="columns" type="checkbox" value="${esc(name)}" ${c.columns?.includes(name)?'checked':''}>${esc(name)}</label>`).join('')}
    </div></fieldset>
    <div class="query-pair"><label class="field">Row limit<input name="rowLimit" type="number" min="1" max="100" required value="${c.rowLimit??10}"></label>
    ${standalone?'<small>1–100 per run</small>':'<button type="button" class="btn" data-action="preview-database">'+icon('search',16)+'Preview query</button>'}</div>`+
    (standalone?'':tip('Runs save matching rows locally and pass them downstream as JSON. An enabled Web Search node can send that text to its provider.'));
}
export function queryTable(source,index,values) {
  const table=source.catalog[index];
  return `<p class="hint">${esc(source.name)} · ${esc(qualifiedName(table))}</p>
    <input type="hidden" name="dbSource" value="${source.id}">
    <input type="hidden" name="dbTable" value="${index}">`+queryFields({...values,source:source.id,table:table.name},table,true);
}
export function databaseResult({output,database}) {
  const rows=JSON.parse(output), {name,table,columns,limit}=database;
  return `<small class="query-meta">${esc(name)} · ${esc(table)} · ${rows.length} ${rows.length===1?'row':'rows'} (limit ${limit})</small>`+
    (!rows.length?'<div class="blank">No matching rows.</div>':
      `<div class="query-table" tabindex="0"><table><thead><tr>${columns.map(c=>'<th>'+esc(c)+'</th>').join('')}</tr></thead>
      <tbody>${rows.map(r=>`<tr>${columns.map(c=>'<td>'+(r[c]===null?'<em>null</em>':esc(r[c]))+'</td>').join('')}</tr>`).join('')}</tbody></table></div>`);
}
export function inspector(n,data,graph) {
  const edges = graph.edges.filter(e => e.from === n.id || e.to === n.id);
  const available = inPorts(n.type).map(port=>{
    if (edges.some(e=>e.to===n.id && e.port===port)) return '';
    const sources = graph.nodes.filter(source => !connectionProblem(graph.nodes,graph.edges,{from:source.id,to:n.id,port}));
    const label = port==='input'?'text input':port;
    if (!sources.length) return tip('No available '+label+' connection.');
    return select('Connect '+label,'connect-'+port,'',['',...sources.map(s=>s.id)],
      ['Choose a node…',...sources.map(s=>s.name)]);
  }).join('');
  return panelTitle(types[n.type].label,tile(n.type)) +
    `<form id="configure" data-id="${n.id}"><div class="panel-body">
      ${field('Node name','name',n.name,'maxlength="64" required')}
      ${settings(n,data)}
      <section class="connections"><h3>Connections (${edges.length})</h3>
      ${edges.map(e => {
        const target = graph.nodes.find(o => o.id === (n.id===e.to?e.from:e.to));
        return `<div>${tile(target.type,15)}<span>${n.id===e.to?'From':'To'} ${esc(target.name)}</span>${tool('disconnect','close','Disconnect','data-id="'+e.id+'"')}</div>`;
      }).join('') || tip('Connect an input on the receiving node, or drag between matching ports on the canvas.')}
      ${available}</section>
    </div>
    <div class="panel-footer">${tool('remove-node','trash','Delete node','data-id="'+n.id+'"')}<button type="button" class="btn" data-action="close-panel">Cancel</button><button class="btn primary">Apply changes</button></div></form>`;
}
export function rows(runs,global=false) {
  return runs.map(r => `<button class="run-row" data-action="trace" data-id="${r.id}">
    <span class="status ${r.status}">${icon(r.status==='failed'?'alert':'check',16)}</span>
    <span><b>${global?esc(r.name):r.status==='failed'?'Failed':'Succeeded'}</b><small>${esc(date(r.started))} · v${r.revision}</small></span>
    <small>${esc(duration(r.duration))}</small>${icon('right',15)}</button>`).join('') ||
    '<div class="blank">No runs yet. Run a workflow to see results here.</div>';
}
function searchResults(s) {
  return `<small>SearXNG · ${esc(s.provider)}</small>` + s.results.map(r =>
    `<div class="result"><a target="_blank" rel="noopener noreferrer" href="${esc(r.url)}">${esc(r.title)} ${icon('external',14)}</a><small>${esc(r.url)}</small><p>${esc(r.snippet)}</p></div>`).join('');
}
export function trace(run) {
  const failed = run.status==='failed';
  const outputs = run.steps.filter(s => s.type === 'output' && s.status === 'succeeded');
  return `<div class="panel-body trace">
    <div class="run-summary"><span class="badge ${run.status}">${icon(failed?'alert':'check',14)}${failed?'Failed':'Succeeded'}</span>
      <span>${esc(duration(run.duration))} · v${run.revision}</span></div>
    <p class="hint">${esc(run.name)} · ${esc(date(run.started))}</p>
    ${failed?`<div class="error">${esc(run.error)}</div>`:''}
    ${outputs.map(s=>{
      const source=run.steps.find(other=>other.id===s.sourceId);
      return `<h3>${esc(s.name)}</h3>` + (source?.database ? databaseResult(source) :
        source?.results ? searchResults(source) : `<pre class="response">${esc(s.output)}</pre>`);
    }).join('')}
    <h3>Execution steps (${run.steps.length})</h3>
    ${run.steps.map(s=>`<details class="step" ${s.error?'open':''}>
      <summary>${tile(s.type,16)}<b>${esc(s.name)}</b><small>${esc(duration(s.duration))}</small>${icon('down',15)}</summary>
      <div>${s.input!==undefined?`<small>Input</small><pre>${esc(s.input)}</pre>`:''}
        ${s.mode?`<small>Engine · ${esc(s.mode)}</small>`:''}
        ${s.sources?.length?`<small>Sources · ${esc(s.sources.join(', '))}</small>`:''}
        ${s.results ? searchResults(s) : ''}
        ${s.database ? databaseResult(s) : ''}
        <small>${s.error?'Error':'Output'}</small><pre>${esc(s.error || s.output)}</pre>
      </div></details>`).join('')}
  </div>`;
}
const heading = (title,subtitle,action='') => `<div class="heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
const newFlow = `<button class="btn primary" data-action="create">${icon('plus',17)}New workflow</button>`;
export function dashboard({ workflows, runs, documents }) {
  const good = runs.filter(r=>r.status==='succeeded').length;
  const metrics = [['flow','purple','Workflows',workflows.length], ['history','blue','Stored runs',runs.length],
    ['check','green','Success rate',runs.length?Math.round(100*good/runs.length)+'%':'—'],['book','orange','Knowledge articles',documents.length]];
  return `${heading('Dashboard','Activity in your local workspace. Includes up to 100 recent runs per workflow.',newFlow)}
    <section class="metrics">${metrics.map(([glyph,color,label,value])=>`<div class="box"><span class="tile ${color}">${icon(glyph,21)}</span>
      <div><small>${label}</small><b>${value}</b></div></div>`).join('')}</section>
    <div class="cols"><section class="box"><h2>Workflows</h2>
      ${workflows.map(w=>`<div class="flow-row"><button data-action="open-flow" data-id="${w.id}"><span class="tile purple">${icon('flow',19)}</span>
        <span><b>${esc(w.name)}</b><small>${w.nodes} nodes · ${w.runs} runs · Updated ${esc(date(w.updated))}</small></span></button>
        ${tool('flow-options','more','Workflow options','data-id="'+w.id+'"')}</div>`).join('')}</section>
    <section class="box"><h2>Recent runs</h2>${rows(runs.slice(0,12),true)}</section></div>`;
}

export function integrations({ providers, documents, databases }) {
  const card = (type, title, description, state, action, label) => `<div class="box connector">
    <div>${tile(type,22)}<span class="badge ${state==='Unconfigured'?'':'succeeded'}">${state}</span></div>
    <h2>${title}</h2><p>${description}</p>
    <button class="text-btn" data-action="${action}" data-id="${type}">${label}${icon('right',15)}</button>
  </div>`;
  return heading('Integrations','Local tools and optional endpoints available to workflow nodes.') +
    `<section class="integrations">
    ${card('knowledge','Knowledge base',documents.length+' articles across two local collections. Retrieve matching text by keyword.','Local','documents','Manage articles')}
    ${card('model','Language model',providers.model?esc(providers.model):'Use an OpenAI-compatible chat endpoint on this machine. Local templates work without a model.',providers.model?'Configured':'Unconfigured','setup','Model setup')}
    ${card('search','Web search',providers.search?'SearXNG · '+esc(providers.search):'Connect a SearXNG JSON endpoint. Search stays off until enabled in a node.',providers.search?'Configured':'Unconfigured','setup','Search setup')}
    ${card('database','Databases','Search selected columns in SQLite, PostgreSQL, MySQL / MariaDB or SQL Server.',databases.length>1?(databases.length-1)+' registered':'Sample data','databases','Manage databases')}
    ${card('api','Local API','Request text statistics or the current server time over HTTP from the Node backend.','Local','setup','View endpoints')}
    ${card('transform','Text tools','Transform incoming text using templates, case changes, trimming and word counts.','Local','setup','View operations')}
    </section>`;
}
export function setup(type) {
  const details = {
    search: 'Set <code>ORCHESPRIG_SEARCH_URL</code> to the full SearXNG search URL, for example <code>http://127.0.0.1:8080/search</code>. Restart Node. JSON must be enabled on the instance. Insert a Web Search node and enable it. Each run sends the upstream text to this provider, which may contact other search engines. Changing the endpoint requires a new opt-in.',
    model: 'Set <code>ORCHESPRIG_MODEL_URL</code> to a loopback chat completions URL and restart Node. Select the local OpenAI-compatible provider and enter the served model ID in a Language Model node. Only unauthenticated local endpoints are supported. The default template mode does not run an LLM.',
    api: '<code>POST /api/tools/statistics</code> counts words and characters in the incoming text. <code>POST /api/tools/time</code> returns UTC. API Request nodes can call these local routes only.',
    transform: 'Insert Text Transform between two connected nodes. Use <code>{{input}}</code> in a template to wrap text, or choose Uppercase, Lowercase, Trim or Word count.'
  };
  return `<p class="detail">${details[type]}</p>`;
}
export function databaseList(databases) {
  return connectButton+`<p class="hint">Use a Database node to search these tables. Only the selected fields are returned.</p>
    ${databases.map(s=>`<details class="step"><summary>${tile('database',16)}<b>${esc(s.name)}</b>
      <small>${databaseEngines[s.engine]} · ${s.catalog.length} ${s.catalog.length===1?'table':'tables'}</small>${icon('down',15)}</summary>
      <div>${s.id==='sample'?'':`<div class="db-actions">
        <button type="button" class="text-btn" data-action="refresh-database" data-id="${s.id}">Refresh schema</button>
        <button type="button" class="text-btn danger" data-action="disconnect-database" data-id="${s.id}">Disconnect</button></div>`}
      ${s.catalog.map((t,index)=>`<div class="schema"><b>${esc(qualifiedName(t))}</b>
        <button type="button" class="text-btn" data-action="query-table" data-id="${s.id}" data-index="${index}">Query table</button>
        <small>${esc(t.columns.join(', '))}</small></div>`).join('')}</div>
    </details>`).join('')}`;
}
export function locationFields(engine) {
  return engine==='sqlite'
    ? field('Absolute SQLite file path','location','','required maxlength="1024" autocomplete="off" placeholder="C:\\Data\\sales.sqlite"')+
      tip('Reads an existing local .db, .sqlite or .sqlite3 file in place, in read-only mode.')
    : field('ODBC data source name (DSN)','location','','required maxlength="64" autocomplete="off" placeholder="SalesReadOnly"')+
      '<p id="driver-status" role="status" class="hint">Checking local ODBC drivers…</p>'+
      tip('Use an existing '+databaseEngines[engine]+' DSN with read-only access. The DSN may connect to a remote server. Do not enter passwords or connection strings.');
}
export function databaseForm() {
  return select('Database type','engine','sqlite',Object.keys(databaseEngines),Object.values(databaseEngines))+
    field('Connection name','name','','required maxlength="64" placeholder="Sales"')+
    '<div id="location-fields">'+locationFields('sqlite')+'</div>'+
    tip('Connect reads the schema and stores the source reference and column names locally. Anyone with access to this workspace can query the source.');
}
export function documentList(data) {
  return `<p class="hint">Local text articles. Includes example content. New runs use the latest collection.</p>
    <button class="btn primary" data-action="article">${icon('plus',16)}Add article</button>
    ${collections.map(c=>`<h3>${c}</h3>${data.documents.filter(d=>d.collection===c).map(d=>`
      <details class="step"><summary>${icon('file',16)}<b>${esc(d.title)}</b>${icon('down',15)}</summary>
        <div><pre>${esc(d.body)}</pre><button class="text-btn danger" data-action="delete-article" data-id="${d.id}">Delete article</button></div>
      </details>`).join('')}`).join('')}`;
}
export function articleForm() {
  return select('Collection','collection',collections[0]) + field('Article title','title','','required maxlength="64"') +
    area('Article text','body','',7);
}
const roles = {
  Admin: ['Build and run workflows', 'Configure integrations', 'Manage team access', 'View run history'],
  Builder: ['Build and run workflows', 'View run history'],
  Viewer: ['View run history']
};
export function team() {
  const members = [['Avery Chen','Admin','Engineering'],['Jordan Lee','Builder','Customer support'],['Maya Shah','Builder','Operations'],['Alex Morgan','Viewer','Product']];
  return heading('Team <span class="badge demo">Demo data</span>','Example members and permissions only. This local server has no sign-in or access controls.') +
    `<div class="cols"><section class="box"><h2>Workspace members</h2>
      ${members.map(([name,role,team],i)=>`<div class="member"><span class="avatar ${['purple','green','orange','blue'][i]}">${name.split(' ').map(w=>w[0]).join('')}</span>
       <span><b>${name}</b><small>${team}</small></span><span class="badge">${role}</span></div>`).join('')}</section>
    <section class="box"><h2>Role permissions</h2><div class="roles">${Object.entries(roles).map(([role,abilities])=>`<details open><summary>${role}${icon('down',16)}</summary>
       ${abilities.map(a=>`<p>${icon('check',16)}${a}</p>`).join('')}</details>`).join('')}</div></section></div>`;
}
export function help() {
  return `<div class="detail"><p>Drag a library item onto the workspace to add it. Press Esc to cancel a drag. With a keyboard, focus a library item and press Enter. Click a placed node to configure it. Drag between ports or select two ports to connect. Use the + on a line to insert a step.</p>
    <p>The sample agent searches local articles by keyword and fills a template. Try “How do I invite a teammate?” in Chat Input. Open Integrations for model and search setup.</p></div>
    ${[['Search nodes','/'],['Run workflow','Ctrl + Enter'],['Undo / redo','Ctrl + Z / Y'],['Pan / select','H / V'],['Fit workflow','F'],['Delete selected node','Delete'],['Cancel or close','Esc']].map(([a,b])=>`<div class="shortcut">${a}<kbd>${b}</kbd></div>`).join('')}`;
}
