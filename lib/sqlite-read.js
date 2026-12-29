import { DatabaseSync } from 'node:sqlite';
import { realpathSync, statSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { Invalid } from '../public/graph.js';
import { buildLookup } from './lookup.js';

export function sqliteFile(path,workspace) {
  if (typeof path!=='string' || !isAbsolute(path) || !/\.(db|sqlite|sqlite3)$/i.test(path) ||
      /^[\\/]{2}/.test(path) || path.includes('\0'))
    throw new Invalid('Use an absolute local path to an existing .db, .sqlite or .sqlite3 file.');
  try {
    const location=realpathSync.native(path);
    const file=statSync(location);
    if (!file.isFile() || /^[\\/]{2}/.test(location)) throw new Error();
    if (workspace!==':memory:') {
      const internal=statSync(workspace);
      if (file.dev===internal.dev && file.ino===internal.ino)
        throw new Invalid('The private workspace database cannot be used as a source.');
    }
    return location;
  } catch (error) {
    if (error instanceof Invalid) throw error;
    throw new Invalid('SQLite file unavailable. Check the path and local read permissions.');
  }
}

function sqliteRead(path,workspace,config,input) {
  let db;
  try {
    db=new DatabaseSync(sqliteFile(path,workspace),{readOnly:true,allowExtension:false,timeout:1500});
    db.enableDefensive(true);
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    const relations=db.prepare(`SELECT name FROM pragma_table_list()
      WHERE schema='main' AND type='table' AND substr(name,1,7)<>'sqlite_'
      ORDER BY name LIMIT 201`).all();
    if (relations.length>200) throw new Invalid('Use a database with at most 200 visible tables.');
    const columnList=db.prepare(`SELECT name FROM pragma_table_xinfo(?, 'main')
      WHERE hidden=0 AND upper(type)!='BLOB' ORDER BY cid`);
    const catalog=[];
    let totalColumns=0;
    for (const {name} of relations) {
      const columns=columnList.all(name).map(c=>c.name);
      totalColumns+=columns.length;
      if (totalColumns>4000) throw new Invalid('Limit the connection to 4,000 visible columns.');
      if (columns.length) catalog.push({schema:'main',name,columns});
    }
    if (!config) return catalog;
    const {sql,params}=buildLookup('sqlite',catalog,config,input);
    const statement=db.prepare(sql);
    statement.setReadBigInts(true);
    const rows=[];
    let length=2;
    for (const row of statement.iterate(...params)) {
      for (const [key,value] of Object.entries(row)) {
        if (value instanceof Uint8Array) throw new Invalid('Binary values are unsupported. Select text or numeric fields.');
        if (typeof value==='bigint') row[key]=Number.isSafeInteger(Number(value))?Number(value):String(value);
      }
      length+=JSON.stringify(row).length+(rows.length?1:0);
      if (length>32000) throw new Invalid('Query result too large. Choose fewer rows or columns.');
      rows.push(row);
    }
    return rows;
  } catch (error) {
    if (error instanceof Invalid) throw error;
    throw new Invalid('SQLite could not read this database. Check the file format, schema and locks.');
  } finally { db?.close(); }
}

// All external SQLite reads run in a short-lived process. A slow table
// scan cannot block the UI server or the private workspace connection.
if (import.meta.main) {
  try {
    const {path,workspace,config,input}=JSON.parse(readFileSync(0,'utf8'));
    process.stdout.write(JSON.stringify({rows:sqliteRead(path,workspace,config,input)}));
  } catch (error) {
    process.stdout.write(JSON.stringify({error:error instanceof Invalid?error.message:'SQLite read failed.'}));
  }
}
