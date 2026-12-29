import { Invalid, validateLookup } from '../public/graph.js';

// Every identifier must belong to the current catalog. The lookup value is
// always a bound parameter, including in partial matches.
export function buildLookup(engine, catalog, config, input) {
  validateLookup(config);
  const {schema,table,match,operator,columns,rowLimit}=config;
  const relation=catalog.find(t=>t.schema===schema && t.name===table);
  if (!relation || ![match,...columns].every(column=>relation.columns.includes(column)))
    throw new Invalid('A table or column is unavailable. Refresh the database schema in Integrations and check the node.');
  const value=input.trim();
  if (!value) throw new Invalid('Enter a non-empty database search value.');
  const mssql=engine==='sqlserver';
  const quote=s=>mssql ? '['+s.replaceAll(']',']]')+']' : engine==='mysql'
    ? '\x60'+s.replaceAll('\x60','\x60\x60')+'\x60' : '"'+s.replaceAll('"','""')+'"';
  const fields=columns.map(quote).join(', ');
  const target=quote(schema)+'.'+quote(table);
  const col=quote(match);
  let condition=col+' = ?', parameter=value;
  if (operator!=='Equals') {
    // Literal contains/prefix matching, even for user-entered % and _.
    const asText=mssql?'nvarchar(max)':engine==='mysql'?'CHAR':'TEXT';
    condition=`CAST(${col} AS ${asText}) LIKE ? ESCAPE '!'`;
    const literal=value.replace(mssql?/[!%_\[]/g:/[!%_]/g,'!$&');
    parameter=(operator==='Contains'?'%':'')+literal+'%';
  }
  const sql=`SELECT ${mssql?'TOP ('+rowLimit+') ':''}${fields} FROM ${target} WHERE ${condition}${mssql?'':' LIMIT '+rowLimit}`;
  return {sql,params:[parameter]};
}
