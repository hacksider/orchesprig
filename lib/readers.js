import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Invalid } from '../public/graph.js';

const helper=fileURLToPath(new URL('odbc_read.py',import.meta.url));
const anaconda=join(homedir(),'anaconda3',process.platform==='win32'?'python.exe':'bin/python');

const sqliteHelper=fileURLToPath(new URL('sqlite-read.js',import.meta.url));
export const sqliteRead=(path,workspace,config,input)=>
  read(process.execPath,[sqliteHelper],{path,workspace,config,input},'SQLite');
export const odbcRead = ({engine,location},statement)=>callOdbc({engine,dsn:location,...statement});
export const detectedEngines = ()=>callOdbc({checkDrivers:true});

function callOdbc(request) {
  const python=process.env.ORCHESPRIG_PYTHON || (existsSync(anaconda)?anaconda:'python');
  return read(python,['-I','-B',helper],request,'ODBC');
}

let active=0;
function read(executable,args,request,label) {
  if (active>=4) throw new Invalid('Too many simultaneous database requests. Try again shortly.',429);
  return new Promise((resolve,reject)=>{
    // Keep paths, DSNs and bound values out of shell arguments.
    const worker=execFile(executable,args,
      {windowsHide:true,timeout:12000,maxBuffer:1024*1024,encoding:'utf8'},(error,stdout)=>{
        active--;
        if (error) {
          const reason=error.code==='ENOENT' && label==='ODBC'?'Set ORCHESPRIG_PYTHON to a Python interpreter with pyodbc.':
            error.killed?'Database request timed out.':label+' helper failed or the response was too large.';
          return reject(new Invalid(reason));
        }
        try {
          const reply=JSON.parse(stdout);
          if (reply.error) return reject(new Invalid(reply.error));
          if (!Array.isArray(reply.rows)) throw new Error();
          resolve(reply.rows);
        } catch { reject(new Invalid('Invalid '+label+' helper response.')); }
      });
    active++;
    worker.stdin.on('error',()=>{}); // execFile reports process startup errors above.
    worker.stdin.end(JSON.stringify(request));
  });
}
