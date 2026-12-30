import {createHash} from 'node:crypto';import {mkdir,writeFile,rename,readFile,open,unlink,stat} from 'node:fs/promises';import {join} from 'node:path';
import {classify,project} from './admission.mjs';
export const sha=s=>createHash('sha256').update(s).digest('hex');
const fold=l=>l.length<=75?l:l.slice(0,75)+'\r\n '+fold(l.slice(75));
const esc=v=>String(v).replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
export function ics(events){return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CHASING PoC//EN',...events.filter(e=>e.status!=='cancelled').flatMap(e=>['BEGIN:VEVENT','UID:'+String(e.id).replace(/[^a-z0-9-]/gi,'')+'@chasing','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z','DTSTART;TZID='+String(e.timezone).replace(/[^A-Za-z0-9_+\/-]/g,'')+':'+e.date.replace(/[-:]/g,'').slice(0,15),'SUMMARY:'+esc(e.title),'LOCATION:'+esc(e.venue||''),'END:VEVENT']),'END:VCALENDAR',''].map(fold).join('\r\n');}
async function publishLocked({root,records,policy,expectedPrev,existingRecords=[],allowEmpty=false,now=new Date().toISOString(),failAt=null}){
  if(expectedPrev===undefined) throw new Error('expectedPrev-required');
  if(!records.length&&!allowEmpty) throw new Error('empty-guard');
  const existing=new Map(existingRecords.map(r=>[r.id,r])); const auto=[],review=[],deny=[];
  for(const r of records){const c=classify(r,policy,existing);(c.decision==='AUTO'?auto:c.decision==='REVIEW'?review:deny).push({...r,_reason:c.reason});}
  if(!auto.length&&!allowEmpty) throw new Error('empty-auto-guard');
  const events=auto.map(r=>project(r,policy)).sort((a,b)=>a.id.localeCompare(b.id));
  const ids=new Set(); for(const e of events){if(ids.has(e.id))throw new Error('duplicate-id');ids.add(e.id);}
  const eventsJson=JSON.stringify({schemaVersion:policy.schemaVersion,events},null,2)+'\n';
  const cal=ics(events); const dataSha=sha(eventsJson+cal);
  const gen='gen-'+dataSha.slice(0,16);
  let prev=null; try{prev=JSON.parse(await readFile(join(root,'current.json'),'utf8'));}catch{}
  if((prev?.generation??null)!==expectedPrev) throw new Error('CAS-mismatch');
  if(failAt==='before-write') throw new Error('simulated-503');
  for(const h of policy.holdIds){ if(eventsJson.toLowerCase().includes(h)||cal.toLowerCase().includes(h)) throw new Error('hold-leak'); }
  const dir=join(root,'generations',gen); await mkdir(dir,{recursive:true});
  await writeFile(join(dir,'events.json'),eventsJson); await writeFile(join(dir,'calendar.ics'),cal);
  let prevGen=prev?.generation??null;
  if(prevGen===gen){ try{const old=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8')); prevGen=old.previous??null;}catch{prevGen=null;} }
  const manifest={generation:gen,timestamp:now,schemaVersion:policy.schemaVersion,policyVersion:policy.policyVersion,policyHash:sha(JSON.stringify(policy)),dataSha,count:events.length,previous:prevGen,files:{events:'generations/'+gen+'/events.json',calendar:'generations/'+gen+'/calendar.ics'}};
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  if(failAt==='before-switch') throw new Error('simulated-interrupt');
  const tmp=join(root,'current.json.tmp-'+gen); await writeFile(tmp,JSON.stringify(manifest,null,2)+'\n'); await rename(tmp,join(root,'current.json'));
  return {manifest,review:review.map(r=>({id:r.id,reason:r._reason})),deny:deny.map(r=>({id:r.id,reason:r._reason}))};
}
export async function readCurrent(root,fetchImpl=null){
  try{ return await readCurrentSafe(root); }catch(e){ if(fetchImpl) return fetchImpl(e); throw e; }
}

export async function publish(opts){
  await mkdir(opts.root,{recursive:true});
  const lockPath=join(opts.root,'.publish.lock'); let fh;
  try{ fh=await open(lockPath,'wx'); }catch(e){ if(e.code!=='EEXIST') throw e;
    const st=await stat(lockPath).catch(()=>null);
    if(st&&Date.now()-st.mtimeMs>120000){ await unlink(lockPath).catch(()=>{}); fh=await open(lockPath,'wx'); }
    else throw new Error('publish-locked'); }
  try{ await fh.writeFile(String(process.pid)); return await publishLocked(opts); }
  finally{ await fh.close(); await unlink(lockPath).catch(()=>{}); }
}
const SAFE_GEN=/^gen-[0-9a-f]{16}$/;
async function readGeneration(root,m){
  if(!SAFE_GEN.test(m.generation||'')) throw new Error('bad-generation');
  const ef='generations/'+m.generation+'/events.json', cf='generations/'+m.generation+'/calendar.ics';
  if(m.files?.events!==ef||m.files?.calendar!==cf) throw new Error('bad-manifest-path');
  const evRaw=await readFile(join(root,ef),'utf8'), cal=await readFile(join(root,cf),'utf8');
  if(sha(evRaw+cal)!==m.dataSha) throw new Error('hash-mismatch');
  const ev=JSON.parse(evRaw); if(ev.events.length!==m.count) throw new Error('count-mismatch');
  return {manifest:m,events:ev.events};
}
export async function readCurrentSafe(root){
  let m; try{ m=JSON.parse(await readFile(join(root,'current.json'),'utf8')); }
  catch(e){ const {readdir}=await import('node:fs/promises');
    const gens=(await readdir(join(root,'generations')).catch(()=>[])).filter(g=>SAFE_GEN.test(g));
    let best=null; for(const g of gens){ try{const pm=JSON.parse(await readFile(join(root,'generations',g,'manifest.json'),'utf8')); const r=await readGeneration(root,pm); if(!best||pm.timestamp>best.manifest.timestamp) best=r;}catch{} }
    if(best) return {...best,degraded:true,error:'current-corrupt'}; throw e; }
  try{ return await readGeneration(root,m); }
  catch(e){
    if(m.previous&&SAFE_GEN.test(m.previous)){
      const pm=JSON.parse(await readFile(join(root,'generations',m.previous,'manifest.json'),'utf8')); if(pm.generation!==m.previous) throw new Error('previous-mismatch');
      const r=await readGeneration(root,pm); return {...r,degraded:true,error:e.message};
    }
    throw e;
  }
}
