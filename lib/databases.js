import { databaseEngines, Invalid, validName } from '../public/graph.js';
import { buildLookup } from './lookup.js';
import { sqliteFile } from './sqlite-read.js';
import { odbcRead, sqliteRead } from './readers.js';

const sample = {id:'sample',name:'Sample tables',engine:'sqlite',catalog:[
  {schema:'main',name:'orders',columns:['id','status','tracking']},
  {schema:'temp',name:'customers',columns:['id','name','email','plan','region']}
]};

const metadataSQL = engine => {
  const filter=engine==='mysql'?'table_schema=DATABASE()':
    engine==='postgres'?"table_schema NOT IN ('pg_catalog','information_schema') AND table_schema NOT LIKE 'pg_toast%' AND table_schema NOT LIKE 'pg_temp%'":
    "table_schema NOT IN ('sys','INFORMATION_SCHEMA')";
  return `SELECT table_schema, table_name, column_name FROM information_schema.columns
    WHERE ${filter} ORDER BY table_schema, table_name, ordinal_position`;
};

function catalogFromRows(rows) {
  const tables=[];
  for (const [schema,name,column] of rows) {
    if (tables.at(-1)?.name!==name || tables.at(-1)?.schema!==schema)
      tables.push({schema,name,columns:[]});
    tables.at(-1).columns.push(column);
  }
  return tables;
}

export function databaseService(store, workspace, readOdbc=odbcRead) {
  async function inspect(source) {
    const {engine,location}=source;
    const catalog=engine==='sqlite'?await sqliteRead(location,workspace)
      :catalogFromRows(await readOdbc(source,{sql:metadataSQL(engine),params:[],maxRows:4000}));
    if (!catalog.length) throw new Invalid('No readable tables found. Check the database and read permissions.');
    if (catalog.length>200 || catalog.reduce((total,t)=>total+t.columns.length,0)>4000)
      throw new Invalid('Limit the connection to 200 tables and 4,000 columns.');
    return catalog;
  }
  return {
    list:()=>[sample,...store.sources()],
    async connect(request) {
      if (Object.keys(request).some(key=>!['name','engine','location'].includes(key)))
        throw new Invalid('Provide only a name, engine and file path or DSN. Do not send credentials.');
      let {name,engine,location}=request;
      name=validName(name);
      if (name.toLowerCase()===sample.name.toLowerCase()) throw new Invalid('Choose a different database name.');
      if (typeof engine!=='string' || !Object.hasOwn(databaseEngines,engine))
        throw new Invalid('Choose a supported database engine.');
      if (typeof location!=='string' || !location.trim() || location.length>1024)
        throw new Invalid('Enter a local file path or registered data source name.');
      location=location.trim();
      if (engine==='sqlite') location=sqliteFile(location,workspace);
      else if (!/^[\p{L}\p{N}_. ()-]{1,64}$/u.test(location))
        throw new Invalid('Enter only a registered ODBC data source name. Connection strings and credentials are not accepted.');
      const source={name,engine,location};
      return store.addSource(source,await inspect(source));
    },
    async refresh(id) {
      const source=store.source(id);
      store.updateCatalog(id,await inspect(source));
    },
    disconnect:id=>store.disconnect(id),
    async lookup(config,input) {
      const source=config.source===sample.id ? sample : store.source(config.source);
      // Never expand what the node can query without an explicit schema refresh.
      const query=buildLookup(source.engine,source.catalog,config,input);
      let rows;
      if (source===sample) rows=store.sampleRows(query.sql,query.params[0]);
      else if (source.engine==='sqlite') rows=await sqliteRead(source.location,workspace,config,input);
      else {
        const actual=await inspect(source);
        const statement=buildLookup(source.engine,actual,config,input);
        const values=await readOdbc(source,{...statement,maxRows:config.rowLimit});
        rows=values.map(row=>Object.fromEntries(config.columns.map((name,i)=>[name,row[i]])));
      }
      const output=JSON.stringify(rows);
      if (output.length>32000) throw new Invalid('Query result too large. Choose fewer rows or columns.');
      return {output,database:{name:source.name,table:config.schema+'.'+config.table,
        columns:config.columns, count:rows.length, limit:config.rowLimit}};
    }
  };
}
