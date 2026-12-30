import {createHash} from 'node:crypto';import {mkdir,writeFile,rename,readFile} from 'node:fs/promises';import {join} from 'node:path';
import {classify,project} from './admission.mjs';
export const sha=s=>createHash('sha256').update(s).digest('hex');
export function ics(events){return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CHASING PoC//EN',...events.filter(e=>e.status!=='cancelled').flatMap(e=>['BEGIN:VEVENT','UID:'+e.id+'@chasing','DTSTART:'+e.date.replace(/[-:]/g,'').slice(0,15),'SUMMARY:'+e.title,'END:VEVENT']),'END:VCALENDAR',''].join('\r\n');}
export async function publish({root,records,policy,expectedPrev,existingRecords=[],allowEmpty=false,now=new Date().toISOString(),failAt=null}){
  if(expectedPrev===undefined) throw new Error('expectedPrev-required');
  if(!records.length&&!allowEmpty) throw new Error('empty-guard');
  const existing=new Map(existingRecords.map(r=>[r.id,r])); const auto=[],review=[],deny=[];
  for(const r of records){const c=classify(r,policy,existing);(c.decision==='AUTO'?auto:c.decision==='REVIEW'?review:deny).push({...r,_reason:c.reason});}
  const events=auto.map(r=>project(r,policy)).sort((a,b)=>a.id.localeCompare(b.id));
  const ids=new Set(); for(const e of events){if(ids.has(e.id))throw new Error('duplicate-id');ids.add(e.id);}
  const eventsJson=JSON.stringify({schemaVersion:policy.schemaVersion,events},null,2)+'\n';
  const cal=ics(events); const dataSha=sha(eventsJson+cal);
  const gen='gen-'+dataSha.slice(0,16);
  let prev=null; try{prev=JSON.parse(await readFile(join(root,'current.json'),'utf8'));}catch{}
  if((prev?.generation??null)!==expectedPrev) throw new Error('CAS-mismatch');
  if(failAt==='before-write') throw new Error('simulated-503');
  const dir=join(root,'generations',gen); await mkdir(dir,{recursive:true});
  await writeFile(join(dir,'events.json'),eventsJson); await writeFile(join(dir,'calendar.ics'),cal);
  const manifest={generation:gen,timestamp:now,schemaVersion:policy.schemaVersion,policyVersion:policy.policyVersion,policyHash:sha(JSON.stringify(policy)),dataSha,count:events.length,previous:prev?.generation??null,files:{events:'generations/'+gen+'/events.json',calendar:'generations/'+gen+'/calendar.ics'}};
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  if(failAt==='before-switch') throw new Error('simulated-interrupt');
  const tmp=join(root,'current.json.tmp-'+gen); await writeFile(tmp,JSON.stringify(manifest,null,2)+'\n'); await rename(tmp,join(root,'current.json'));
  return {manifest,review:review.map(r=>({id:r.id,reason:r._reason})),deny:deny.map(r=>({id:r.id,reason:r._reason}))};
}
export async function readCurrent(root,fetchImpl=null){
  try{const m=JSON.parse(await readFile(join(root,'current.json'),'utf8'));
    const ev=JSON.parse(await readFile(join(root,m.files.events),'utf8'));
    if(sha(JSON.stringify(ev,null,2)+'\n'+await readFile(join(root,m.files.calendar),'utf8'))!==m.dataSha) throw new Error('hash-mismatch');
    return {manifest:m,events:ev.events};
  }catch(e){ if(fetchImpl) return fetchImpl(e); throw e; }
}
