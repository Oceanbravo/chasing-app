import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {publish,readCurrent,policyHash,ics} from '../lib/publish.mjs';
import {classify} from '../lib/admission.mjs';
import {createReader} from '../public/reader.js';
import {fixtureServer} from '../lib/fixture-server.mjs';
import {isHeld,subscriptions,canonId,digest,canonical,manifestBasis,verifyTerminalRows} from '../lib/common.mjs';
const policy=JSON.parse(await readFile(new URL('../policy.json',import.meta.url),'utf8')),ph=await policyHash(policy);
const b={source:'official-public',method:'manual-fixture',rights:'self-authored-facts',artist:'IVE',timezone:'Asia/Seoul',venue:'Fixture hall',ticketUrl:'https://example.test',status:'scheduled',date:'2027-01-01T18:00:00'};
const rec=(id,title=id,rest={})=>({...b,id,title,...rest});
const clock='2026-12-31T00:00:00Z';let passed=0,failed=0,skipped=0;
async function test(name,f){
  const root=await mkdtemp(join(tmpdir(),'chasing-autopublish-'));
  try{const outcome=await f(root);if(outcome==='SKIP'){skipped++;console.log('NOT RUN',name)}else{console.log('PASS',name);passed++}}catch(e){console.log('FAIL',name,e.message);failed++}
  finally{await rm(root,{recursive:true,force:true});await rm(root+'-private',{recursive:true,force:true})}
}
const first=root=>publish({root,policy,expectedPrev:null,now:clock,records:[rec('a'),rec('b')]});
const update=(root,prev,records,extra={})=>publish({root,policy,expectedPrev:prev,records,now:clock,...extra});
const cur=root=>readCurrent(root,ph);
const ids=x=>x.events.map(e=>e.id);
await test('R01 v1 add, v2 correction/cancel; 63 feeds aligned, private state not public',async root=>{
 const a=await first(root);assert.equal(a.manifest.count,2);assert.equal(Object.keys(a.manifest.digests).length,64);
 const r=await update(root,a.manifest.generation,[rec('a','corrected',{date:'2027-01-01T19:00:00'}),rec('b','cancelled',{status:'cancelled'})]);
 const s=await cur(root);assert.equal(s.events[0].title,'corrected');assert.equal(s.events[1].status,'cancelled');
 const cal=await readFile(join(root,r.manifest.files.calendar),'utf8');
 assert.ok(cal.includes('UID:a@chasing')&&!cal.includes('UID:b@chasing'));
 assert.equal((await readdir(join(root,'generations',r.manifest.generation,'calendar'))).length,63);
 assert.deepEqual((await readdir(root)).sort(),['current.json','generations']);
});
await test('all REVIEW batch keeps last good nonempty snapshot',async root=>{
 const a=await first(root),r=await update(root,a.manifest.generation,[rec('z','unknown',{source:'unknown'})]);
 assert.equal(r.review.length,1);assert.equal(r.unchanged,true);assert.deepEqual(ids(await cur(root)),['a','b']);
});
await test('partial delta preserves unrelated old event',async root=>{
 const a=await first(root);await update(root,a.manifest.generation,[rec('a','corrected')]);assert.deepEqual(ids(await cur(root)),['a','b']);
});
await test('date identity conflict keeps approved old row',async root=>{
 const a=await first(root);const r=await update(root,a.manifest.generation,[rec('a','conflict',{date:'2027-01-02T18:00:00'}),rec('b')]);
 assert.equal(r.review.length,1);assert.equal((await cur(root)).events[0].date,b.date);
});
await test('complete snapshot omissions do not silently delete; incomplete/source failed preserve',async root=>{
 const a=await first(root);let r=await update(root,a.manifest.generation,[rec('a')],{mode:'snapshot',complete:true});
 assert.equal(r.unchanged,true);await assert.rejects(update(root,a.manifest.generation,[],{mode:'snapshot'}),/incomplete/);
 r=await update(root,a.manifest.generation,[],{sourceStatus:'all-failed'});assert.equal(r.unchanged,true);assert.deepEqual(ids(await cur(root)),['a','b']);
});
await test('real HOLD identity and text markers are denied',async root=>{
 if(!process.env.CHASING_HOLD_SOURCE)return 'SKIP';
 const f=JSON.parse(await readFile(process.env.CHASING_HOLD_SOURCE,'utf8'));
 assert.equal(f.records.length,4);
 for(const row of f.records){
   assert.equal(classify(rec(row.eventId),policy).decision,'DENY');
   assert.equal(classify(rec(row.eventId.toUpperCase()),policy).decision,'DENY');
   assert.equal(classify(rec('synthetic-safe',row.publishedSnapshotRecord.title),policy).decision,'DENY');
   const title=row.publishedSnapshotRecord.title;
   for(const whitespace of ['\t','\n','\r\n','  ','\u00a0']){
     const variant=title.replace(/ /,whitespace);
     assert.ok(classify(rec('synthetic-safe',variant),policy).decision==='DENY','HOLD whitespace variant escaped guard');
   }
 }
 assert.ok(isHeld({id:f.legacyAlias.fromId}));
 const a=await first(root);const r=await update(root,a.manifest.generation,f.records.map(x=>rec(x.eventId)));
 assert.equal(r.deny.length,4);assert.deepEqual(ids(await cur(root)),['a','b']);
});
await test('trusted withdrawal cannot resurrect; untrusted withdrawal cannot delete',async root=>{
 const a=await first(root);
 let r=await update(root,a.manifest.generation,[rec('a','x',{status:'withdrawn',source:'unknown'})]);assert.equal(r.unchanged,true);
 r=await update(root,a.manifest.generation,[rec('a','x',{status:'withdrawn'})]);assert.deepEqual(ids(await cur(root)),['b']);
 const back=await update(root,r.manifest.generation,[rec('a')]);assert.equal(back.unchanged,true);assert.equal(back.deny.length,1);
 const cancelled=await update(root,r.manifest.generation,[rec('A','attempted reentry',{status:'cancelled'})]);
 assert.equal(cancelled.unchanged,true);assert.equal(cancelled.deny.length,1);assert.deepEqual(ids(await cur(root)),['b']);
});
await test('lock and CAS: five real parallel same-parent pairs only one wins',async root=>{
 let previous=(await first(root)).manifest.generation;
 for(let i=0;i<5;i++){
 const r=await Promise.allSettled([update(root,previous,[rec('a','writer1-'+i)]),update(root,previous,[rec('a','writer2-'+i)])]);
 assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(r.filter(x=>x.status==='rejected').length,1);
 previous=(await cur(root)).manifest.generation;
 }
});
await test('no-op is byte immutable; stale expected parent rejected',async root=>{
 const a=await first(root);const mf=join(root,'generations',a.manifest.generation,'manifest.json'),bytes=await readFile(mf,'utf8');
 const r=await update(root,a.manifest.generation,[rec('a'),rec('b')],{now:'2027-01-01T00:00:00Z'});
 assert.equal(r.unchanged,true);assert.equal(r.manifest.generation,a.manifest.generation);assert.equal(await readFile(mf,'utf8'),bytes);
 await assert.rejects(update(root,'gen-'+'a'.repeat(64),[rec('a','other')]),/CAS/);
});
await test('interruption and 503 retain current and never expose orphan generation',async root=>{
 const a=await first(root);
 await assert.rejects(update(root,a.manifest.generation,[rec('a','new')],{failAt:'before-switch'}),/interrupt/);
 await assert.rejects(update(root,a.manifest.generation,[rec('a','new')],{failAt:'before-write'}),/503/);
 assert.equal((await cur(root)).manifest.generation,a.manifest.generation);
 const orphan=(await readdir(join(root,'generations'))).find(x=>x!==a.manifest.generation);assert.ok(orphan);
 const f=await fixtureServer({root,expectedPolicyHash:ph});try{
   assert.equal((await fetch(f.base+'/data/generations/'+orphan+'/events.json')).status,404);
   assert.equal((await fetch(f.base+'/data/state.json')).status,404);
   const recovered=await update(root,a.manifest.generation,[rec('a','new')]);assert.equal(recovered.manifest.generation,orphan);assert.equal((await cur(root)).events[0].title,'new');
 }finally{await new Promise(r=>f.server.close(r))}
});
await test('reader rejects tamper and status 503, keeps previous verified rows in same instance',async root=>{
 const a=await first(root),f=await fixtureServer({root,expectedPolicyHash:ph});
 try{
   const reader=createReader({base:f.base+'/data',expectedPolicyHash:ph});assert.equal((await reader.refresh()).events.length,2);
   f.fault.corruptEvents=true;let s=await reader.refresh();assert.equal(s.degraded,true);assert.equal(s.events.length,2);assert.equal(s.calendarUrl,null);
   f.fault.corruptEvents=false;f.fault.current=true;s=await reader.refresh();assert.equal(s.degraded,true);assert.equal(s.events.length,2);
   await assert.rejects(createReader({base:f.base+'/data',expectedPolicyHash:ph}).refresh(),/503/);
 }finally{await new Promise(r=>f.server.close(r))}
});
await test('new revocation filters cached rows if new data corrupt; no old generation available',async root=>{
 const a=await first(root),f=await fixtureServer({root,expectedPolicyHash:ph});
 try{
   const reader=createReader({base:f.base+'/data',expectedPolicyHash:ph});await reader.refresh();
   await update(root,a.manifest.generation,[rec('a','x',{status:'withdrawn'})]);f.fault.corruptEvents=true;
   const s=await reader.refresh();assert.equal(s.degraded,true);assert.deepEqual(ids(s),['b']);assert.equal(s.calendarUrl,null);
   assert.equal((await fetch(f.base+'/'+ 'data/'+a.manifest.files.events)).status,404);
   f.fault.corruptEvents=false;await reader.refresh();
   const staleReader=createReader({base:f.base+'/data',expectedPolicyHash:ph,fetchFn:async(u,o)=>u.endsWith('current.json')&&staleMode?new Response(JSON.stringify(a.manifest),{status:200}):fetch(u,o)});
   let staleMode=false;const latest=await staleReader.refresh();assert.deepEqual(ids(latest),['b']);staleMode=true;const stale=await staleReader.refresh();assert.equal(stale.degraded,true);assert.deepEqual(ids(stale),['b']);
 }finally{await new Promise(r=>f.server.close(r))}
});
await test('same static reader consumes v1 then v2 and stable calendar resolves same generation',async root=>{
 const a=await first(root),f=await fixtureServer({root,expectedPolicyHash:ph});
 try{
   const reader=createReader({base:f.base+'/data',expectedPolicyHash:ph}),v1=await reader.refresh();
   const r=await update(root,a.manifest.generation,[rec('new','Upcoming')]);const v2=await reader.refresh();
   assert.notEqual(v1.manifest.generation,v2.manifest.generation);assert.equal(v2.events.length,3);
   const cal=await fetch(v2.calendarUrl);assert.equal(cal.headers.get('x-chasing-generation'),r.manifest.generation);assert.ok((await cal.text()).includes('UID:new@chasing'));
 }finally{await new Promise(r=>f.server.close(r))}
});
await test('ICS verified timezone -> UTC, UTF8 folding, no added UID on newline injection',async root=>{
 const cal=ics([rec('inject','Line\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:injected@example '+'測'.repeat(60))],clock);
 assert.ok(cal.includes('DTSTART:20270101T090000Z'));
 assert.ok(!/^UID:injected@example\r?$/m.test(cal));
 assert.equal((cal.match(/^BEGIN:VEVENT\r?$/gm)||[]).length,1);assert.ok(cal.split('\r\n').every(l=>Buffer.byteLength(l)<=75));
 assert.equal(classify(rec('bad','x',{date:'2027-02-30T18:00:00'}),policy).decision,'REVIEW');
 assert.equal(classify(rec('ambig','x',{date:'2027-11-07T01:30:00',timezone:'America/New_York'}),policy).decision,'REVIEW');
});
await test('restricted, unapproved fields, invalid origin and case duplicates fail closed',async root=>{
 const a=await first(root);
 assert.equal(classify(rec('raw','x',{rawText:'private'}),policy).decision,'DENY');
 assert.equal(classify(rec('bad','x',{ticketUrl:'https://u:p@example.test'}),policy).decision,'REVIEW');
 assert.equal(classify(rec('bad','x',{ticketUrl:'https://example.test/?token=unknown'}),policy).decision,'REVIEW');
 assert.equal(classify(rec('bad','x',{source:'__proto__'}),policy).decision,'REVIEW');
 await assert.rejects(update(root,a.manifest.generation,[rec('a'),rec('A')]),/duplicate-input-ID/);
 assert.deepEqual(ids(await cur(root)),['a','b']);
});

await test('cancelled row remains public until withdrawn; cancelled-to-withdrawn can empty snapshot',async root=>{
 const a=await publish({root,policy,expectedPrev:null,now:clock,records:[rec('a')]});
 const c=await update(root,a.manifest.generation,[rec('a','c',{status:'cancelled'})]);
 const repeated=await update(root,c.manifest.generation,[rec('a','c',{status:'cancelled'})]);assert.equal(repeated.unchanged,true);
 assert.deepEqual(c.manifest.withdrawnHashes,[]);
 assert.equal(c.manifest.withdrawalHashes.length,1);
 const w=await update(root,c.manifest.generation,[rec('a','x',{status:'withdrawn'})]);
 assert.equal(w.manifest.count,0);assert.deepEqual(w.manifest.withdrawnHashes,w.manifest.withdrawalHashes);
 const back=await update(root,w.manifest.generation,[rec('a','attempt',{status:'cancelled'})]);
 assert.equal(back.unchanged,true);assert.equal(back.deny.length,1);
});
await test('reader rejects self-consistent manifest disclosing a previously withdrawn cancelled row',async root=>{
 const a=await first(root),w=await update(root,a.manifest.generation,[rec('a','x',{status:'withdrawn'})]);
 const valid=await cur(root),row={...valid.events[0],id:'a',status:'cancelled'};
 // construct checksum-valid forged payload that still declares a withdrawn row
 const events=JSON.stringify({schemaVersion:'events-1',events:[...valid.events,row]});
 const manifest=structuredClone(w.manifest);manifest.revision++;manifest.count=2;manifest.previous=w.manifest.generation;
 manifest.digests['events.json']={sha256:await digest(events),size:new TextEncoder().encode(events).length};
 manifest.generation='gen-'+await digest(canonical(manifestBasis(manifest)));
 manifest.files={events:'generations/'+manifest.generation+'/events.json',calendar:'generations/'+manifest.generation+'/calendar/all.ics'};
 const cal=await readFile(join(root,w.manifest.files.calendar),'utf8');
 const f=createReader({base:'http://127.0.0.1/data',expectedPolicyHash:ph,fetchFn:async u=>new Response(u.endsWith('current.json')?JSON.stringify(manifest):u.endsWith('events.json')?events:cal,{status:200})});
 await assert.rejects(f.refresh(),/withdrawal-resurrected/);
});

console.log('RESULT',passed,'PASS',failed,'FAIL',skipped,'NOT RUN');
process.exitCode=failed?1:0;
