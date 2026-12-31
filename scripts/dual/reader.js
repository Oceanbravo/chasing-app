// Static reader-first cutover. Only the reviewed shell selects a revision.
// Never infer a new revision from a response, a cache entry or a peer hint.
const release=__RELEASE__;
const base=new URL('.',location.href).href;
const floor=createFloor({base,policyHash:release.policy});
const hints=new BroadcastChannel('catalog:'+base);
let locked=false, calendar=false, epoch=0;
function gate(ok){
  calendar=ok&&!locked;
  document.querySelectorAll('.cal-ics-btn,[data-add-calendar]:not([data-snapshot])').forEach(b=>b.disabled=!calendar);
}
function quarantine(){
  if(locked)return;
  locked=true;gate(false);++epoch;
  window.ChasingDatabase.events=[];
  document.body.replaceChildren(document.createTextNode('行程版本已失效，請重新載入。'));
}
async function check(){
  try{
    const f=await floor.get();
    if(f.revision!==release.revision||f.generation!==release.generation)quarantine();
  }catch{quarantine()}
  if(locked)throw Error('RELEASE_CHANGED');
}
const ready=floor.observe(release).then(()=>{hints.postMessage('check')},quarantine);
hints.onmessage=e=>{if(e.data==='offline'){++epoch;gate(false)}ready.then(check).catch(()=>{})};
window.addEventListener('pageshow',()=>ready.then(check).catch(()=>{}));
document.addEventListener('visibilitychange',()=>ready.then(check).catch(()=>{}));
window.addEventListener('offline',()=>{++epoch;gate(false)});
async function verifiedJSON(path,hash,attempt){
  const url=new URL(path,base),key='release:'+url.href+':'+hash;
  async function parse(bytes){
    const sum=await crypto.subtle.digest('SHA-256',bytes);
    if(Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('')!==hash)throw Error('REPLAY');
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  try{
    const r=await fetch(url,{cache:'no-store',redirect:'error'});
    if(!r.ok||r.url!==url.href||r.headers.has('X-Chasing-Stale')||!/^application\/json\b/i.test(r.headers.get('Content-Type')))throw Error('SOURCE');
    const bytes=await r.arrayBuffer(),value=await parse(bytes);
    try{localStorage.setItem(key,new TextDecoder().decode(bytes))}catch{}
    return value;
  }catch{
    attempt.stale=true;
    if(attempt.id===epoch){gate(false);hints.postMessage('offline')}
    return parse(new TextEncoder().encode(localStorage.getItem(key)||''));
  }
}
