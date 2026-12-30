// Frontend reads dynamic data without code redeploy; fail-closed paths + SHA-256 verify, fallback to previous generation.
const SAFE=/^gen-[0-9a-f]{16}$/;
async function sha256(text){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function loadGen(base,m,fetchFn){
  if(!SAFE.test(m.generation||'')) throw new Error('bad-generation');
  const ef='generations/'+m.generation+'/events.json', cf='generations/'+m.generation+'/calendar.ics';
  if(m.files?.events!==ef||m.files?.calendar!==cf) throw new Error('bad-manifest-path');
  const [er,cr]=await Promise.all([fetchFn(base+'/'+ef),fetchFn(base+'/'+cf)]);
  if(!er.ok||!cr.ok) throw new Error('fetch-'+er.status+'/'+cr.status);
  const [evRaw,cal]=await Promise.all([er.text(),cr.text()]);
  if(await sha256(evRaw+cal)!==m.dataSha) throw new Error('hash-mismatch');
  const ev=JSON.parse(evRaw); if(!Array.isArray(ev.events)||ev.events.length!==m.count) throw new Error('count-mismatch');
  return {manifest:m,events:ev.events,calendarUrl:base+'/'+cf};
}
export async function loadData(base,fetchFn=fetch){
  const m=await (await fetchFn(base+'/current.json')).json();
  try{ return await loadGen(base,m,fetchFn); }
  catch(e){
    if(m.previous&&SAFE.test(m.previous)){
      const pm=await (await fetchFn(base+'/generations/'+m.previous+'/manifest.json')).json();
      if(pm.generation!==m.previous) throw new Error('previous-mismatch');
      const r=await loadGen(base,pm,fetchFn); return {...r,degraded:true,error:e.message};
    }
    throw e;
  }
}
