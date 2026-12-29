import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { collections, Invalid, sample, validateDraft, validName } from '../public/graph.js';

const articles = [
  [0, 'Reset your password', 'On the sign-in page, choose “Forgot password?”. Enter your work email and follow the reset link. The link expires after 30 minutes.'],
  [0, 'Update your billing details', 'Open Settings → Billing → Payment method. Workspace owners can change the card on file and download invoices.'],
  [0, 'Invite a teammate', 'Go to Settings → Members and select Invite. Enter a work email and choose a role. Invitations expire in seven days.'],
  [0, 'Refund policy', 'Request a refund within 14 days of your first payment. Include the invoice number when contacting support.'],
  [0, 'Enable two-factor authentication', 'Under Profile → Security, select Two-factor authentication and follow the instructions in your authenticator app.'],
  [0, 'Contact support', 'Open Help → Contact support in your workspace. The support desk is staffed Monday to Friday, 09:00–17:00 UTC.'],
  [1, 'Vacation and time off', 'Submit vacation requests through the people portal at least five working days ahead of time. Your manager reviews the request.'],
  [1, 'Equipment requests', 'To request a laptop or monitor, open an equipment ticket with IT and include your team name and delivery location.'],
  [1, 'Expense reports', 'Upload receipts in the expense portal within 30 days. Select the project code before submitting for manager approval.']
];

export function openStore(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, graph TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, workflow TEXT REFERENCES workflows(id) ON DELETE CASCADE,
      revision INTEGER, name TEXT, started INTEGER, duration REAL, status TEXT, detail TEXT
    );
    CREATE INDEX IF NOT EXISTS by_workflow ON runs(workflow, started DESC);
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY, collection TEXT, title TEXT, body TEXT
    );
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, status TEXT, tracking TEXT);
    CREATE TABLE IF NOT EXISTS database_sources (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      engine TEXT NOT NULL, location TEXT NOT NULL, catalog TEXT NOT NULL
    );
    CREATE TEMP TABLE customers (id TEXT, name TEXT, email TEXT, plan TEXT, region TEXT);
    INSERT INTO customers VALUES
      ('C-101','Avery Chen','avery@example.test','Business','West'),
      ('C-102','Maya Shah','maya@example.test','Enterprise','East'),
      ('C-103','Jordan Lee','jordan@example.test','Standard','West');
  `);
  function create(name, graph) {
    validateDraft(graph);
    const id = randomUUID();
    db.prepare('INSERT INTO workflows(id,name,graph,updated) VALUES(?,?,?,?)')
      .run(id, validName(name), JSON.stringify(graph), Date.now());
    return get(id);
  }
  function get(id) {
    const row = db.prepare('SELECT * FROM workflows WHERE id=?').get(id);
    if (!row) throw new Invalid('Workflow not found. Reload the workspace.', 404);
    return { ...row, graph: JSON.parse(row.graph) };
  }
  function checkRevision(id, revision) {
    const current = get(id);
    if (current.revision !== revision) throw new Invalid('Workflow changed in another tab. Reload before editing again.', 409);
    return current;
  }

  if (!db.prepare('PRAGMA user_version').get().user_version) {
    db.exec('BEGIN IMMEDIATE');
    const insert = db.prepare('INSERT INTO documents(collection,title,body) VALUES (?,?,?)');
    for (const [c, title, body] of articles) insert.run(collections[c], title, body);
    db.exec(`INSERT INTO orders VALUES ('ORD-1042','In transit','TRK-8216'),
      ('ORD-1043','Delivered','TRK-0032'), ('ORD-1044','Processing',NULL)`);
    create('Customer Support Agent', sample());
    db.exec('PRAGMA user_version=1; COMMIT');
  }

  return {
    close: () => db.close(), create, get, checkRevision,
    list: () => db.prepare(`SELECT id,name,revision,updated,json_array_length(graph,'$.nodes') AS nodes,
      (SELECT count(*) FROM runs WHERE workflow=w.id) AS runs FROM workflows w ORDER BY updated DESC`).all(),
    save(id, { name, graph, revision }) {
      validateDraft(graph);
      const result = db.prepare('UPDATE workflows SET name=?,graph=?,updated=?,revision=revision+1 WHERE id=? AND revision=?')
        .run(validName(name), JSON.stringify(graph), Date.now(), id, Number.isSafeInteger(revision) ? revision : -1);
      if (!result.changes) checkRevision(id, revision);
      return get(id);
    },
    remove(id, revision) {
      checkRevision(id, revision);
      if (this.list().length <= 1) throw new Invalid('Keep at least one workflow in your workspace.');
      db.prepare('DELETE FROM workflows WHERE id=? AND revision=?').run(id, revision);
    },
    documents: () => db.prepare('SELECT * FROM documents ORDER BY id').all(),
    addDocument({ title, body, collection }) {
      if (!collections.includes(collection) || typeof body !== 'string' || !body.trim() || body.length > 4000)
        throw new Invalid('Choose a collection and enter 1–4,000 characters.');
      if (this.documents().length >= 200) throw new Invalid('This prototype supports up to 200 documents.');
      db.prepare('INSERT INTO documents(collection,title,body) VALUES(?,?,?)').run(collection, validName(title), body.trim());
    },
    deleteDocument(id) {
      if (!db.prepare('DELETE FROM documents WHERE id=?').run(id).changes) throw new Invalid('Document not found.', 404);
    },
    order: id => db.prepare('SELECT * FROM orders WHERE id=?').get(id),
    sampleRows: (sql,value) => db.prepare(sql).all(value),
    sources() {
      return db.prepare('SELECT id,name,engine,catalog FROM database_sources ORDER BY name').all()
        .map(row=>({...row,catalog:JSON.parse(row.catalog)}));
    },
    source(id) {
      const row=db.prepare('SELECT * FROM database_sources WHERE id=?').get(id);
      if (!row) throw new Invalid('Database disconnected. Choose another source in the Database node.',404);
      return {...row,catalog:JSON.parse(row.catalog)};
    },
    addSource({name,engine,location},catalog) {
      if (this.sources().length>=20) throw new Invalid('Use up to 20 connected databases.');
      const id=randomUUID();
      const result=db.prepare('INSERT OR IGNORE INTO database_sources VALUES (?,?,?,?,?)')
        .run(id,name,engine,location,JSON.stringify(catalog));
      if (!result.changes) throw new Invalid('A database with this name already exists.');
      return id;
    },
    updateCatalog(id,catalog) {
      if (!db.prepare('UPDATE database_sources SET catalog=? WHERE id=?').run(JSON.stringify(catalog),id).changes)
        throw new Invalid('Database disconnected.',404);
    },
    disconnect(id) {
      if (!db.prepare('DELETE FROM database_sources WHERE id=?').run(id).changes)
        throw new Invalid('Database connection not found.',404);
    },
    record(run) {
      const { id, workflow, revision, name, started, duration, status, ...detail } = run;
      db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?,?,?)')
        .run(id, workflow, revision, name, started, duration, status, JSON.stringify(detail));
      db.prepare(`DELETE FROM runs WHERE workflow=? AND id NOT IN
        (SELECT id FROM runs WHERE workflow=? ORDER BY started DESC,rowid DESC LIMIT 100)`).run(workflow,workflow);
    },
    history(workflow) {
      const columns = 'SELECT id,workflow,revision,name,started,duration,status FROM runs';
      return workflow ? db.prepare(columns + ' WHERE workflow=? ORDER BY started DESC,rowid DESC').all(workflow)
        : db.prepare(columns + ' ORDER BY started DESC,rowid DESC').all();
    },
    run(id) {
      const row = db.prepare('SELECT * FROM runs WHERE id=?').get(id);
      if (!row) throw new Invalid('Run not found.', 404);
      const { detail, ...summary } = row;
      return { ...summary, ...JSON.parse(detail) };
    }
  };
}
