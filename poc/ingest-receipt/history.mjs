// Local fixture only. A missing acknowledgement is a fence, never a bootstrap.
import {lstat,open,readFile,readdir,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {verifyManifest,SCHEMA,digest,GEN} from './poc/data-autopublish/lib/common.mjs';

async function list(dir){
  try{return await readdir(dir)}
  catch(e){if(e.code==='ENOENT')return [];throw e}
}
const log=root=>join(root+'-private','history');
const line=m=>JSON.stringify([m.revision,m.generation,m.previous,m.digests['events.json'].sha256])+'\n';

export async function checkHistory(root,head,policy,record){
  const n=head?.manifest.revision??0;
  const names=await list(log(root));
  const generations=await list(join(root,'generations'));
  const states=await list(join(root+'-private','generation-state'));
  if(!Number.isSafeInteger(n)||n!==names.length||n!==generations.length||n!==states.length)
    throw Error('history-incomplete');
  if(!n){
    if((await list(root)).length||(await list(root+'-private')).length)throw Error('not-pristine');
    return;
  }
  const seen=new Set();
  let id=head.manifest.generation;
  for(let i=n;i>0;i--){
    if(!GEN.test(id)||!states.includes(id+'.json'))throw Error('history-chain');
    const m=JSON.parse(await readFile(join(root,'generations',id,'manifest.json'),'utf8'));
    await verifyManifest(m,policy);
    const file=join(log(root),String(i));
    if(m.generation!==id||m.revision!==i||!(await lstat(file)).isFile()||
       await readFile(file,'utf8')!==line(m))throw Error('history-invalid');
    const hash=m.digests['events.json'].sha256;
    if(seen.has(hash))throw Error('history-repeat');
    seen.add(hash);
    id=m.previous;
  }
  if(id!==null)throw Error('history-origin');
  // Fixture has exactly one record. Compare canonical public projections
  // using the same serialization as the pinned writer.
  const bytes=JSON.stringify({schemaVersion:SCHEMA,events:[record]},null,2)+'\n';
  const candidate=await digest(bytes);
  if(seen.has(candidate)&&candidate!==head.manifest.digests['events.json'].sha256)
    throw Error('historical-replay');
}

export async function acknowledge(root,m){
  const dir=log(root);
  await mkdir(dir,{recursive:true,mode:0o700});
  const handle=await open(join(dir,String(m.revision)),'wx',0o600);
  try{await handle.writeFile(line(m));await handle.sync()}finally{await handle.close()}
  const folder=await open(dir,'r');
  try{await folder.sync()}finally{await folder.close()}
}
