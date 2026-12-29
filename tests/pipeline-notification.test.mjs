import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deliveryId, notify} from '../scripts/notify-pending.mjs';
import {mockReceipts} from './support/mock-receipts.mjs';

const a = {id:'auto-x-1', title:'synthetic', star:'IVE', date:'2099-09-23'};
const b = {...a, id:'auto-x-2'};
const queue = (...rows) => ({pendingReview:structuredClone(rows.length ? rows : [a])});
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(),'receipt-test-'));
  t.after(() => rmSync(dir,{recursive:true, force:true}));
  return dir;
}

test('no adapter / obsolete webhook / unavailable store: HOLD, no transport and no forged receipt',async t=>{
  let count = 0;
  const state = queue();
  t.mock.method(globalThis,'fetch',async()=>{ count++; });
  for (const adapter of [undefined,'https://example.invalid',mockReceipts(join(temp(t),'missing'),()=>count++)]) {
    assert.equal(await notify(state,adapter),false);
    assert.deepEqual(state,queue());
  }
  assert.equal(count,0);
});

test('receipt survives lost projection: 1 -> 1 -> 1, including a new process view',async t=>{
  const dir=temp(t), state=queue(), counts=[];
  let n=0;
  for(const input of [state,state,queue()]) {
    await notify(input,mockReceipts(dir,async()=>{ n++; return 'confirmed'; }));
    assert.deepEqual(input.notifiedPendingIds,[a.id]);
    counts.push(n);
  }
  assert.deepEqual(counts,[1,1,1]);
  console.log('confirmed deliveries',counts);
  assert.deepEqual(readdirSync(dir),[deliveryId('pending',a)]);
});

test('reordered keys and overlapping batches cannot replay a confirmed revision',async t=>{
  const dir=temp(t), keys=[];
  const send=async ({key})=>{ keys.push(key); return 'confirmed'; };
  const reorder=Object.fromEntries(Object.entries(a).reverse());
  assert.equal(deliveryId('pending',reorder),deliveryId('pending',a));
  await notify(queue(a),mockReceipts(dir,send));
  await notify(queue(b,reorder),mockReceipts(dir,send));
  const revision={...a,date:'2099-09-24'};
  await notify(queue(revision),mockReceipts(dir,send));
  assert.deepEqual(keys,[a,b,revision].map(e=>deliveryId('pending',e)));
  assert.equal(new Set(keys).size,3);
});

test('confirmed transport but receipt write failed: UNKNOWN persists, unrelated item can progress',async t=>{
  const dir=temp(t), sent=[];
  const sender=async ({key})=>{ sent.push(key); return 'confirmed'; };
  const broken=mockReceipts(dir,sender);
  broken.confirm=async()=>{throw Error('synthetic I/O');};
  const first=queue();
  assert.equal(await notify(first,broken),false);
  assert.deepEqual(first,queue());
  const mixed=queue(a,b);
  await notify(mixed,mockReceipts(dir,sender));
  assert.deepEqual(mixed.notifiedPendingIds,[b.id]);
  assert.deepEqual(sent,[deliveryId('pending',a),deliveryId('pending',b)]);
  const file=join(dir,sent[0]);
  assert.equal(readFileSync(file,'utf8'),'');
  writeFileSync(file,'confirm');
  assert.equal(await notify(queue(),mockReceipts(dir,sender)),false);
  assert.equal(sent.length,2);
});

test('timeout after mock acceptance, HTTP 503 and malformed ack never cause blind retries',async t=>{
  for(const mode of ['timeout','503','bad']) {
    const dir=temp(t);
    let calls=0;
    const send=async ({signal})=>{
      calls++;
      assert.ok(signal instanceof AbortSignal);
      if(mode==='timeout') throw new DOMException('lost','TimeoutError');
      return mode==='503' ? new Response('',{status:503}) : 'ok';
    };
    for(let i=0;i<3;i++) {
      const state=queue();
      assert.equal(await notify(state,mockReceipts(dir,send)),false);
      assert.deepEqual(state,queue());
    }
    assert.equal(calls,1,mode);
  }
});

test('interrupted worker before/after transport leaves an exclusive claim on restart',async t=>{
  for (const after of [false,true]) {
    const dir=temp(t);
    const code = [
      "import {notify} from " + JSON.stringify(new URL('../scripts/notify-pending.mjs',import.meta.url)),
      "import {mockReceipts} from " + JSON.stringify(new URL('./support/mock-receipts.mjs',import.meta.url)),
      "import {writeFileSync} from 'node:fs'",
      "const store=mockReceipts(process.argv[1],async()=>{",
      "if("+after+") writeFileSync(process.argv[1]+'/accepted','one',{flag:'wx'}); process.exit(86)})",
      "await notify("+JSON.stringify(queue())+",store)",
    ].join(';\n');
    assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',code,dir]),{status:86});
    let replays=0;
    assert.equal(await notify(queue(),mockReceipts(dir,()=>replays++)),false);
    assert.equal(replays,0);
    assert.equal(readdirSync(dir).includes('accepted'),after);
  }
});

test('32 contenders with separate adapters share one claim, all projections recover',async t=>{
  const dir=temp(t);
  let n=0;
  const send=async()=>{ n++; await new Promise(done=>setTimeout(done,10)); return 'confirmed'; };
  const inputs=Array.from({length:32},()=>queue());
  await Promise.all(inputs.map(s=>notify(s,mockReceipts(dir,send))));
  await Promise.all(inputs.map(s=>notify(s,mockReceipts(dir,send))));
  assert.equal(n,1);
  assert.ok(inputs.every(s=>s.notifiedPendingIds.join()===a.id));
});

test('partial errors have independent receipts, no exposure of payload in store',async t=>{
  const dir=temp(t);
  const partial={star:'IVE',kind:'feed',error:'PRIVATE-MARKER'};
  const seed=()=>({...queue(),sources:{source:{partialErrors:[partial]}}});
  const keys=[];
  const send=async({key})=>{keys.push(key);return 'confirmed';};
  for (const input of [seed(),seed()]) {
    assert.equal(await notify(input,mockReceipts(dir,send)),true);
    assert.deepEqual(input.notifiedPartialErrorKeys,['IVE|feed|PRIVATE-MARKER']);
  }
  assert.equal(new Set(keys).size,2);
  assert.equal(keys.length,2);
  for (const name of readdirSync(dir)) {
    assert.match(name,/^[a-f0-9]{64}$/);
    assert.equal(readFileSync(join(dir,name),'utf8'),'confirmed\n');
  }
});

test('deadline wins over a hung transport, even if a late confirmation arrives',async t=>{
  const dir=temp(t);
  const controller=new AbortController();
  t.mock.method(AbortSignal,'timeout',ms=>{
    assert.equal(ms,15000);
    return controller.signal;
  });
  let late, calls=0;
  const send=()=>{
    calls++;
    queueMicrotask(()=>controller.abort());
    return new Promise(resolve=>{late=resolve;});
  };
  assert.equal(await notify(queue(),mockReceipts(dir,send)),false);
  late('confirmed');
  assert.equal(await notify(queue(),mockReceipts(dir,send)),false);
  assert.equal(calls,1);
});

test('two providers with one legacy partial key require review', async t=>{
  const partialErrors=[{star:'IVE',kind:'feed',error:'502'}];
  const state={sources:{a:{partialErrors},b:{partialErrors}}};
  let calls=0;
  assert.equal(await notify(state,mockReceipts(temp(t),()=>calls++)),false);
  assert.equal(calls,0);
  assert.equal(state.notifiedPartialErrorKeys,undefined);
});

test('mirrored failed-source alert and legacy fallback share one delivery identity',async t=>{
  const dir=temp(t);
  const failure={star:'provider',kind:'source-failed',error:'503'};
  const messages=[];
  for(const partialErrors of [[failure],[]]){
    const state={sources:{provider:{status:'failed',errors:['503'],partialErrors}}};
    const store=mockReceipts(dir,async({text})=>{ messages.push(text);return 'confirmed'; });
    assert.equal(await notify(state,store),true);
    assert.deepEqual(state.notifiedPartialErrorKeys,['provider|source-failed|503']);
  }
  assert.equal(messages.length,1);
  assert.match(messages[0],/source-failed/);
});
