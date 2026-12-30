// R02 P0-1: first online visit sees 186, close page, direct offline
// reopen (no online refresh) must still read 186 — root and subpath.
// Root cause on #115: first successful saveDatabase() wrote chasing-db
// without chasing-db-ver (first load has no local DB), so the offline
// reopen stale-version check discarded all rows (186 -> 0).
// This test extracts the real DB persistence functions from index.html
// and drives them in a vm with a fresh localStorage per scope.
import {publicationBlock} from '../data-layer/adapter.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { isHoldEventId, purgePollutedCaches } from '../assets/founder-approved.mjs';
import { loadHoldSource } from './hold-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0, skip = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(cond ? 'PASS' : 'FAIL', name, extra);
};

const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const start = index.indexOf("const DB_KEY = 'chasing-db';");
const end = index.indexOf('/* ---------- 離線提示與快取時間');
if (start < 0 || end < 0) { console.log('FAIL DB section not found'); process.exit(1); }
const dbCode = index.slice(start, end);

// Visible 186 = 185 public snapshot + 1 founder-approved legacy row.
const snapshot = JSON.parse(fs.readFileSync(path.join(root, 'data/events.json'), 'utf8'));
const approved = JSON.parse(fs.readFileSync(path.join(root, 'data/founder-approved.json'), 'utf8'));
const visible186 = [...snapshot.events, approved.events[0].legacy];
ok('fixture visible catalog is 186 (185 + 1 NAYEON)', visible186.length === 186);

function makePage(storage) {
  const ctx = vm.createContext({
    localStorage: storage,
    ChasingDatabase: { stars: [], events: [] },
    state: { dbCorruptLocked: false },
    toast: () => {},
    isHoldEventId,
    REMOVED_EVENT_IDS: new Set(),
    EVENT_ID_MIGRATIONS: {},
    validScheduleItem: (e) => !!e && typeof e.id === 'string',
    window: { chasingCachedRowAllowed: row => !!row && !publicationBlock(row), ChasingHold: { isHoldEventId } },
    console,
  });
  vm.runInContext(dbCode, ctx);
  return ctx;
}
function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

for (const scope of ['root /', 'subpath /chasing-app/']) {
  const storage = makeStorage();
  // First visit: no local DB at all.
  const first = makePage(storage);
  const loadedFirst = vm.runInContext('loadDatabase()', first);
  ok(`${scope} first visit: no local DB, loadDatabase false, no version yet`,
    loadedFirst === false && storage.getItem('chasing-db-ver') === null);
  // First online success: catalog commit + saveDatabase (186 rows).
  first.ChasingDatabase.events = visible186;
  storage.setItem('chasing-approved-catalog-v3', JSON.stringify(visible186));
  const saved = vm.runInContext('saveDatabase()', first);
  ok(`${scope} first success writes DB and version together`,
    saved === true && storage.getItem('chasing-db-ver') !== null
    && JSON.parse(storage.getItem('chasing-db')).events.length === 186);
  // Close page, direct offline reopen: fresh page, same storage, no fetch.
  const reopened = makePage(storage);
  const loaded = vm.runInContext('loadDatabase()', reopened);
  ok(`${scope} offline reopen reads back 186 (not 0)`,
    loaded === true && reopened.ChasingDatabase.events.length === 186,
    `got ${reopened.ChasingDatabase.events.length}`);
  ok(`${scope} offline reopen rows match approved catalog exactly`,
    JSON.stringify(reopened.ChasingDatabase.events)
      === storage.getItem('chasing-approved-catalog-v3'));
  ok(`${scope} offline reopen includes NAYEON row`,
    reopened.ChasingDatabase.events.some((e) => e.id === approved.events[0].legacy.id));
}

// Legacy broken state from #115 (DB without version) is still discarded
// rather than trusted — the fix is writing the version, not trusting
// unversioned rows.
{
  const storage = makeStorage();
  storage.setItem('chasing-db', JSON.stringify({ stars: [], events: visible186 }));
  const page = makePage(storage);
  vm.runInContext('loadDatabase()', page);
  ok('unversioned legacy DB still not trusted (fail-closed retained)',
    page.ChasingDatabase.events.length === 0);
}

// Page-side cache purge (founder module): preset old sign-off in Cache
// Storage is deleted/backfilled clean on page load, events healed.
const holdSource = loadHoldSource();
if (!holdSource) {
  skip++;
  console.log('SKIP page purge 原文用例（未設 CHASING_HOLD_SOURCE 私有 fixture）');
} else {
  const oldApproved = {
    events: [...holdSource.records.map((r) => r.founderApprovedRecord), ...approved.events],
  };
  const rolledBack = {
    ...snapshot,
    events: [...snapshot.events, ...holdSource.records.map((r) => r.publishedSnapshotRecord)],
  };
  const stores = new Map([['preset', new Map([
    ['https://example.test/chasing-app/data/founder-approved.json',
      new Response(JSON.stringify(oldApproved), { headers: { 'content-type': 'application/json' } })],
    ['https://example.test/chasing-app/data/events.json',
      new Response(JSON.stringify(rolledBack), { headers: { 'content-type': 'application/json' } })],
  ])]]);
  const cachesMock = {
    async keys() { return [...stores.keys()]; },
    async open(name) {
      const store = stores.get(name);
      return {
        async keys() { return [...store.keys()].map((url) => ({ url })); },
        async match(key) { const r = store.get(key.url || key); return r ? r.clone() : undefined; },
        async put(key, res) { store.set(key.url || key, res); },
        async delete(key) { return store.delete(key.url || key); },
      };
    },
  };
  const fetchMock = async (url) => {
    if (String(url).endsWith('/data/founder-approved.json')) {
      return new Response(JSON.stringify(approved), { headers: { 'content-type': 'application/json' } });
    }
    return new Response('nf', { status: 404 });
  };
  const result = await purgePollutedCaches(
    cachesMock, fetchMock, 'https://example.test/chasing-app/');
  const fa = JSON.parse(await stores.get('preset')
    .get('https://example.test/chasing-app/data/founder-approved.json').clone().text());
  const ev = JSON.parse(await stores.get('preset')
    .get('https://example.test/chasing-app/data/events.json').clone().text());
  ok('page purge: preset sign-off backfilled clean 1, events healed 185',
    fa.events.length === 1 && ev.events.length === 185
    && result.purged === 1 && result.backfilled === 1 && result.healed === 1,
    JSON.stringify(result));
}

console.log(`\n${pass} PASS / ${fail} FAIL / ${skip} SKIP`);
process.exit(fail ? 1 : 0);
