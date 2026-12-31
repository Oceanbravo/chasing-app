import sys,json,threading,urllib.parse,re,hashlib
from pathlib import Path
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from playwright.sync_api import sync_playwright
old,new=map(Path,sys.argv[1:3]); chrome=sys.argv[3]
roots=[old,new];maps=[{x['path']:x for x in json.loads((r/'config/publication-allowlist.json').read_text())['files']} for r in roots]
rev=re.search(r"const CACHE_NAME = '(chasing-v[0-9]+)'",(new/'sw.js').read_text()).group(1)
tag=rev.removeprefix('chasing-'); modern=f'data/releases/{tag}/events.json'
for path in [modern,f'assets/catalog-{tag}.mjs','data/events.json','assets/catalog.mjs']: assert path in maps[1]
for root,m in zip(roots,maps):
 for path,item in m.items():
  assert hashlib.sha256((root/path).read_bytes()).hexdigest()==item['sha256'],path
mode={'gen':0,'fail_new':False}; hits=[]
class H(BaseHTTPRequestHandler):
 protocol_version='HTTP/1.1'
 def log_message(self,*a):pass
 def do_GET(self):
  p=urllib.parse.urlsplit(self.path).path
  p=p.removeprefix('/chasing-app/') if p.startswith('/chasing-app/') else p.removeprefix('/')
  p=p or 'index.html';i=mode['gen'];m=maps[i];hits.append((i,p))
  if p not in m:self.send_error(404);return
  if mode['fail_new'] and p==modern:self.send_error(503);return
  data=(roots[i]/p).read_bytes();self.send_response(200);self.send_header('Content-Type',m[p]['mime']);self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(data)));self.end_headers()
  try:self.wfile.write(data)
  except (BrokenPipeError,ConnectionResetError):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=srv.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{srv.server_port}'; wanted={x['id'] for x in json.loads((new/modern).read_text())['events']}|{x['eventId'] for x in json.loads((new/'data/founder-approved.json').read_text())['events']}
compat={x['id'] for x in json.loads((new/'data/events.json').read_text())['events']}|{x['eventId'] for x in json.loads((new/'data/founder-approved.json').read_text())['events']}
old_count=len(json.loads((old/'data/events.json').read_bytes())['events'])+len(json.loads((old/'data/founder-approved.json').read_bytes())['events']);results=[]
def check(label,ok,detail=''):
 print('PASS' if ok else 'FAIL',label,detail,flush=True);results.append(bool(ok))
def state(p):return p.evaluate("""()=>({n:window.ChasingDatabase?.events?.length,ids:window.ChasingDatabase?.events?.map(x=>x.id),gate:typeof calendar==='undefined'?null:calendar,search:document.querySelector('#searchInput')?.value,marker:window.__qaMarker,url:location.href})""")
def waitn(p,n):p.wait_for_function("(n)=>window.ChasingDatabase?.events?.length===n",arg=n,timeout=20000)
def openold(c,prefix):
 mode.update(gen=0,fail_new=False)
 pg=c.new_page();pg.goto(base+prefix,wait_until='domcontentloaded');pg.wait_for_function("(n)=>window.ChasingDatabase?.events?.length===n && !!navigator.serviceWorker.controller && document.documentElement.dataset.offlineReady==='true'",arg=old_count,timeout=30000);return pg
def compatible(page,label):
 waitn(page,len(compat));st=state(page);ics=page.evaluate("()=>buildCalIcs(ChasingDatabase.events,'2026-12-31')")
 check(label,set(st['ids'])==compat and st['gate'] is None and 'DTSTART:20' not in ics and 'DTEND:20' not in ics, st)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=chrome,headless=True,args=['--no-sandbox','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking','--disable-component-update'])
 for prefix in ['/','/chasing-app/']:
  for scenario in ['reconnect','foreground','activation','shared-storage']:
   c=browser.new_context(service_workers='allow')
   try:
    page=openold(c,prefix)
    if scenario=='reconnect':
     c.set_offline(True);page.reload(wait_until='domcontentloaded');waitn(page,old_count);page.wait_for_timeout(300);sess=c.new_cdp_session(page);sess.send('Network.enable');sess.send('Network.overrideNetworkState',{'offline':True,'latency':0,'downloadThroughput':0,'uploadThroughput':0});page.wait_for_function('()=>navigator.onLine===false',timeout=5000)
     mode['gen']=1;c.set_offline(False);sess.send('Network.overrideNetworkState',{'offline':False,'latency':0,'downloadThroughput':-1,'uploadThroughput':-1});page.wait_for_function('()=>navigator.onLine===true',timeout=5000);compatible(page,prefix+' offline reconnect (CDP browser network state)')
    elif scenario=='foreground':
     mode['gen']=1
     page.evaluate("""()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});document.dispatchEvent(new Event('visibilitychange'));}""")
     compatible(page,prefix+' foreground refresh')
    elif scenario=='activation':
     page.fill('#searchInput','PRESERVE-PROOF');page.evaluate("()=>window.__qaMarker='alive'")
     mode.update(gen=1,fail_new=True)
     page.evaluate("async()=>{let r=await navigator.serviceWorker.getRegistration(); await r.update().catch(()=>{});}")
     # Wait until the new SW is active, rather than treating a Promise as truthy.
     for _ in range(60):
      keys=page.evaluate("()=>caches.keys()")
      if keys==[rev]: break
      page.wait_for_timeout(500)
     st=state(page);check(prefix+' activation keeps unsaved input',keys==[rev] and st['search']=='PRESERVE-PROOF' and st['marker']=='alive' and 'reader=' not in st['url'],(keys,st['search'],st['marker']))
     # An explicit user reload (not forced navigation) sees the new reader; newer payload may fail.
     page.reload(wait_until='domcontentloaded')
     page.wait_for_function("()=>typeof calendar!=='undefined' && window.ChasingDatabase?.events?.length===0 && calendar===false",timeout=25000)
     check(prefix+' explicit reload new payload 503 gates calendar',state(page)['n']==0 and state(page)['gate'] is False)
     mode['fail_new']=False;page.evaluate("()=>loadSharedEvents()");waitn(page,len(wanted));st=state(page)
     check(prefix+' new protocol recovery',set(st['ids'])==wanted and st['gate'] is True,st)
    else:
     page.fill('#searchInput','KEEP-LEGACY-INPUT');page.evaluate("()=>window.__qaMarker='alive'")
     old_db=page.evaluate("()=>localStorage.getItem('chasing-db')")
     old_catalog=page.evaluate("()=>localStorage.getItem('chasing-approved-catalog-v3')")
     mode['gen']=1
     page.evaluate("async()=>{let r=await navigator.serviceWorker.getRegistration(); await r.update().catch(()=>{});}")
     for _ in range(60):
      keys=page.evaluate("()=>caches.keys()")
      if keys==[rev]: break
      page.wait_for_timeout(500)
     modern_page=c.new_page();modern_page.goto(base+prefix,wait_until='domcontentloaded')
     waitn(modern_page,len(wanted))
     modern_page.wait_for_function("()=>typeof calendar!=='undefined' && calendar===true",timeout=20000)
     check(prefix+' modern tab cannot overwrite legacy local catalog',
           page.evaluate("()=>localStorage.getItem('chasing-db')")==old_db and
           page.evaluate("()=>localStorage.getItem('chasing-approved-catalog-v3')")==old_catalog and
           state(page)['marker']=='alive')
     modern_db=modern_page.evaluate("(key)=>localStorage.getItem(key)",'chasing-db-'+tag)
     assert modern_db
     page.evaluate("()=>loadSharedEvents()");compatible(page,prefix+' old tab still sees compatibility after modern tab')
     check(prefix+' legacy tab cannot overwrite modern storage',modern_page.evaluate("(key)=>localStorage.getItem(key)",'chasing-db-'+tag)==modern_db and set(state(modern_page)['ids'])==wanted)
     modern_page.close()

   except Exception as e:
    check(prefix+' '+scenario,False,repr(e))
   finally:c.close()
 browser.close()
srv.shutdown()
print('RESULT',sum(results),'PASS',len(results)-sum(results),'FAIL')
sys.exit(0 if all(results) else 1)
