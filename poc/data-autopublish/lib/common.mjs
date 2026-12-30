import {isHoldEventId,textHasHoldContent} from './hold.mjs';
export const ARTISTS = Object.freeze(['IVE','i-dle','KiiiKiii','IU','aespa','NAYEON']);
export const SCHEMA = 'events-1';
export const GEN = /^gen-[a-f0-9]{64}$/;
export const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export const canonId = id => String(id).toLowerCase();
// Inspect semantic string values before JSON escaping can hide whitespace or quotes.
function heldText(value,seen=new Set()){
  if(typeof value==='string')return textHasHoldContent(value.toLowerCase());
  if(!value||typeof value!=='object'||seen.has(value))return false;
  seen.add(value);
  return Object.entries(value).some(([key,entry])=>heldText(key,seen)||heldText(entry,seen));
}
export const isHeld = value => isHoldEventId(canonId(value?.id ?? value)) || heldText(value);
export function canonical(x) {
  if(Array.isArray(x)) return '['+x.map(canonical).join(',')+']';
  if(x && typeof x==='object') return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  return JSON.stringify(x);
}
export async function digest(value) {
  const bytes=typeof value==='string'?new TextEncoder().encode(value):value;
  const result=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(result)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export function subscriptions(){
  const all=[];
  for(let mask=1;mask<64;mask++){
    const artists=ARTISTS.filter((_,i)=>mask&(1<<i));
    all.push({slug:mask===63?'all':artists.map(a=>a.toLowerCase()).join('_'),artists});
  }
  return all;
}
export function realDate(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const t=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
}
export function localDateTime(s,timezone){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)||!realDate(s.slice(0,10)))return null;
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(s.slice(11))||typeof timezone!=='string'||!(/^[A-Za-z_+\-]+(?:\/[A-Za-z0-9_+\-]+)*$/.test(timezone)))return null;
  const wall=Date.parse(s+'Z');
  try{
    const formatter=new Intl.DateTimeFormat('en-US',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    const local=ms=>{const f=Object.fromEntries(formatter.formatToParts(ms).map(p=>[p.type,p.value]));return Date.UTC(+f.year,+f.month-1,+f.day,+f.hour,+f.minute,+f.second)};
    const matches=new Set();
    for(const hours of [-36,0,36]){
      const sample=wall+hours*3600000,candidate=wall-(local(sample)-sample);
      if(local(candidate)===wall)matches.add(candidate);
    }
    return matches.size===1?new Date([...matches][0]):null;
  }catch{return null}
}
export function safeUrl(s,hosts){
  if(typeof s!=='string'||s.length>1024)return false;
  try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&hosts.includes(u.hostname)&&![...u.searchParams.keys()].some(k=>/token|auth|session|password|signature|secret|key|code/i.test(k));}catch{return false}
}
export const publicKeys=Object.freeze(['id','title','artist','date','timezone','venue','ticketUrl','status']);
export function validPublic(record,hosts=['example.test','example.com']){
  if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).some(k=>!publicKeys.includes(k)))return false;
  return typeof record.id==='string'&&ID.test(record.id)&&!isHeld(record)&&ARTISTS.includes(record.artist)
    &&typeof record.title==='string'&&record.title.trim().length>0&&record.title.length<=300&&!/[\u0000-\u001f\u007f]/.test(record.title)
    &&typeof record.venue==='string'&&record.venue.trim().length>0&&record.venue.length<=300&&!/[\u0000-\u001f]/.test(record.venue)
    &&!!localDateTime(record.date,record.timezone)&&['scheduled','cancelled'].includes(record.status)
    &&(record.ticketUrl===undefined||record.ticketUrl===''||safeUrl(record.ticketUrl,hosts));
}
export function manifestBasis(m){return {schemaVersion:m.schemaVersion,policyVersion:m.policyVersion,policyHash:m.policyHash,timestamp:m.timestamp,revision:m.revision,count:m.count,previous:m.previous,digests:m.digests,withdrawalHashes:m.withdrawalHashes,withdrawnHashes:m.withdrawnHashes};}
export async function verifyManifest(m,expectedPolicyHash){
  if(!m||!GEN.test(m.generation)||m.schemaVersion!==SCHEMA||m.policyHash!==expectedPolicyHash||!Number.isInteger(m.count)||m.count<0||!Number.isInteger(m.revision)||m.revision<1||
     (m.previous!==null&&(!GEN.test(m.previous)||m.previous===m.generation))||
     !Array.isArray(m.withdrawalHashes)||m.withdrawalHashes.some(h=>!(/^[0-9a-f]{64}$/).test(h))||
     new Set(m.withdrawalHashes).size!==m.withdrawalHashes.length||
     !Array.isArray(m.withdrawnHashes)||new Set(m.withdrawnHashes).size!==m.withdrawnHashes.length||m.withdrawnHashes.some(h=>!m.withdrawalHashes.includes(h)))throw Error('invalid-manifest');
  const prefix='generations/'+m.generation+'/',paths=['events.json',...subscriptions().map(s=>'calendar/'+s.slug+'.ics')];
  if(m.files?.events!==prefix+'events.json'||m.files?.calendar!==prefix+'calendar/all.ics'||Object.keys(m.digests||{}).sort().join('|')!==paths.sort().join('|'))throw Error('bad-manifest-path');
  for(const path of paths){const x=m.digests[path];if(!x||!(/^[0-9a-f]{64}$/).test(x.sha256)||!Number.isInteger(x.size)||x.size<=0)throw Error('bad-digest')}
  if(await digest(canonical(manifestBasis(m)))!==m.generation.slice(4))throw Error('manifest-hash');
  return m;
}
export async function verifyBytes(m,path,bytes){
  const item=m.digests[path];if(!item||new TextEncoder().encode(bytes).length!==item.size||await digest(bytes)!==item.sha256)throw Error('hash-mismatch');
}

// withdrawalHashes retains all terminal IDs (including cancellation). A narrower
// withdrawnHashes distinguishes records that must never be public in any status.
export async function verifyTerminalRows(m,events){
  const rev=new Set(m.withdrawalHashes),removed=new Set(m.withdrawnHashes),cancelled=new Set();
  for(const row of events){
    const hash=await digest(canonId(row.id));
    if(removed.has(hash)||rev.has(hash)&&row.status!=='cancelled')throw Error('withdrawal-resurrected');
    if(row.status==='cancelled'){
      if(!rev.has(hash))throw Error('cancellation-untracked');
      cancelled.add(hash);
    }
  }
  if([...rev].some(hash=>!removed.has(hash)&&!cancelled.has(hash)))throw Error('terminal-row-mismatch');
}
