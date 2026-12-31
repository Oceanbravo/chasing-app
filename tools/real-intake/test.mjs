import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';

const cli = 'tools/real-intake/run.mjs';
const enable = '--collect-private';
function child(scenario, ...args) {
  return spawnSync(process.execPath, ['--import','./tools/real-intake/mock.mjs',cli,...args], {
    encoding:'utf8', env:{...process.env, SCENARIO:scenario}
  });
}
test('disabled by default, no external receipt or source arguments', () => {
  for (const args of [[], [enable, 'check.json'], [enable,'https://example.invalid']]) {
    const r = child('good', ...args);
    assert.equal(r.status,2);
    assert.equal(r.stderr,'DISABLED\n');
  }
});
for (const [scenario, expected] of Object.entries({
  known:'NO_PUBLIC_DELTA', good:'REVIEW', excluded:'ALL_EXCLUDED', empty:'ALL_EMPTY',
  failed:'ALL_FAILED', bad:'SOURCE_FAILURE', detail:'SOURCE_FAILURE',
  stale:'INVALID_EVIDENCE', tamper:'INVALID_EVIDENCE', missing:'INVALID_EVIDENCE', policy:'INVALID_EVIDENCE'
})) test(scenario + ' -> ' + expected, () => {
  const r = child(scenario, enable);
  assert.equal(r.stderr,'');
  assert(!r.stdout.includes('PRIVATE_SENTINEL'));
  const {dir, ...record} = JSON.parse(r.stdout);
  assert.match(dir,/^\/tmp\/chasing-intake-[a-zA-Z0-9]{6}$/);
  try {
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.deepEqual(JSON.parse(readFileSync(dir + '/check.json')),record);
    assert.equal(record.instrumented,true);
    assert.equal(record.publication,'BLOCKED');
    assert.equal(record.status,expected);
    assert.equal(Object.keys(record.sources).length,3);
    assert(Object.values(record.sources).every(s => s.checkedAt));
    console.log(scenario, r.status, JSON.stringify(record));
    if (['ALL_FAILED','SOURCE_FAILURE','INVALID_EVIDENCE'].includes(expected)) {
      assert.equal(r.status,1);
      assert(!record.receipt);
      return;
    }
    assert.equal(r.status,0);
    const receipt = record.receipt;
    assert.equal(receipt.rows,185);
    assert.equal(receipt.pending,scenario === 'good' ? 2 : 1);
    assert.equal(receipt.projection,'a39038ff8b652baaff7086509b3fe758ac9fe713675d24a7b06abaa8e241f0b7');
    const raw = ['events','state'].map(k => readFileSync(dir + '/data/' + k + '.json'));
    assert(!raw[0].includes('PRIVATE_SENTINEL'));
    assert.equal(raw[1].includes('PRIVATE_SENTINEL'),scenario === 'good');
    assert.deepEqual(receipt.staged,raw.map(b => createHash('sha256').update(b).digest('hex')));
    assert.equal(receipt.inputs.join() === receipt.staged.join(), expected.startsWith('ALL_'));
  } finally { rmSync(dir,{recursive:true}); }
});
