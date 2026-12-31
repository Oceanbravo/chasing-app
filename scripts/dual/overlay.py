"""Apply to a disposable static rehearsal tree only. No publishing or approval writes."""
from pathlib import Path
import hashlib,json,sys
root=Path(sys.argv[1]).resolve();here=Path(__file__).resolve().parent
if (root/'.git').exists() or root==here.parents[1]:
 raise SystemExit('Use a disposable export only')
rev=int(sys.argv[2]);assert 90<rev<100000
def edit(path,a,b):
 p=root/path;s=p.read_text();assert s.count(a)==1,a;p.write_text(s.replace(a,b))
sha=lambda b:hashlib.sha256(b).hexdigest()
events,founder=[sha((root/'data'/f).read_bytes()) for f in ['events.json','founder-approved.json']]
meta=dict(policy=sha(b'static-release-1'),revision=rev,generation='gen-'+sha((events+founder).encode()),events=events,founder=founder,withdrawnHashes=[],withdrawalHashes=[])
idx='index.html';sw='sw.js';cat='assets/catalog.mjs'
src=(here/'floor.js').read_text().replace('export function createFloor','function createFloor')+(here/'reader.js').read_text().replace('__RELEASE__',json.dumps(meta))
edit(idx,'const SHARED_EVENTS_URL',src+'\nconst SHARED_EVENTS_URL')
edit(idx,'  loadDatabase();','  loadDatabase(); ChasingDatabase.events=[];gate(false);')
edit(idx,'const request=++sharedRequest;', '''const request=++sharedRequest;
  const attempt={id:++epoch,stale:false};
  gate(false);''')
edit(idx,"return import('./assets/catalog.mjs').then(m=>m.readPublished())", """return ready.then(check).then(async()=>{
    const m=await import('./assets/catalog.mjs?reader=2');
    return m.readPublished(attempt);
  })""")
edit(idx,'src="./assets/catalog.mjs"','src="./assets/catalog.mjs?reader=2"')
edit(idx,'if(request!==sharedRequest || !navigator.onLine) return false;', '''await check();
      if(request!==sharedRequest || attempt.id!==epoch || locked) return false;''')
edit(idx,'if(!state.dbCorruptLocked) saveDatabase();\n      try{ localStorage.setItem(EVENTS_CACHE_AT_KEY', '''if(!state.dbCorruptLocked) saveDatabase();
      if(attempt.stale||!navigator.onLine)return false;
      gate(true);
      try{ localStorage.setItem(EVENTS_CACHE_AT_KEY''')
for name in ['subscribeCalIcs','downloadCalIcs']:
 edit(idx,'function '+name+'(){','function '+name+'(){if(!calendar||locked)return;')
edit(idx,',`DTEND:${calIcsStamp(new Date(start.getTime()+2*3600000))}`','')
edit('scripts/generate-calendar-ics.mjs',',\n        `DTEND:${icsStamp(new Date(start.getTime() + 2 * 3600000))}`','')
s=(root/cat).read_text()
s=s[:s.index('export async function readPublished')] + '''export async function readPublished(attempt){
 const [snapshot,ledger]=await Promise.all([
   verifiedJSON('data/events.json',release.events,attempt),
   verifiedJSON(new URL('../data/founder-approved.json',import.meta.url),release.founder,attempt)
 ]);
 await check();
 const approved=validateFounderApproved(ledger);
 if(!approved)throw Error('INVALID_LEDGER');
''' + s[s.index(' const ledgerIds='):]
(root/cat).write_text(s[:s.index('function restore()')])
edit(sw,"'chasing-v90'",repr('chasing-v'+str(rev)))
edit(sw,"'./assets/catalog.mjs'", "'./assets/catalog.mjs?reader=2'")
edit(sw,"self.addEventListener('install', (event) => {", """// Move already-open legacy windows onto the online reader even if
// atomic offline provisioning fails. Never mark that failed install ready.
async function migrate(){
  const scope=self.registration.scope;
  for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
    const url=new URL(client.url);
    if(![new URL(scope).pathname,new URL('index.html',scope).pathname].includes(url.pathname))continue;

    url.searchParams.set('reader',CACHE_NAME);
    // Navigation itself can wait on activation. Only start it here.
    client.navigate(url.href).catch(()=>{});
  }
}
self.addEventListener('install', (event) => {""")
edit(sw,"  if (url.origin !== self.location.origin) return;","""  if (url.origin !== self.location.origin) return;
  if(url.pathname.endsWith('/data/events.json')||url.pathname.includes('/calendar/'))return;""")
edit(idx,'if(timeMatch){\n      const start=calTzToUtc','if(timeMatch&&ev.timezone){\n      const start=calTzToUtc')
edit(sw,'  })().catch(async (err) => {','    await self.skipWaiting();\n  })().catch(async (err) => {')
edit(sw,'    await self.clients.claim();',"""    await self.clients.claim();
    if(keys.some(k=>/^chasing-v[0-9]+$/.test(k)&&k!==CACHE_NAME))await migrate();""")
# The reader must install independently of the catalog. Keep the full
# readiness check; a shell alone is never reported as ready for offline use.
edit(sw,"const PRECACHE_ASSETS = [...CORE_ASSETS, ...DATA_ASSETS];","""const PRECACHE_ASSETS = [...CORE_ASSETS, ...DATA_ASSETS];
const SHELL = PRECACHE_ASSETS.filter(path=>path!=='./data/events.json');""")
p=root/sw;s=p.read_text()
a=s.index("self.addEventListener('install'");b=s.index("self.addEventListener('fetch'",a)
part=s[a:b].replace('for (const url of PRECACHE_ASSETS)', 'for (const url of SHELL)')
i=part.index('      // 數據載荷');j=part.index('      // HTTP/1.x',i)
part=part[:i]+part[j:]
part=part.replace('    await self.skipWaiting();',"""    // A verified copy is optional. Never substitute rows from another release.
    try {
      const key='./data/events.json';
      const res=await fetch(new Request(key,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4000)}));
      if(res.ok&&res.headers.get('Content-Type')?.startsWith('application/json')){
        const hash=await crypto.subtle.digest('SHA-256',await res.clone().arrayBuffer());
        if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')==='"""+events+"""'&&await guardResponse(key,res.clone()))await cache.put(key,res);
      }
    } catch {}
    await self.skipWaiting();""")
p.write_text(s[:a]+part+s[b:])
edit(idx,'function downloadEventICS(id, preferSnapshot){','function downloadEventICS(id, preferSnapshot){if(!calendar||locked||preferSnapshot)return;')
edit(idx,'data-add-calendar="${escapeHtml(ev.id)}"', 'data-add-calendar="${escapeHtml(ev.id)}" ${calendar&&!preferSnapshot?"":"disabled"}')
# Never cache a replayed shell under this revision. Serve a pinned index on
# controlled home navigation; a higher revision takes over via worker update.
edit(sw,'      const res = await fetch(new Request(url, { cache: \'reload\' }));',"""      const res = await fetch(new Request(url, { cache: 'reload' }));
      if(url==='./'||url==='./index.html'){
        const h=await crypto.subtle.digest('SHA-256',await res.clone().arrayBuffer());
        if(Array.from(new Uint8Array(h),n=>n.toString(16).padStart(2,'0')).join('')!=='"""+sha((root/idx).read_bytes())+"""')throw Error('shell mismatch');
      }""")
edit(sw,"    const dataKey = DATA_ASSETS.find", """    if(isHome){
      event.respondWith(caches.open(CACHE_NAME).then(cache=>cache.match('./index.html')).then(r=>r||offlineResponse()));
      return;
    }
    const dataKey = DATA_ASSETS.find""")
