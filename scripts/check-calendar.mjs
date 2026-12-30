// Check the current Shanghai day by default. --as-of=YYYY-MM-DD reproduces
// an archived build without assuming its collection time was its build date.
// Works in an exported tree. No Git writes, file repairs or provider calls.
import {readFileSync, readdirSync, lstatSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {trustedRows} from './fetch-events.mjs';
import {readPair} from './publish-events.mjs';
import {checkQueueForGit,realDate} from './pipeline-integrity.mjs';
import {allSubscriptions, calendarBytes, calendarSnapshot, shanghaiToday} from './generate-calendar-ics.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
function read(name) {
  const path = join(root, name);
  if (!lstatSync(path).isFile()) throw Error('INVALID_FILE');
  return readFileSync(path);
}

try {
  const arg = process.argv[2] ?? '--today';
  const fixed = arg.match(/^--as-of=(\d{4}-\d{2}-\d{2})$/)?.[1];
  if (process.argv.length > 3 || (arg !== '--today' && !realDate(fixed))) throw Error('INVALID_OPTIONS');
  const raw = read('data/events.json'), meta = read('data/state.json');
  const {events, state} = readPair(raw, meta);
  const manual = read('data/curated-events.json');
  const expectedRows = trustedRows(events.events, JSON.parse(manual).events);
  if (!isDeepStrictEqual(events.events, expectedRows)) throw Error('CURATED_DRIFT');
  const signed = read('data/founder-approved.json');
  const view = calendarSnapshot(events, JSON.parse(signed));
  checkQueueForGit(state.pendingReview ?? []);
  const day = fixed ?? shanghaiToday();
  const names = new Set(readdirSync(join(root, 'calendar')));
  const subs = allSubscriptions();
  if (names.size !== 63 || subs.length !== 63) throw Error('CALENDAR_COUNT');
  const drift = [];
  for (const sub of subs) {
    const name = sub.slug + '.ics';
    if (!names.delete(name)) throw Error('CALENDAR_SET');
    const blob = read('calendar/' + name);
    const expected = calendarBytes(view, sub, day, blob.toString('utf8'));
    if (!blob.equals(Buffer.from(expected))) drift.push(name);
  }
  if (!raw.equals(read('data/events.json')) || !meta.equals(read('data/state.json')) ||
      !signed.equals(read('data/founder-approved.json')) ||
      !manual.equals(read('data/curated-events.json'))) throw Error('STALE_PAIR');
  console.log(JSON.stringify({day,eventsSHA256:state.eventsSHA256,visible:view.events.length,checked:subs.length,drift}));
  if (drift.length) process.exitCode = 1;
} catch (error) {
  console.error('STOP', error instanceof SyntaxError ? 'INVALID_JSON' : error.code || error.message);
  process.exitCode = 1;
}
