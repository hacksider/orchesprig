import { types, inPorts, isResource, connectionProblem, node } from './graph.js';
import { icon, esc, tool } from './icons.js';

const width = n => types[n.type].width || 232;
const height = n => types[n.type].height || 162;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const id = () => crypto.randomUUID();
const color = type => types[type].color;
const position = (x,y) => `left:${x}px;top:${y}px`;
const center = n => ({ x:n.x + width(n)/2, y:n.y + height(n)/2 });
const portX = port => port === 'model' ? 0.25 : 0.75;

// A click, a canceled touch scroll or a second pointer must never commit a drop.
export function trackLibraryDrag(item, start, preview, finish) {
  const { pointerId, clientX, clientY }=start;
  const threshold=start.pointerType==='touch' ? 14 : 8;
  const moved=e=>Math.hypot(e.clientX-clientX,e.clientY-clientY)>=threshold;
  const controller=new AbortController();
  const options={signal:controller.signal};
  let dragging=false;
  function move(e) {
    if (e.pointerId!==pointerId || (!dragging && !moved(e))) return;
    dragging=true;
    preview(e);
  }
  function end(e) {
    if (controller.signal.aborted || (e && e.pointerId!==pointerId)) return;
    controller.abort();
    if (item.hasPointerCapture(pointerId)) item.releasePointerCapture(pointerId);
    finish(e?.type==='pointerup' && dragging && moved(e) ? e : null);
  }
  const cancel=()=>end(null);
  item.setPointerCapture(pointerId);
  item.addEventListener('pointermove',move,options);
  item.addEventListener('pointerup',end,options);
  item.addEventListener('pointercancel',end,options);
  item.addEventListener('lostpointercapture',end,options);
  item.ownerDocument.defaultView.addEventListener('blur',cancel,options);
  return cancel;
}

export function bounds(nodes) {
  if (!nodes.length) return { x:0, y:0, w:920, h:452 };
  const x = Math.min(...nodes.map(n => n.x)), y = Math.min(...nodes.map(n => n.y));
  return { x, y, w: Math.max(...nodes.map(n => n.x + width(n))) - x,
    h: Math.max(...nodes.map(n => n.y + height(n))) - y };
}
function anchor(n, port) {
  if (port === 'out') return isResource(n.type) ? { x:center(n).x, y:n.y } : { x:n.x + width(n), y:center(n).y };
  return port === 'input' ? { x:n.x, y:center(n).y } : { x:n.x + width(n)*portX(port), y:n.y + height(n) };
}
// Use automatic placement for keyboard additions and the compact Steps layout.
// Canvas drops use the pointer position in graph coordinates.
export function placeNode(n, {nodes,edges}, fallback) {
  let {x,y}=fallback;
  const source = nodes.findLast(other => !isResource(other.type) && other.type!=='output'
    && !edges.some(e=>e.from===other.id));
  if (source && inPorts(n.type).includes('input')) {
    x=source.x+width(source)+94+width(n)/2;
    y=center(source).y;
  } else if (isResource(n.type)) {
    const target = nodes.find(other=>other.type==='agent' && !edges.some(e=>e.to===other.id && e.port===n.type));
    if (target) {
      x=center(target).x + (n.type==='model'?-172:172);
      y=target.y+height(target)+120+height(n)/2;
    }
  }
  x=Math.round(x-width(n)/2);
  y=Math.round(y-height(n)/2);
  const free = (a,b) => !nodes.some(o => a < o.x+width(o)+20 && a+width(n)+20 > o.x &&
    b < o.y+height(o)+20 && b+height(n)+20 > o.y);
  for (let r=0;r<=12;r++) {
    for (let dx=-r;dx<=r;dx++) {
      const dy=r-Math.abs(dx);
      for (const sign of [1,-1]) {
        const a=x+dx*(width(n)+68), b=y+sign*dy*(height(n)+50);
        if (free(a,b)) return {x:a,y:b};
      }
    }
  }
  return {x,y};
}
function curve(a,b,vertical) {
  const d = vertical ? b.y - a.y : b.x - a.x;
  const bend = Math.max(48, Math.abs(d) * 0.55);
  const dx = vertical ? 0 : bend, dy = vertical ? -bend : 0;
  return `M${a.x},${a.y} C${a.x+dx},${a.y+dy} ${b.x-dx},${b.y-dy} ${b.x},${b.y}`;
}
function portButton(n, port, tint) {
  const p = anchor(n,port);
  const label = n.name + ' · ' + (port === 'out' ? 'output' : port);
  return `<button class="port ${tint}" data-port="${port}" aria-label="${esc(label)}" title="${esc(label)}" style="${position(p.x-n.x,p.y-n.y)}"></button>`;
}
function contents(n, cfg, result) {
  const c = n.config;
  const value = (title, text, more = '') => `<div class="node-label">${title}</div><div class="node-value ${more}">${text}</div>`;
  const choice = (glyph,text) => `<div class="node-choice">${icon(glyph,17)}<span>${esc(text)}</span>${icon('down',15)}</div>`;
  switch (n.type) {
    case 'input': return value('Message', esc(c.message) || 'Enter a message…');
    case 'agent': return value('Prompt template', esc(c.template).replace(/{{\s*(input|context)\s*}}/g,'<span class="variable">$&</span>')) +
      '<div class="socket-labels"><span>Model</span><span>Knowledge</span></div>';
    case 'output': {
      const preview=result?.output?.replace(/\s+/g,' ').trim();
      return value('Response', result ? esc(preview || 'Empty output') : 'Run to see output', preview ? '' : 'placeholder');
    }
    case 'model': return choice('cpu', c.provider === 'template' ? 'Local template' : c.model || 'Choose a model');
    case 'knowledge': return choice('database', c.collection);
    case 'transform': return value('Operation', esc(c.operation));
    case 'database': return c.source ? value('Database lookup',esc(c.table)+' · '+esc(c.match)+'\n'+c.columns.length+' fields · '+c.rowLimit+' rows max')
      : value('SQLite lookup', esc(c.field));
    case 'api': return value('Local POST', esc(c.route));
    case 'search': {
      const enabled = cfg.search && cfg.search === c.enabledFor;
      return value('SearXNG · ' + (enabled ? 'Enabled' : 'Disabled'), esc(cfg.search || 'No endpoint configured'));
    }
  }
}

// A portrait overview follows the text paths and nests attached resources.
// Switching to this view never changes the user's canvas coordinates.
function compactSteps({nodes, edges}, config, run) {
  const assigned = new Set(edges.map(e => e.to));
  const ordered = [];
  function visit(n) {
    if (!n || ordered.includes(n)) return;
    ordered.push(n);
    for (const e of edges.filter(e=>e.from===n.id && e.port==='input')) visit(nodes.find(t=>t.id===e.to));
  }
  for (const n of nodes) {
    if (!assigned.has(n.id) && (!isResource(n.type) || !edges.some(e=>e.from===n.id))) visit(n);
  }
  return ordered.map((n,i)=>{
    const incoming=edges.find(e=>e.to===n.id && e.port==='input');
    const from=nodes.find(s=>s.id===incoming?.from);
    const t=types[n.type], result=run?.steps.find(s=>s.id===n.id);
    const resources=edges.filter(e=>e.to===n.id && e.port!=='input').map(e=>nodes.find(s=>s.id===e.from));
    const link=from ? `<div class="compact-line ${color(from.type)}">
      <button data-edge="${incoming.id}" aria-label="Edit connection from ${esc(from.name)} to ${esc(n.name)}">${icon('plus',16)}
        ${ordered[i-1]!==from?'From '+esc(from.name):''}</button></div>` : '';
    return `${link}<article class="compact-card ${n.type} ${t.color}" data-node="${n.id}">
      <div class="node-head"><span class="tile">${icon(t.icon,20)}</span>
        <button class="node-title">${esc(n.name)}</button>
        ${result?`<span class="step-dot ${result.status}">${icon(result.error?'alert':'check',15)}</span>`:''}
        ${tool('node-menu','more','Node options')}</div>
      ${contents(n,config,result)}
      ${resources.length?`<div class="resources">${resources.map(r=>
        `<button class="${color(r.type)}" data-action="configure" data-id="${r.id}">
          <span class="tile">${icon(types[r.type].icon,17)}</span>
          <span><small>${esc(r.name)}</small>${esc(r.type==='knowledge'?r.config.collection:r.config.provider==='template'?'Local template':r.config.model || 'Choose model')}</span>
          ${icon('right',14)}
        </button>`).join('')}</div>`:''}
    </article>`;
  }).join('');
}

export function createCanvas(el, app) {
  const stage = el.querySelector('.stage'), wires = el.querySelector('.wires'), cards = el.querySelector('.cards');
  const map = el.querySelector('.minimap');
  const phone = matchMedia('(max-width: 720px)');
  const compact = el.querySelector('.compact-steps');
  let compactMode = phone.matches;
  let z = 1, tx = 0, ty = 0, hand = false, space = false, fitted = true;
  let gesture, pending, mapView, currentRun, selected, suppressClick = false;
  const active = new Map();
  const graph = () => app.flow().graph;
  const find = key => gesture?.kind==='node' && gesture.n.id===key ? gesture.n : graph().nodes.find(n => n.id === key);
  const world = (x,y) => ({ x:(x - tx)/z, y:(y - ty)/z });
  function pointer(event) {
    const rect = el.getBoundingClientRect();
    return { x:event.clientX-rect.left, y:event.clientY-rect.top };
  }
  const middle = () => ({x:el.clientWidth/2, y:el.clientHeight/2});
  function redrawView() {
    stage.style.transform = `translate(${tx}px,${ty}px) scale(${z})`;
    el.style.backgroundPosition = `${tx}px ${ty}px`;
    const grid = 20*z*Math.max(1,Math.round(1/z));
    el.style.backgroundSize = `${grid}px ${grid}px`;
    el.querySelector('.zoom').textContent = Math.round(z*100) + '%';
    drawMap();
  }
  function fit() {
    const b = bounds(graph().nodes), w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    const pad = w < 850 ? 40 : 100;
    z = clamp(Math.floor(Math.min((w-pad)/b.w,(h-132)/b.h)*100)/100,0.12,w >= 1350 ? 1.12 : 1);
    tx = Math.round((w-b.w*z)/2 - b.x*z);
    ty = Math.round((h-b.h*z)/2 - b.y*z - (h>540 ? 17 : 10));
    fitted = true;
    redrawView();
  }
  function zoom(factor, pt = middle()) {
    const old = z;
    z = clamp(z*factor,0.12,2);
    tx = pt.x - (pt.x-tx)*z/old;
    ty = pt.y - (pt.y-ty)*z/old;
    fitted = false;
    redrawView();
  }
  function drawMap() {
    if (!map.clientWidth) return;
    const b = bounds(graph().nodes);
    const scale = Math.min((map.clientWidth-38)/b.w,(map.clientHeight-32)/b.h);
    const x = (map.clientWidth-b.w*scale)/2 - b.x*scale, y = (map.clientHeight-b.h*scale)/2 - b.y*scale;
    mapView = { x,y,scale };
    map.innerHTML = graph().nodes.map(n=>find(n.id)).map(n =>
      `<span class="${color(n.type)}" style="${position(x+n.x*scale,y+n.y*scale)};width:${width(n)*scale}px;height:${height(n)*scale}px"></span>`).join('') +
      `<i style="${position(x-tx/z*scale,y-ty/z*scale)};width:${el.clientWidth/z*scale}px;height:${el.clientHeight/z*scale}px"></i>`;
  }
  function drawEdges() {
    let paths = '', buttons = '';
    for (const e of graph().edges) {
      const source = find(e.from), target = find(e.to);
      const a = anchor(source,'out'), b = anchor(target,e.port);
      const path = curve(a,b,e.port !== 'input');
      paths += `<g class="${color(source.type)}" data-edge="${e.id}"><path d="${path}"/><path class="hit" d="${path}"/></g>`;
      const insert = e.port === 'input';
      buttons += `<button data-edge="${e.id}" class="edge-btn ${insert?'insert':'unlink'}" style="${position((a.x+b.x)/2,(a.y+b.y)/2)}"
        aria-label="Edit connection from ${esc(source.name)} to ${esc(target.name)}" title="${insert?'Insert a step or disconnect':'Disconnect resource'}">${icon(insert?'plus':'close',14)}</button>`;
    }
    wires.innerHTML = paths + '<path class="preview"/>';
    el.querySelector('.inserts').innerHTML = buttons;
    drawMap();
  }
  function render() {
    const { nodes, edges } = graph();
    if (currentRun?.revision !== app.flow().revision) currentRun = null;
    el.classList.toggle('compact',compactMode);
    el.querySelector('.toggle-view').innerHTML = compactMode ? icon('flow',17)+'Canvas' : icon('layers',17)+'Steps';
    if (compactMode) compact.innerHTML = compactSteps(graph(),app.config(),currentRun);
    else compact.innerHTML='';
    cards.innerHTML = nodes.map(n => {
      const t = types[n.type], step = currentRun?.steps.find(s => s.id === n.id);
      return `<article data-node="${n.id}" class="node ${t.color} ${n.type} ${n.id===selected?'selected':''}" style="${position(n.x,n.y)};width:${width(n)}px;height:${height(n)}px">
        <div class="node-head"><span class="tile">${icon(t.icon,21)}</span>
          <button class="node-title" title="Configure ${esc(n.name)}">${esc(n.name)}</button>
          ${step ? `<span class="step-dot ${step.status}">${icon(step.error?'alert':'check',15)}</span>` : ''}
          ${tool('node-menu','more','Node options')}</div>
        <div class="node-content">${contents(n,app.config(),step)}</div>
        ${n.type==='output'?'':portButton(n,'out',t.color)}
        ${inPorts(n.type).map(p => {
          const source = find(edges.find(e => e.to===n.id && e.port===p)?.from);
          return portButton(n,p,source ? color(source.type) : p==='input' ? t.color : color(p));
        }).join('')}
      </article>`;
    }).join('');
    el.querySelector('.empty-canvas').hidden = !!nodes.length;
    drawEdges();
    showPending();
  }
  function select(key) {
    selected = key;
    for (const card of cards.children) card.classList.toggle('selected', card.dataset.node === key);
  }
  function showPending() {
    el.classList.toggle('connecting',!!pending);
    for (const port of cards.querySelectorAll('.port')) {
      const n = find(port.closest('.node').dataset.node);
      const which = port.dataset.port;
      port.classList.toggle('waiting', pending?.id===n.id && pending.port===which);
      const candidate = pending?.port==='out' ? {from:pending.id,to:n.id,port:which}
        : {from:n.id,to:pending?.id,port:pending?.port};
      const opposite = (pending?.port==='out') !== (which==='out');
      port.classList.toggle('match', !!pending && opposite && !connectionProblem(graph().nodes,graph().edges,candidate));
    }
    el.querySelector('.connect-hint').hidden = !pending;
  }
  function connect(start, end) {
    if (start.port !== 'out') [start,end] = [end,start];
    const g = graph(), edge = {id:id(), from:start.id, to:end.id, port:end.port};
    const error = start.port !== 'out' ? 'Pick an output port.' : connectionProblem(g.nodes,g.edges,edge);
    pending = null;
    showPending();
    if (error) return app.notify(error);
    app.change(next => next.edges.push(edge));
  }
  function choosePort(port) {
    if (pending && (pending.id !== port.id || pending.port !== port.port)) return connect(pending,port);
    pending = pending ? null : port;
    showPending();
  }
  function cancel() { pending = null; showPending(); }
  function add(type, point, original) {
    const g = graph();
    if (g.nodes.length >= 60) return app.notify('This workflow has reached 60 nodes.');
    const p = point || world(middle().x,middle().y);
    const n = original ? structuredClone(original) : node(type,id(),0,0);
    if (original) n.id = id();
    const preferred=original ? { x:center(original).x, y:center(original).y+height(n)+48 } : p;
    Object.assign(n,point?{x:Math.round(p.x-width(n)/2),y:Math.round(p.y-height(n)/2)}:placeNode(n,g,preferred));
    selected = n.id;
    app.change(next => next.nodes.push(n));
    if (!point) {
      fit();
      app.configure(n.id);
    }
  }
  function insert(edgeId,type) {
    if (graph().nodes.length >= 60) return app.notify('Use up to 60 nodes.');
    const edge = graph().edges.find(e => e.id === edgeId);
    const a = find(edge.from), b = find(edge.to);
    const n = node(type,id(),a.x+width(a)+88, Math.round((center(a).y+center(b).y)/2)-81);
    const shift = Math.max(0, n.x+width(n)+88-b.x);
    app.change(next => {
      for (const other of next.nodes) {
        if (other.id !== a.id && other.x >= b.x) other.x += shift;
      }
      next.edges.find(e => e.id === edgeId).to = n.id;
      next.edges.push({id:id(),from:n.id,to:b.id,port:'input'});
      next.nodes.push(n);
    });
    fit();
    app.configure(n.id);
  }

  function getPort(element) {
    const p = element?.closest('[data-port]');
    return p && {id:p.closest('.node').dataset.node,port:p.dataset.port};
  }
  function down(event) {
    if (compactMode || event.button > 1 || event.target.closest('.canvas-tools,.minimap,.connect-hint,.empty-canvas,.mobile-bar')) return;
    suppressClick = false;
    const p = pointer(event);
    active.set(event.pointerId,p);
    if (active.size === 2) {
      cancel();
      const [a,b] = [...active.values()];
      gesture = {kind:'pinch', dist:Math.hypot(a.x-b.x,a.y-b.y), mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
      render();
      el.setPointerCapture(event.pointerId);
      return;
    }
    const card = event.target.closest('.node'), port = getPort(event.target);
    if (port) gesture = {kind:'wire',port};
    else if (event.target.closest('[data-action],[data-edge]')) return;
    else if (card && !hand && !space && event.button===0) {
      const n = find(card.dataset.node);
      gesture = {kind:'node',n:{...n},card,x:n.x,y:n.y};
    } else gesture = {kind:'pan',x:tx,y:ty};
    gesture.p = p;
    gesture.pid = event.pointerId;
    // Capture after moving so ordinary clicks still reach the original target.
  }
  function move(event) {
    if (!gesture || !active.has(event.pointerId)) return;
    const p = pointer(event), g = gesture;
    active.set(event.pointerId,p);
    if (g.kind === 'pinch') {
      const [a,b] = [...active.values()];
      if (!b) return;
      const d = Math.hypot(a.x-b.x,a.y-b.y), mid = {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      tx += mid.x-g.mid.x; ty += mid.y-g.mid.y;
      zoom(d/Math.max(1,g.dist),mid);
      g.dist=d; g.mid=mid;
      return;
    }
    const dx = p.x-g.p.x, dy = p.y-g.p.y;
    if (!g.moved && Math.hypot(dx,dy) < 4) return;
    if (!g.moved) {
      el.setPointerCapture(event.pointerId);
      el.classList.add('moving');
      g.moved = true;
    }
    if (g.kind === 'pan') {
      tx=g.x+dx; ty=g.y+dy; fitted=false;
      redrawView();
    } else if (g.kind === 'node') {
      g.n.x=clamp(Math.round(g.x+dx/z),-49000,49000);
      g.n.y=clamp(Math.round(g.y+dy/z),-49000,49000);
      g.card.style.left=g.n.x+'px'; g.card.style.top=g.n.y+'px';
      g.card.classList.add('dragging');
      drawEdges();
    } else if (g.kind === 'wire') {
      const n = find(g.port.id);
      const a = anchor(n,g.port.port), b = world(p.x,p.y);
      const vert = g.port.port === 'out' ? isResource(n.type) : g.port.port !== 'input';
      wires.querySelector('.preview').setAttribute('d',g.port.port === 'out' ? curve(a,b,vert) : curve(b,a,vert));
      if (pending!==g.port) { pending=g.port; showPending(); }
    }
  }
  function up(event) {
    if (!active.delete(event.pointerId) || !gesture) return;
    const g = gesture;
    gesture=null;
    el.classList.remove('moving');
    suppressClick = !!g.moved || g.kind === 'pinch';
    if (!g.moved) return;
    if (g.kind === 'node') {
      const {x,y} = g.n;
      if (event.type === 'pointercancel' || (x===g.x && y===g.y) || !find(g.n.id)) return render();
      app.change(next => Object.assign(next.nodes.find(n => n.id === g.n.id), {x,y}));
    } else if (g.kind === 'wire') {
      const port = getPort(document.elementFromPoint(event.clientX,event.clientY));
      wires.querySelector('.preview').removeAttribute('d');
      if (port && event.type !== 'pointercancel') connect(g.port,port);
      else cancel();
    }
  }
  function click(event) {
    if (suppressClick && event.detail) { suppressClick=false; return; }
    const port = getPort(event.target);
    if (port) return choosePort(port);
    const edge = event.target.closest('[data-edge]');
    if (edge) return app.edgeMenu(edge,edge.dataset.edge);
    const card = event.target.closest('[data-node]');
    if (event.target.closest('[data-action],.minimap,.canvas-tools')) return;
    cancel();
    if (card) app.configure(card.dataset.node);
    else app.closePanel();
  }
  function setHand(state) {
    hand = state;
    el.classList.toggle('panning',hand || space);
    for (const btn of el.querySelectorAll('[data-mode]')) btn.setAttribute('aria-pressed',String(btn.dataset.mode === (hand?'hand':'pointer')));
  }
  function toggleView() {
    setView(phone.matches && !compactMode);
  }
  function setView(compactLayout) {
    compactMode=compactLayout;
    suppressClick=false;
    cancel();
    render();
    fit();
  }
  function onBreakpoint() {
    setView(phone.matches);
  }
  phone.addEventListener('change',onBreakpoint);
  function onResize() { if (fitted) fit(); else redrawView(); }
  const observer = new ResizeObserver(onResize);
  observer.observe(el);
  el.addEventListener('pointerdown',down);
  window.addEventListener('pointermove',move);
  window.addEventListener('pointerup',up);
  window.addEventListener('pointercancel',up);
  el.addEventListener('click',click);
  el.addEventListener('wheel',e => {
    if (compactMode) return;
    e.preventDefault();
    zoom(Math.exp(-clamp(e.deltaY,-120,120)*0.0018),pointer(e));
  },{passive:false});
  map.addEventListener('click',e => {
    if (!e.detail || !mapView) return fit();
    const r = map.getBoundingClientRect();
    tx=middle().x-(e.clientX-r.left-mapView.x)*z/mapView.scale;
    ty=middle().y-(e.clientY-r.top-mapView.y)*z/mapView.scale;
    fitted=false; redrawView();
  });
  render(); fit(); setHand(false);
  return { render, fit, zoom, select, add, insert, cancel, setHand, toggleView, resetZoom:()=>zoom(1/z),
    setSpace(v) { space=v; setHand(hand); },
    result(run) { currentRun=run; render(); },
    drop(type,event) {
      if (compactMode) return add(type);
      const p=pointer(event);
      add(type,world(p.x,p.y));
    },
    destroy() {
      phone.removeEventListener('change',onBreakpoint);
      observer.disconnect();
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',up);
      window.removeEventListener('pointercancel',up);
    }
  };
}
