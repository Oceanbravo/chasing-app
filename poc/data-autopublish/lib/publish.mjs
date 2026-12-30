import {mkdir,writeFile,rename,readFile,open,unlink,mkdtemp,rm,stat,readdir} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {classify,project} from './admission.mjs';
import {calendars,ics as makeIcs} from './calendar.mjs';
import {ARTISTS,SCHEMA,canonId,canonical,digest,manifestBasis,verifyManifest,verifyBytes,validPublic,isHeld,verifyTerminalRows} from './common.mjs';
export const ics=(events,now='2026-12-31T00:00:00Z')=>makeIcs(events,ARTISTS,now);
export const policyHash=policy=>digest(canonical(policy));
const json=x=>JSON.stringify(x,null,2)+'\n';
async function optionalJson(path){
  try{return JSON.parse(await readFile(path,'utf8'))}
  catch(e){if(e.code==='ENOENT')return null;throw e}
}
export async function readCurrent(root,expectedPolicyHash){
  const m=await optionalJson(join(root,'current.json'));if(!m){
    const prior=await readdir(join(root,'generations')).catch(e=>{if(e.code==='ENOENT')return [];throw e});
    if(prior.length)throw Error('current-missing-with-existing-generations');
    return null;
  }
  await verifyManifest(m,expectedPolicyHash);
  const dir=join(root,'generations',m.generation);
  const immutable=await readFile(join(dir,'manifest.json'),'utf8');
  if(immutable!==json(m))throw Error('generation-manifest-mismatch');
  let events;
  for(const path of Object.keys(m.digests)){
    const raw=await readFile(join(dir,path),'utf8');
    await verifyBytes(m,path,raw);
    if(path==='events.json'){
      const doc=JSON.parse(raw);
      if(doc.schemaVersion!==SCHEMA||!Array.isArray(doc.events)||doc.events.length!==m.count||doc.events.some(e=>!validPublic(e)))throw Error('invalid-events');
      events=doc.events;
    }
  }
  if(new Set(events.map(e=>canonId(e.id))).size!==events.length)throw Error('duplicate-ID');
  await verifyTerminalRows(m,events);
  return {manifest:m,events};
}
async function writeDurable(path,bytes,flag='wx'){
  const h=await open(path,flag,0o600);try{await h.writeFile(bytes);await h.sync()}finally{await h.close()}
}
function checkRoots(publicRoot,privateRoot){
  const p=resolve(publicRoot),q=resolve(privateRoot);
  if(p===q||q.startsWith(p+'/')||p.startsWith(q+'/'))throw Error('private-root-must-be-separate');
}
async function publishLocked({root,privateRoot,records,policy,expectedPrev,mode='delta',complete=false,sourceStatus='ok',now=new Date().toISOString(),failAt=null}){
  if(expectedPrev===undefined)throw Error('expectedPrev-required');
  if(policy.environment!=='fixture-only'||policy.schemaVersion!==SCHEMA)throw Error('production-not-authorized');
  if(!['delta','snapshot'].includes(mode)||(mode==='snapshot'&&!complete))throw Error('incomplete-snapshot');
  if(!Array.isArray(records))throw Error('invalid-records');
  const ph=await policyHash(policy),prev=await readCurrent(root,ph);
  if((prev?.manifest.generation??null)!==expectedPrev)throw Error('CAS-mismatch');
  if(sourceStatus!=='ok'){
    if(!prev)throw Error('source-failed-no-previous');
    return {manifest:prev.manifest,review:[],deny:[],unchanged:true,reason:'source-failed'};
  }
  if(failAt==='before-write')throw Error('simulated-503');
  const existing=new Map((prev?.events??[]).map(e=>[canonId(e.id),e]));
  const stateDir=join(privateRoot,'generation-state'),tombstones=new Set();
  if(prev){
    const saved=await optionalJson(join(stateDir,prev.manifest.generation+'.json'));
    if(!saved||!Array.isArray(saved.tombstones))throw Error('private-state-missing');
    for(const id of saved.tombstones)tombstones.add(id);
    const hs=(await Promise.all([...tombstones].map(digest))).sort();
    if(canonical(hs)!==canonical(prev.manifest.withdrawalHashes))throw Error('private-state-mismatch');
  }
  const review=[],deny=[],seen=new Set();
  for(const rec of records){
    if(typeof rec?.id==='string'){
      const id=canonId(rec.id);
      if(seen.has(id))throw Error('duplicate-input-ID');
      seen.add(id);
    }
  }
  for(const rec of records){
    const c=classify(rec,policy,existing,tombstones);
    if(c.decision==='REVIEW'){review.push({id:rec?.id??null,reason:c.reason});continue}
    if(c.decision==='DENY'){deny.push({id:rec?.id??null,reason:c.reason});continue}
    const id=canonId(rec.id);
    if(c.action==='withdraw'){existing.delete(id);tombstones.add(id);continue}
    if(c.action==='cancel')tombstones.add(id);
    existing.set(id,project(rec,policy));
  }
  // Omission, REVIEW, unknown sources, and empty/failed input never delete verified records.
  // Known HOLD is filtered even if inherited; authoritative withdraw/cancel only.
  const events=[...existing.values()].filter(e=>!isHeld(e)).sort((a,b)=>canonId(a.id).localeCompare(canonId(b.id),'en'));
  if(events.some(e=>!validPublic(e)))throw Error('invalid-public-projection');
  const withdrawalHashes=(await Promise.all([...tombstones].map(digest))).sort();
  const withdrawnHashes=(await Promise.all([...tombstones].filter(id=>!existing.has(id)).map(digest))).sort();
  if(prev&&prev.manifest.withdrawnHashes.some(h=>!withdrawnHashes.includes(h)))throw Error('withdrawal-regression');
  if(!events.length&&!prev)throw Error('empty-initial-snapshot');
  if(!events.length&&prev?.events.length&&withdrawnHashes.length===prev.manifest.withdrawnHashes.length)throw Error('empty-guard');
  if(prev&&canonical(events)===canonical(prev.events)&&canonical(withdrawalHashes)===canonical(prev.manifest.withdrawalHashes)&&canonical(withdrawnHashes)===canonical(prev.manifest.withdrawnHashes)){
    return {manifest:prev.manifest,review,deny,unchanged:true};
  }
  if(!Number.isFinite(Date.parse(now)))throw Error('invalid-clock');
  const contents={'events.json':json({schemaVersion:SCHEMA,events}),...calendars(events,now)};
  const digests=Object.fromEntries(await Promise.all(Object.entries(contents).map(async([path,str])=>[path,{sha256:await digest(str),size:new TextEncoder().encode(str).length}])));
  const m={schemaVersion:SCHEMA,policyVersion:policy.policyVersion,policyHash:ph,timestamp:now,revision:(prev?.manifest.revision??0)+1,count:events.length,previous:prev?.manifest.generation??null,withdrawalHashes,withdrawnHashes,digests};
  m.generation='gen-'+await digest(canonical(manifestBasis(m)));
  m.files={events:'generations/'+m.generation+'/events.json',calendar:'generations/'+m.generation+'/calendar/all.ics'};
  await verifyManifest(m,ph);
  await verifyTerminalRows(m,events);
  const stage=await mkdtemp(join(privateRoot,'staging-'));
  const genDir=join(root,'generations',m.generation);
  try{
    for(const [path,bytes] of Object.entries(contents)){
      const dest=join(stage,path);await mkdir(dirname(dest),{recursive:true});await writeDurable(dest,bytes);
      await verifyBytes(m,path,await readFile(dest,'utf8'));
    }
    await writeDurable(join(stage,'manifest.json'),json(m));
    await mkdir(join(root,'generations'),{recursive:true});await mkdir(stateDir,{recursive:true});
    const stored=join(stateDir,m.generation+'.json'),state=json({tombstones:[...tombstones].sort()});
    try{await writeDurable(stored,state)}catch(e){if(e.code!=='EEXIST'||await readFile(stored,'utf8')!==state)throw e}
    // All bytes are durable, immutable, and private state prepared before pointer switch.
    // Previously committed and orphan generations are NOT served by the fixture route.
    let present=false;try{await stat(genDir);present=true}catch(e){if(e.code!=='ENOENT')throw e}
    if(present){
      if(await readFile(join(genDir,'manifest.json'),'utf8')!==json(m))throw Error('immutable-generation-conflict');
      for(const path of Object.keys(contents))await verifyBytes(m,path,await readFile(join(genDir,path),'utf8'));
    }else await rename(stage,genDir);
    if(failAt==='before-switch')throw Error('simulated-interrupt');
    const tmp=join(root,'.current-'+m.generation+'.tmp');
    await writeDurable(tmp,json(m));await rename(tmp,join(root,'current.json'));
    return {manifest:m,review,deny,unchanged:false};
  }finally{await rm(stage,{recursive:true,force:true})}
}
export async function publish(opts){
  const root=resolve(opts.root),privateRoot=resolve(opts.privateRoot??root+'-private');
  checkRoots(root,privateRoot);
  await mkdir(root,{recursive:true});await mkdir(privateRoot,{recursive:true});
  const lock=join(privateRoot,'publish.lock');let fh;
  // No elapsed-time lock stealing: a crashed writer leaves a visible blocked lock for an authorised recovery.
  try{fh=await open(lock,'wx',0o600)}catch(e){if(e.code==='EEXIST')throw Error('publish-locked');throw e}
  try{
    await fh.writeFile(String(process.pid));await fh.sync();
    return await publishLocked({...opts,root,privateRoot});
  }finally{await fh.close();await unlink(lock)}
}
