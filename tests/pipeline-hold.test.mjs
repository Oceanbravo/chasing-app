import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSnapshot} from '../scripts/pipeline-integrity.mjs';
import {partialErrorsOf} from '../scripts/notify-pending.mjs';

test('historical HOLD survives manual reintroduction', () => {
  for (const id of ['ive-sg-1223', 'ive-minive-hk-1204',
    'auto-berriz-cal-6b07a23690ffb213e402bf5d', 'auto-berriz-cal-6b18bbf102675887c25a518c']) {
    assert.throws(() => validateSnapshot([{id, star:'IVE', title:'fixture', date:'2027-03-01'}], 'INPUT'),
      /REVIEW_HISTORICAL_HOLD/);
  }
});

test('failed source remains visible once with or without a mirrored warning', () => {
  const source = { status:'failed', errors:['503'] };
  const state = { sources:{ mock:source } };
  const expected = [{source:'mock',star:'mock',kind:'source-failed',error:'503'}];
  assert.deepEqual(partialErrorsOf(state), expected);
  source.partialErrors = expected;
  assert.deepEqual(partialErrorsOf(state), expected);
});
