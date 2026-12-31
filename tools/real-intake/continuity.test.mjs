import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, readFile, writeFile, stat, unlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

test('private CLI continuity across fresh processes', {timeout:60000}, async () => {
  const base = await mkdtemp('/tmp/continuity-test-');
  const dir = base+'/store', file = dir+'/current.json', signal = base+'/signal';
  const read = () => readFile(file,'utf8');
  const hash = b => createHash('sha256').update(b).digest('hex');
  let step = 0;
  async function call(pin, scenario='empty', fault='', expected=0, clock=++step) {
    const args = pin ? ['--resume-private',dir,pin] : ['--init-private',dir];
    const r = await promisify(execFile)(process.execPath,
      ['--import','./tools/real-intake/fault.mjs','tools/real-intake/run.mjs',...args],
      {timeout:15000,env:{...process.env,STEP:String(clock),SIGNAL:signal,FAULT:fault,SCENARIO:scenario}})
      .catch(e=>e);
    assert.equal(r.signal || r.code || 0,expected);
    if (r.signal) { console.log(fault,r.signal); return; }
    assert.equal(r.stderr,'');
    assert(!/PRIVATE_SENTINEL|REVISED_PRIVATE/.test(r.stdout));
    const out = JSON.parse(r.stdout);
    console.log(clock,scenario,fault,expected,out.status,out.commit?.generation,out.receipt?.pending);
    assert.equal(out.publication,'BLOCKED');
    if (expected) {
      assert(!out.receipt && !out.commit);
      assert.equal(out.status,scenario==='failed'?'ALL_FAILED':'CONTINUITY_BLOCKED');
      if (scenario!=='failed' && scenario!=='good') assert.deepEqual(out.sources,{});
      return;
    }
    assert.equal(out.commit.head,hash(await read()));
    assert.equal(JSON.parse(await read()).parent,pin??null);
    if (pin) assert.equal(out.receipt.rows,185);
    return out.commit.head;
  }
  const inRepo = await promisify(execFile)(process.execPath,
    ['--import','./tools/real-intake/fault.mjs','tools/real-intake/run.mjs',
      '--init-private',process.cwd()+'/private-rejected'],{env:{...process.env,STEP:'1'}}).catch(e=>e);
  assert.equal(inRepo.code,1);
  assert.equal(JSON.parse(inRepo.stdout).status,'CONTINUITY_BLOCKED');
  const zero = await call();
  const baseline = await read();
  await call(null,'empty','',1);
  const one = await call(zero,'good');
  const first = await read();
  assert.equal(JSON.parse(first).report.receipt.pending,2);
  await call(zero,'empty','',1);
  await call(one,'empty','',1,1);
  await call(one,'failed','',1);
  await call(one,'empty','before','SIGKILL');
  assert.equal(await read(),first);
  const running = call(one,'empty','hold');
  for (let i=0;i<200 && !await stat(signal).catch(()=>null);i++) await wait(25);
  try { await stat(signal); await call(one,'empty','',1); }
  finally { await writeFile(signal+'.go','ok'); }
  const two = await running;
  assert.equal(JSON.parse(await read()).report.receipt.pending,2);
  await call(two,'good','after','SIGKILL');
  const recovered = JSON.parse(await read());
  assert.equal(recovered.generation,3);
  assert.equal(recovered.parent,two);
  await call(two,'empty','',1);
  const three = hash(await read()); // controlled test recovery after inspection
  const four = await call(three,'good','revision');
  assert((await read()).includes('REVISED_PRIVATE'));
  await call(four,'good','',1);
  assert.equal(hash(await read()),four);
  for (const data of [baseline, 'broken']) {
    await writeFile(file,data);
    await call(four,'empty','',1);
  }
  await unlink(file);
  await call(four,'empty','',1);
});
