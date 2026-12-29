// Read-only check of a frozen snapshot (default) or a live staging date (--today).
// Works in an exported tree. No Git writes, file repairs or provider calls.
import {readFileSync, readdirSync, lstatSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readPair} from './publish-events.mjs';
import {allSubscriptions, calendarBytes, shanghaiToday} from './generate-calendar-ics.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
function read(name) {
  const path = join(root, name);
  if (!lstatSync(path).isFile()) throw Error('INVALID_FILE');
  return readFileSync(path);
}

try {
  if (process.argv.length > 2 && (process.argv[2] !== '--today' || process.argv.length !== 3))
    throw Error('INVALID_OPTIONS');
  const raw = read('data/events.json'), meta = read('data/state.json');
  const {events, state} = readPair(raw, meta);
  const day = shanghaiToday(process.argv[2] ? new Date() : new Date(events.updatedAt));
  const names = new Set(readdirSync(join(root, 'calendar')));
  const subs = allSubscriptions();
  if (names.size !== 63 || subs.length !== 63) throw Error('CALENDAR_COUNT');
  const drift = [];
  for (const sub of subs) {
    const name = sub.slug + '.ics';
    if (!names.delete(name)) throw Error('CALENDAR_SET');
    const blob = read('calendar/' + name);
    const expected = calendarBytes(events, sub, day, blob.toString('utf8'));
    if (!blob.equals(Buffer.from(expected))) drift.push(name);
  }
  if (!raw.equals(read('data/events.json')) || !meta.equals(read('data/state.json'))) throw Error('STALE_PAIR');
  console.log(JSON.stringify({day,eventsSHA256:state.eventsSHA256,checked:subs.length,drift}));
  if (drift.length) process.exitCode = 1;
} catch (error) {
  console.error('STOP', error instanceof SyntaxError ? 'INVALID_JSON' : error.code || error.message);
  process.exitCode = 1;
}
