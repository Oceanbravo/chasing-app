import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {withStore} from './continuity.mjs';

test('history canonical comparison preserves supplied facts and rejects aliases', async () => {
  const dir = await mkdtemp('/tmp/history-')+'/store';
  const read = () => readFile(dir+'/current.json','utf8');
  let pin;
  async function commit(...rows) {
    const pair = ['{}', JSON.stringify({pendingReview:rows})];
    const args = pin ? ['--resume-private',dir,pin] : ['--init-private',dir];
    pin = (await withStore(args,async()=>({pair, report:{}}))).head;
    const stored = JSON.parse(await read());
    assert.deepEqual(stored.pair,pair);
    return stored.history.length;
  }
  async function reject(...rows) {
    const before = await read();
    await assert.rejects(commit(...rows),/CONTINUITY_BLOCKED/);
    assert.equal(await read(),before);
  }
  const id = 'démo';
  const a = {id, info:{title:'Café',items:[1,'2']}};
  const alt = {info:{items:[1,'2'],title:'Cafe\u0301'},id};
  assert.equal(await commit(a),1);
  assert.equal(await commit(alt),1);
  assert.equal(await commit({id,title:'New'}),2);
  await reject(a);
  await reject(alt);
  await reject({id,detail:{é:1,'e\u0301':2}});
  await reject({id},{id:id.normalize('NFD')});
  await reject({id:id.normalize('NFD')});
  let count = 2;
  for (const title of ['Cafe','CAFE','Ｃafe','Cafe ','Cafè'])
    assert.equal(await commit({id,title}),++count);
  for (const items of [['2',1],['1','2'],[1,2]])
    assert.equal(await commit({id,info:{title:'Café',items}}),++count);
  assert.equal(await commit({id,['__proto__']:{é:'x'}}),++count);
  assert.equal(await commit({id,['__proto__']:{'e\u0301':'x'}}),count);
});

test('v1 even with correct pin blocks before collection without changing bytes', async () => {
  const dir = await mkdtemp('/tmp/history-');
  const raw = JSON.stringify({version:1,history:['previous']});
  await writeFile(dir+'/current.json',raw,{mode:0o600});
  const result = spawnSync(process.execPath,['--import','./tools/real-intake/mock.mjs',
    'tools/real-intake/run.mjs','--resume-private',dir,createHash('sha256').update(raw).digest('hex')],
    {encoding:'utf8'});
  assert.equal(result.status,1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status,'CONTINUITY_BLOCKED');
  assert.deepEqual(report.sources,{});
  assert.equal(await readFile(dir+'/current.json','utf8'),raw);
});
