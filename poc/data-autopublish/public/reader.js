// Fixture-only same-origin reader. A production code release pins the approved policy hash.
import {SCHEMA,canonId,digest,verifyManifest,verifyBytes,validPublic} from '../lib/common.mjs';
export function createReader({base,expectedPolicyHash,fetchFn=fetch}){
  const origin=new URL(base);
  if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.search||origin.hash)throw Error('bad-base');
  if(typeof location!=='undefined'&&location.origin!==origin.origin)throw Error('cross-origin-data');
  const root=origin.href.replace(/\/$/,'');let lastGood=null,queue=Promise.resolve(),maxRevision=0,seenGeneration=null;
  const knownRevocations=new Set();
  async function request(path){
    const u=new URL(root+'/'+path);
    if(u.origin!==origin.origin||!u.href.startsWith(root+'/'))throw Error('bad-data-path');
    const r=await fetchFn(u.href,{cache:'no-store',redirect:'error'});
    if(!r.ok||r.redirected||(r.url&&r.url!==u.href))throw Error('fetch-'+r.status);
    return r;
  }
  async function refreshOnce(){
    let m=null;
    try{
      const candidate=await(await request('current.json')).json();
      m=await verifyManifest(candidate,expectedPolicyHash);
      if(m.revision<maxRevision||(m.revision===maxRevision&&seenGeneration&&m.generation!==seenGeneration))throw Error('stale-generation');
      const declared=new Set(m.withdrawalHashes);
      if([...knownRevocations].some(h=>!declared.has(h)))throw Error('revocation-regression');
      for(const h of declared)knownRevocations.add(h);
      maxRevision=m.revision;seenGeneration=m.generation;
      const [er,cr]=await Promise.all([request(m.files.events),request(m.files.calendar)]);
      const [evRaw,cal]=await Promise.all([er.text(),cr.text()]);
      await verifyBytes(m,'events.json',evRaw);await verifyBytes(m,'calendar/all.ics',cal);
      const doc=JSON.parse(evRaw);
      if(doc.schemaVersion!==SCHEMA||!Array.isArray(doc.events)||doc.events.length!==m.count||
         doc.events.some(e=>!validPublic(e))||new Set(doc.events.map(e=>canonId(e.id))).size!==doc.events.length)throw Error('invalid-events');
      const revoked=new Set(m.withdrawalHashes);
      for(const e of doc.events)if(e.status==='scheduled'&&revoked.has(await digest(canonId(e.id))))throw Error('withdrawal-resurrected');
      lastGood={manifest:m,events:doc.events,calendarUrl:root+'/calendar/all.ics',degraded:false};
      return structuredClone(lastGood);
    }catch(error){
      if(!lastGood)throw error; // no verified prior version: fail closed, never scan orphan generations
      let rows=lastGood.events;
      // A freshly validated manifest may tell us of a revocation even if payload is corrupt;
      // hide known withdrawn rows and never supply a mismatched stale subscription link.
      if(knownRevocations.size){
        const allowed=await Promise.all(rows.map(async e=>!knownRevocations.has(await digest(canonId(e.id)))));
        rows=rows.filter((_,i)=>allowed[i]);
      }
      return structuredClone({...lastGood,events:rows,calendarUrl:null,degraded:true,error:String(error.message)});
    }
  }
  function refresh(){const result=queue.then(refreshOnce);queue=result.catch(()=>{});return result;}
  return {refresh};
}
export async function loadData(base,fetchFn=fetch,options={}){
  return createReader({base,expectedPolicyHash:options.expectedPolicyHash,fetchFn}).refresh();
}
