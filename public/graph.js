// Shared by the browser editor and Node executor. Ports carry text or a typed resource.
export const collections = ['Support articles', 'Company handbook'];
export const databaseEngines = {
  sqlite: 'SQLite', postgres: 'PostgreSQL', mysql: 'MySQL / MariaDB', sqlserver: 'SQL Server'
};
export const matchModes = ['Equals','Contains','Starts with'];
export const types = {
  input: { label: 'Chat Input', icon: 'message', color: 'green', group: 'Inputs',
    defaults: { message: 'How do I reset my password?' }, width: 232, height: 162 },
  agent: { label: 'AI Agent', icon: 'bot', color: 'purple', group: 'AI & Knowledge',
    defaults: { template: '{{input}}' }, width: 268, height: 208 },
  model: { label: 'Language Model', icon: 'brain', color: 'blue', group: 'AI & Knowledge',
    defaults: { provider: 'template', model: '' }, width: 248, height: 124 },
  knowledge: { label: 'Knowledge Base', icon: 'book', color: 'orange', group: 'AI & Knowledge',
    defaults: { collection: collections[0], limit: 1 }, width: 248, height: 124 },
  transform: { label: 'Text Transform', icon: 'type', color: 'pink', group: 'Tools',
    defaults: { operation: 'Template', template: '{{input}}' } },
  search: { label: 'Web Search', icon: 'globe', color: 'teal', group: 'Tools',
    defaults: { enabledFor: '', limit: 3 } },
  api: { label: 'API Request', icon: 'code', color: 'blue', group: 'Tools',
    defaults: { route: 'Text statistics' } },
  database: { label: 'Database', icon: 'database', color: 'orange', group: 'Tools',
    defaults: { field: 'Order details' } },
  output: { label: 'Chat Output', icon: 'reply', color: 'rose', group: 'Outputs',
    defaults: { format: 'Text' }, width: 232, height: 162 },
};
export const options = {
  operation: ['Template', 'Uppercase', 'Lowercase', 'Trim', 'Word count'],
  route: ['Text statistics', 'Server time'],
  field: ['Order details', 'Order status', 'Tracking code'],
  format: ['Text', 'Pretty JSON'],
  provider: ['template', 'openai'],
  collection: collections
};
export const isResource = type => type === 'model' || type === 'knowledge';
export const outPort = type => isResource(type) ? type : 'input';
export const inPorts = type => type === 'agent' ? ['input', 'model', 'knowledge']
  : type === 'input' || isResource(type) ? [] : ['input'];
export function node(type, id, x, y, settings = {}) {
  const defaults = type==='database' && Object.hasOwn(settings,'source') ? {} : types[type].defaults;
  return { id, type, name: types[type].label, x, y, config: { ...defaults, ...settings } };
}
export function sample(kind = 'support') {
  const lookup = kind === 'orders' || kind === 'search';
  const nodes = kind === 'empty' ? [] : lookup ? [
    node('input', 'request', 0, 0, { message: kind==='orders'?'ORD-1042':'What is retrieval augmented generation?' }),
    node(kind==='orders'?'database':'search', 'lookup', 326, 0),
    node('output', 'response', 652, 0, { format: 'Pretty JSON' })
  ] : [
    node('input', 'request', 0, 23),
    node('agent', 'assistant', 326, 0, {template:'Here’s what I found:\n{{context}}'}),
    node('output', 'response', 688, 23),
    node('model', 'engine', 164, 328),
    node('knowledge', 'docs', 508, 328)
  ];
  const edge = (from, to, port = 'input') => ({ id: from.id + '-' + to.id, from: from.id, to: to.id, port });
  const edges = nodes.length ? [edge(nodes[0], nodes[1]), edge(nodes[1], nodes[2])] : [];
  if (nodes.length > 3) edges.push(edge(nodes[3], nodes[1], 'model'), edge(nodes[4], nodes[1], 'knowledge'));
  return { nodes, edges };
}

export class Invalid extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function connectionProblem(nodes, edges, edge) {
  const from = nodes.find(n => n.id === edge.from);
  const to = nodes.find(n => n.id === edge.to);
  if (!from || !to) return 'A connection refers to a missing node.';
  if (from.type === 'output' || outPort(from.type) !== edge.port || !inPorts(to.type).includes(edge.port))
    return 'Incompatible ports. Connect text to text, or a resource to its matching agent port.';
  if (edges.some(e => e.to === to.id && e.port === edge.port))
    return 'This port is in use. Remove its connection first.';
  const seen = new Set();
  function reachesSource(id) {
    if (seen.has(id)) return false;
    seen.add(id);
    return id === from.id || edges.some(e => e.from === id && reachesSource(e.to));
  }
  if (reachesSource(to.id)) return 'Loops are not supported. Connect to a downstream node.';
  return '';
}

const record = value => value && typeof value === 'object' && !Array.isArray(value);
export function validName(name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 64)
    throw new Invalid('Use a name between 1 and 64 characters.');
  return name.trim();
}
// Legacy order lookups keep their original text or single-record output.
// Custom queries always return rows and cannot specify free-form SQL.
export function validateLookup(c) {
  const keys=['source','schema','table','match','operator','columns','rowLimit'];
  const identifier=v=>typeof v==='string' && v.length>0 && v.length<=255 && !v.includes('\0');
  if (!record(c) || Object.keys(c).some(key=>!keys.includes(key)) ||
      typeof c.source!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(c.source) ||
      !identifier(c.schema) || !identifier(c.table) || !identifier(c.match) || !matchModes.includes(c.operator))
    throw new Invalid('Choose a database, table, search column and match type.');
  if (!Array.isArray(c.columns) || !c.columns.length || c.columns.length>20 ||
      !c.columns.every(identifier) || new Set(c.columns).size!==c.columns.length)
    throw new Invalid('Select between 1 and 20 distinct return columns.');
  if (!Number.isInteger(c.rowLimit) || c.rowLimit<1 || c.rowLimit>100)
    throw new Invalid('Choose a row limit from 1 to 100.');
}
export function validateDraft(graph) {
  if (!record(graph) || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges))
    throw new Invalid('A workflow needs node and connection lists.');
  if (graph.nodes.length > 60 || graph.edges.length > 180) throw new Invalid('Use up to 60 nodes per workflow.');
  const ids = new Set();
  function checkId(id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id) || ids.has(id))
      throw new Invalid('Missing, duplicate or invalid ID.');
    ids.add(id);
  }
  for (const n of graph.nodes) {
    if (!record(n) || typeof n.type !== 'string' || !Object.hasOwn(types, n.type) || !record(n.config))
      throw new Invalid('Unrecognized node or configuration.');
    checkId(n.id);
    validName(n.name);
    if (![n.x,n.y].every(v => Number.isFinite(v) && Math.abs(v) <= 50000))
      throw new Invalid('Node position is outside the supported area.');
    if (n.type==='database' && Object.hasOwn(n.config,'source')) {
      validateLookup(n.config);
      continue;
    }
    const defaults = types[n.type].defaults;
    if (Object.keys(n.config).some(k => !Object.hasOwn(defaults, k))) throw new Invalid('Unknown setting.');
    for (const [key, initial] of Object.entries(defaults)) {
      const v = n.config[key];
      if (typeof v !== typeof initial || (typeof v === 'string' && v.length > 4000)
        || (options[key] && !options[key].includes(v))
        || (key === 'limit' && (!Number.isInteger(v) || v < 1 || v > 5)))
        throw new Invalid('Invalid ' + key + ' for ' + n.name + '.');
    }
  }
  const accepted = [];
  for (const edge of graph.edges) {
    if (!record(edge)) throw new Invalid('Invalid connection.');
    checkId(edge.id);
    const error = connectionProblem(graph.nodes, accepted, edge);
    if (error) throw new Invalid(error);
    accepted.push(edge);
  }
}

// Incomplete graphs are valid drafts. Running requires complete paths to outputs.
export function executionOrder(graph) {
  validateDraft(graph);
  const { nodes, edges } = graph;
  if (!nodes.some(n => n.type === 'input')) throw new Invalid('Add a Chat Input node before running.');
  if (!nodes.some(n => n.type === 'output')) throw new Invalid('Add a Chat Output node before running.');
  for (const n of nodes) {
    for (const p of inPorts(n.type)) {
      if (p !== 'knowledge' && !edges.some(e => e.to === n.id && e.port === p))
        throw new Invalid(n.name + ' needs a connection to its ' + p + ' port.');
    }
    if (n.type !== 'output' && !edges.some(e => e.from === n.id))
      throw new Invalid(n.name + ' needs an outgoing connection.');
  }
  const ordered = [], visited = new Set();
  function visit(n) {
    if (visited.has(n.id)) return;
    visited.add(n.id);
    for (const e of edges.filter(e => e.to === n.id)) visit(nodes.find(other => other.id === e.from));
    ordered.push(n);
  }
  nodes.filter(n => n.type === 'output').forEach(visit);
  return ordered;
}
