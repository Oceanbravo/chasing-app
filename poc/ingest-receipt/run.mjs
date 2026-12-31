// Resolve immutable local Git objects only. Never execute workflow or staging CLIs.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=mkdtempSync(join(tmpdir(),'receipt-demo-'));
const git=(...args)=>execFileSync('git',args,{cwd:new URL('.',import.meta.url),env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1'}});
const ingest='30cb932df3e9db49abe5dd2ba55e1499df072bea',writer='b1ee5067cb023bad791df2d738a2d17265fbba85';
try{
  for(const [sha,files] of [
    [ingest,['scripts/publish-events.mjs','scripts/pipeline-integrity.mjs','assets/founder-approved.mjs','data-layer/adapter.mjs','data-layer/multi-artist.mjs','data-layer/registry.mjs','data-layer/registry.json']],
    [writer,['policy.json',...['publish','calendar','common','admission','hold'].map(x=>'lib/'+x+'.mjs')].map(x=>'poc/data-autopublish/'+x)]
  ]){
    for(const file of files){
      const dest=join(dir,file);
      mkdirSync(dirname(dest),{recursive:true});
      writeFileSync(dest,git('show',sha+':'+file));
    }
  }
  for(const name of ['bridge.mjs','test.mjs','history.mjs'])copyFileSync(new URL(name,import.meta.url),join(dir,name));
  console.log(process.version,{ingest,writer});
  await import(pathToFileURL(join(dir,'test.mjs')));
  await (await import('./restart.mjs')).exercise(dir);
}finally{rmSync(dir,{recursive:true,force:true})}
