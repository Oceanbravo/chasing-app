import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createTransitGateway,TransitBudget,DAILY_LIMIT} from './transit-gateway.mjs';

const pin='1dabc5e458c97cbd555755f3d5fae7280fb050e2';
const src=execFileSync('git',['show',pin+':poc/kakao-transit-reference/adapter.mjs'],{
  cwd:new URL('.',import.meta.url),env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1'}
});
const {createKakaoReferenceAdapter}=await import('data:text/javascript;base64,'+src.toString('base64'));
const fixture='only_for_synthetic_tests_01';
const path='https://example.test/api/transit/reference';
const ids=['seoul-station-area','olympic-park-area'];
const url=path+'?fromId='+ids[0]+'&toId='+ids[1];
const req=()=>new Request(url);
const now=Date.parse('2027-01-01T14:59:59Z');
const kst='2027-01-01';
const success=()=>Response.json({status:'OK',properties:{total:1},routes:[
  {properties:{totalTime:900,totalDistance:3500,transfers:1},steps:[{text:fixture}]}]});
let calls,env,storage,row;
function fakeStore(){
  return {transactionSync:f=>f(),sync:async()=>{},sql:{
    exec(q,a,b,c,d,e){
      if(q.startsWith('SELECT'))return {one:()=>row};
      if(q.startsWith('UPDATE transit_budget SET circuit')) {
        assert.equal(row.ticket,e);
        row={slot:1,bucket:c,used:d,circuit:a,ticket:'',stamp:b};
      } else row={slot:1,bucket:a,used:b,ticket:c,stamp:d,circuit:'pending'};
      return {rowsWritten:1};
    }
  }};
}
const namespace=()=>({getByName(name){
  if(name!=='transit-first-app-v1')throw Error();
  return new TransitBudget({storage});
}});
const gate=(transport=success,opts={})=>createTransitGateway({
  createKakaoReferenceAdapter,transport:(url,init)=>{calls++;return transport(url,init)},...opts
});
const original=Date.now;
test.beforeEach(()=>{
  Date.now=()=>now;calls=0;row={slot:1,bucket:kst,used:0,circuit:'idle',ticket:'',stamp:now};storage=fakeStore();
  env={TRANSIT_ENABLED:'true',KAKAO_REST_KEY:fixture,TRANSIT_BUDGET:namespace()};
});
test.afterEach(()=>{Date.now=original});
async function verify(res,status){
  assert.equal(res.status,status);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const text=await res.text();
  assert.ok(!text.includes(fixture));
  assert.deepEqual(JSON.parse(text),{status:status===200?'REFERENCE_ONLY':'UNKNOWN',
    dateSpecific:false,date:'UNKNOWN',lastService:'UNKNOWN',onwardFeasibility:'UNKNOWN',
    ...(status===200?{routes:[{estimatedDurationSeconds:900,estimatedTransfers:1}]}:{})});
}
test('disabled by default, no credential, binding or dependency fallback',async()=>{
  for(const change of [{TRANSIT_ENABLED:undefined},{TRANSIT_ENABLED:true},{KAKAO_REST_KEY:''},
    {KAKAO_REST_KEY:'invalid'},{TRANSIT_BUDGET:null}])
    await verify(await gate()(req(),{...env,...change}),503);
  await verify(await createTransitGateway()(req(),env),503);
  assert.equal(calls+row.used,0);
});
test('exact two point pairs only, no arbitrary parameters or bodies',async()=>{
  for(const suffix of ['&GPS=0','&lat=1','&url=https://example.test','&date=2027-01-01',
    '&departure=1','&departureTime=2','&arrival=3','&arrivalTime=4','&fromId='+ids[0],'&key=x','#x'])
    await verify(await gate()(new Request(url+suffix),env),400);
  for(const bad of [url.replace(ids[1],ids[0]),url.replace(ids[0],'__proto__'),url.replace('https','http'),path])
    await verify(await gate()(new Request(bad),env),400);
  await verify(await gate()(new Request(url,{method:'POST',body:'{}'}),env),400);
  assert.equal(calls+row.used,0);
});
test('real pinned adapter with mock transport, reverse pair, no header reflection',async()=>{
  let seen;
  const handle=gate((u,o)=>{seen=[u,o.headers.Authorization===('KakaoAK '+fixture),row.used];return success()});
  await verify(await handle(new Request(url,{headers:{Authorization:'caller'}}),env),200);
  assert.match(seen[0],/^https:\/\/dapi\.kakao\.com\/v2\/routing\/publictraffic\?/);
  assert.ok(!seen[0].includes(fixture)&&seen[1]&&seen[2]===1);
  await verify(await handle(new Request(path+'?fromId='+ids[1]+'&toId='+ids[0]),env),200);
  assert.equal(calls,2);
});
test('missing, corrupt, future and failed persistence block transport',async()=>{
  for(row of [null,{}, {slot:1,bucket:kst,used:-1},{slot:1,bucket:kst,used:0.1},
    {slot:1,bucket:'2026-02-30',used:0},{slot:1,bucket:'2027-01-02',used:0}])
    await verify(await gate()(req(),env),503);
  row={slot:1,bucket:kst,used:0,circuit:'idle',ticket:'',stamp:now};
  storage.sync=async()=>{throw Error(fixture)};
  await verify(await gate()(req(),env),503);
  assert.equal(calls,0);
});
test('provider errors, exception redaction and abort consume attempts without retry',async()=>{
  const logs=[];
  const saved={log:console.log,warn:console.warn,error:console.error};
  try{
    for(const k in saved)console[k]=(...a)=>logs.push(a);
    for(const code of [400,401,403,503])
      await verify(await gate(()=>Response.json({msg:fixture},{status:code}))(req(),env),503);
    await verify(await gate(()=>{throw Error(fixture)})(req(),env),503);
    let signal;
    await verify(await gate((_,o)=>{signal=o.signal;return new Promise(()=>{})},{timeoutMs:20})(req(),env),503);
    assert.ok(signal.aborted);
  }finally{Object.assign(console,saved)}
  assert.equal(logs.length,0);assert.equal(calls,6);assert.equal(row.used,6);
  await verify(await gate()(req(),env),429);assert.equal(calls,6);
});
test('late reservation does not call after timeout or across midnight',async()=>{
  let release;
  storage.sync=()=>new Promise(r=>{release=r});
  await verify(await gate(success,{timeoutMs:15})(req(),env),503);
  release();await new Promise(r=>setImmediate(r));
  storage.sync=async()=>{Date.now=()=>now+1000};
  await verify(await gate()(req(),env),503);
  assert.equal(calls,0);
  await verify(await gate()(req(),env),200);
  assert.equal(row.bucket,'2027-01-02');assert.equal(row.used,1);
  Date.now=()=>now;
  await verify(await gate()(req(),env),503);
});
test('successive handlers, same daily bucket, hard cap',async()=>{
  const out=[];
  for(let i=0;i<DAILY_LIMIT+5;i++)out.push(await gate()(req(),env));
  assert.equal(out.filter(x=>x.status===429).length,5);
  assert.equal(out.filter(x=>x.status===200).length,DAILY_LIMIT);
  assert.equal(calls,DAILY_LIMIT);
});
test('SQLite file: missing table/row, contention, reopen, rollover and corruption',
  {skip:Number(process.versions.node.split('.')[0])<24},async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const dir=mkdtempSync(join(tmpdir(),'transit-fixture-'));
  const open=()=>new DatabaseSync(join(dir,'budget.db'));
  let db=open();
  storage={
    sql:{exec(q,...params){
      const statement=db.prepare(q);
      if(q.startsWith('SELECT'))return {one(){
        const rows=statement.all();
        if(rows.length!==1)throw Error();
        return rows[0];
      }};
      return {rowsWritten:statement.run(...params).changes};
    }},
    transactionSync(f){
      db.exec('BEGIN IMMEDIATE');
      try{const value=f();db.exec('COMMIT');return value}
      catch(e){db.exec('ROLLBACK');throw e}
    },
    sync:async()=>{}
  };
  try{
    await verify(await gate()(req(),env),503);
    db.exec('CREATE TABLE transit_budget(slot INTEGER PRIMARY KEY,bucket TEXT,used INTEGER)');
    await verify(await gate()(req(),env),503);
    db.prepare('INSERT INTO transit_budget VALUES (1,?,?)').run(kst,DAILY_LIMIT-1);
    await verify(await gate()(req(),env),503); // legacy schema
    db.exec("ALTER TABLE transit_budget ADD COLUMN circuit TEXT; ALTER TABLE transit_budget ADD COLUMN ticket TEXT; ALTER TABLE transit_budget ADD COLUMN stamp INTEGER");
    db.prepare("UPDATE transit_budget SET circuit='idle',ticket='',stamp=?").run(now);
    const batch=await Promise.all(Array.from({length:12},()=>gate()(req(),env)));
    assert.equal(batch.filter(x=>x.status===429).length,11);
    assert.equal(calls,1);
    db.close();db=open();
    await verify(await gate()(req(),env),429);
    Date.now=()=>now+1000;
    await verify(await gate()(req(),env),200);
    db.close();db=open();
    assert.equal(db.prepare('SELECT used FROM transit_budget').get().used,1);
    db.exec('UPDATE transit_budget SET used=NULL');
    await verify(await gate()(req(),env),503);
    assert.equal(calls,2);
    for(const status of [429,400,200,403,503]){
      Date.now=()=>now;
      db.prepare("UPDATE transit_budget SET used=0,bucket=?,stamp=?,circuit='idle',ticket=''").run(kst,now);
      const before=calls;
      const handle=gate(()=>status===429 ? new Response(fixture,{status}) :
        Response.json({code:-10,msg:fixture},{status}));
      await verify(await handle(req(),env),503);
      db.close();db=open();
      await verify(await gate()(req(),env),429);
      Date.now=()=>now+86400000;
      await verify(await gate()(req(),env),429);
      const saved=db.prepare('SELECT * FROM transit_budget').get();
      assert.equal(saved.used,1);
      assert.equal(saved.circuit,'blocked');
      assert.equal(saved.ticket,'');
      assert(!JSON.stringify(saved).includes(fixture));
      assert.equal(calls,before+1);
      console.log({status,attempts:calls-before,used:saved.used,circuit:saved.circuit});
    }
    // Fail the trip update after dispatch. Even a new instance sees pending.
    Date.now=()=>now;
    db.prepare("UPDATE transit_budget SET used=0,circuit='idle'").run();
    db.exec("CREATE TRIGGER deny_trip BEFORE UPDATE ON transit_budget WHEN NEW.circuit='blocked' BEGIN SELECT RAISE(ABORT,'fault'); END");
    const before=calls;
    await verify(await gate(()=>new Response(null,{status:429}))(req(),env),503);
    db.close();db=open();
    await verify(await gate()(req(),env),429);
    assert.equal(calls,before+1);
    assert.equal(db.prepare('SELECT circuit FROM transit_budget').get().circuit,'pending');
  }finally{db.close();rmSync(dir,{recursive:true,force:true})}
});

test('one unresolved attempt blocks overlap, stale finish, rollover and rollback',async()=>{
  let release,started;
  const ready=new Promise(r=>{started=r});
  const first=gate(()=>new Promise(r=>{release=r;started()}))(req(),env);
  await ready;
  const stub=namespace().getByName('transit-first-app-v1');
  const wrong=await stub.fetch(new Request('https://quota.invalid/finish',{
    method:'POST',headers:{'x-ticket':'stale'}}));
  assert.equal(wrong.status,503);
  for(const response of await Promise.all(Array.from({length:20},()=>gate()(req(),env))))
    await verify(response,429);
  release(Response.json({code:-10,msg:fixture}));
  await verify(await first,503);
  assert.equal(row.circuit,'blocked');
  Date.now=()=>now-1;
  await verify(await gate()(req(),env),503);
  Date.now=()=>now+86400000;
  await verify(await gate()(req(),env),429);
  assert.equal(calls,1);assert.equal(row.used,1);
});
test('only a real quota signal trips, not nested codes or message text',async()=>{
  for(const body of [{code:-100},{error:{code:-10}},{msg:'quota -10 '+fixture}])
    await verify(await gate(()=>Response.json(body,{status:400}))(req(),env),503);
  await verify(await gate()(req(),env),200);
  await verify(await gate(()=>new Response(null,{status:429}))(req(),env),503);
  await verify(await gate()(req(),env),429);
  assert.equal(calls,5);
});
test('unreadable response stays unresolved without inventing a quota verdict',async()=>{
  await verify(await gate(()=>new Response(fixture,{status:400}))(req(),env),503);
  await verify(await gate()(req(),env),429);
  assert.equal(row.circuit,'pending');assert.equal(calls,1);
});
