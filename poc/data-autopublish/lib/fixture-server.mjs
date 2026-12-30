import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyManifest,verifyBytes} from './common.mjs';
const here=fileURLToPath(new URL('../',import.meta.url));
// Local fixture-only router: serves the current committed generation, never raw roots,
// uncommitted/orphan generations, old withdrawn versions, or the private state.
export async function fixtureServer({root,expectedPolicyHash}){
  const fault={current:false,corruptEvents:false};
  const assets={'/reader.js':'public/reader.js','/lib/common.mjs':'lib/common.mjs','/lib/hold.mjs':'lib/hold.mjs'};
  const html=`<!doctype html><html><meta charset="utf-8"><title>CHASING data fixture</title><body><h1>CHASING data channel — local test</h1><p id="status"></p><ol id="events"></ol><script type="module">
import {createReader} from '/reader.js';
const r=createReader({base:location.origin+'/data',expectedPolicyHash:${JSON.stringify(expectedPolicyHash)}});
window.qaBoot=crypto.randomUUID();
window.qaRefresh=async()=>{try{const x=await r.refresh();window.qaState=x;document.querySelector('#events').replaceChildren(...x.events.map(e=>Object.assign(document.createElement('li'),{textContent:e.title})));document.querySelector('#status').textContent=x.degraded?'stale':'verified';return x}catch(e){document.querySelector('#status').textContent='unavailable';throw e}};
window.qaRefresh();
</script></body></html>`;
  const server=http.createServer(async(req,res)=>{
    const respond=(status,body='',mime='text/plain',generation)=>{res.writeHead(status,{'Content-Type':mime,'Cache-Control':'no-store',...(generation?{'X-Chasing-Generation':generation}:{})});res.end(req.method==='HEAD'?'':body)};
    if(!['GET','HEAD'].includes(req.method))return respond(405);
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/')return respond(200,html,'text/html; charset=utf-8');
    if(Object.hasOwn(assets,path))return respond(200,await readFile(join(here,assets[path]),'utf8'),'text/javascript');
    if(!path.startsWith('/data/'))return respond(404);
    try{
      if(path==='/data/current.json'&&fault.current)return respond(503);
      const raw=await readFile(join(root,'current.json'),'utf8'),m=await verifyManifest(JSON.parse(raw),expectedPolicyHash);
      if(path==='/data/current.json')return respond(200,raw,'application/json',m.generation);
      const prefix='/data/generations/'+m.generation+'/';
      const name=path.startsWith(prefix)?path.slice(prefix.length):path.startsWith('/data/calendar/')?path.slice('/data/'.length):null;
      if(!name||!Object.hasOwn(m.digests,name))return respond(404);
      const bytes=await readFile(join(root,'generations',m.generation,name),'utf8');
      await verifyBytes(m,name,bytes);
      if(fault.corruptEvents&&name==='events.json')return respond(200,'{"schemaVersion":"events-1","events":[]}','application/json',m.generation);
      return respond(200,bytes,name.endsWith('.ics')?'text/calendar; charset=utf-8':'application/json',m.generation);
    }catch{return respond(503)}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  return {server,fault,base:'http://127.0.0.1:'+server.address().port};
}
