// PM11 offline-fallback HOLD boundary (SW v85, on PR #114 v84).
// Counterexamples: (1) install fed a rolled-back 189-event payload put the
// 4 HOLD rows into the new cache; (2) network 200 with the same payload
// returned and cached them. This test drives the real sw.js in a vm with
// the real repo precache files; the 189 payload is synthesized locally
// from the clean 185 snapshot plus the 4 HOLD source-layer records
// (data/hold/founder-hold-source.json, outside the publication closure).
// HOLD ids are read from that source layer and never printed or committed
// in this file. Maker self-test only; independent QA is separate.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(cond ? 'PASS' : 'FAIL', name, extra);
};

const clean = JSON.parse(fs.readFileSync(path.join(root, 'data/events.json'), 'utf8'));
const holdSource = JSON.parse(
  fs.readFileSync(path.join(root, 'data/hold/founder-hold-source.json'), 'utf8'));
const holdIds = holdSource.records.map((r) => r.eventId);
const rolledBack = {
  ...clean,
  events: [...clean.events, ...holdIds.map((id) => ({ id, title: 'HOLD-SYNTHETIC' }))],
};
ok('fixture: clean snapshot 185, rolled-back 189, 4 HOLD ids',
  clean.events.length === 185 && rolledBack.events.length === 189 && holdIds.length === 4);
const hasHold = (text) => holdIds.some((id) => text.includes(id)) || text.includes('HOLD-SYNTHETIC');

// Hash list in sw.js must mirror assets/founder-approved.mjs exactly.
{
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const guard = fs.readFileSync(path.join(root, 'assets/founder-approved.mjs'), 'utf8');
  const hashes = (t) => [...t.matchAll(/'([0-9a-f]{16})'/g)].map((m) => m[1]);
  ok('SW v85 above #114 v84', sw.includes("'chasing-v85'") && !sw.includes("'chasing-v84'"));
  ok('SW HOLD hash list mirrors founder-approved.mjs',
    JSON.stringify(hashes(sw)) === JSON.stringify(hashes(guard)),
    `${hashes(sw).length} hashes`);
  ok('SW contains no HOLD id', !hasHold(sw));
}

const SCOPE = 'https://example.test/chasing-app/';
function runSw({ overrides = {}, seed = {} } = {}) {
  const listeners = {};
  const stores = new Map(Object.entries(seed).map(([k, v]) => [k, new Map(Object.entries(v))]));
  let online = true, claimCalls = 0;
  const norm = (u) => {
    let s = String(u.url || u);
    if (s.startsWith(SCOPE)) s = './' + s.slice(SCOPE.length);
    return s;
  };
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async put(url, res) { store.set(norm(url), res); },
        async match(url) { const r = store.get(norm(url)); return r ? r.clone() : undefined; },
        async delete(url) { return store.delete(norm(url)); },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(url) {
      for (const store of stores.values()) {
        const r = store.get(norm(url));
        if (r) return r.clone();
      }
      return undefined;
    },
  };
  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => { claimCalls++; }, matchAll: async () => [] },
    location: { origin: new URL(SCOPE).origin },
    registration: { scope: SCOPE },
  };
  const fetchMock = async (req) => {
    if (!online) throw new TypeError('offline');
    const rel = norm(req).replace(/^\.\//, '') || 'index.html';
    if (Object.hasOwn(overrides, rel)) {
      const o = overrides[rel];
      return new Response(o.body, { status: o.status || 200, headers: o.headers || {} });
    }
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) return new Response('nf', { status: 404 });
    return new Response(fs.readFileSync(file), { status: 200 });
  };
  class RequestMock {
    constructor(url, opts = {}) {
      this.url = new URL(String(url), SCOPE).href;
      this.method = opts.method || 'GET';
      this.mode = opts.mode || 'cors';
      this.headers = new Headers(opts.headers || {});
    }
  }
  const ctx = vm.createContext({
    self, caches, fetch: fetchMock, Request: RequestMock, URL, Headers, Response, console,
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), ctx);
  const fire = async (type) => {
    let p;
    listeners[type]({ waitUntil: (x) => { p = x; }, data: {} });
    await p;
  };
  const fetchViaSw = async (url, mode = 'cors') => {
    let p;
    listeners.fetch({ request: new RequestMock(url, { mode }), respondWith: (x) => { p = x; } });
    return p ? await p : null;
  };
  const queryReady = async () => {
    let msg = null, p;
    listeners.message({
      data: { type: 'CHASING_OFFLINE_READY_QUERY' },
      ports: [{ postMessage: (m) => { msg = m; } }],
      waitUntil: (x) => { p = x; },
    });
    await p;
    return msg;
  };
  const cachedText = async (cacheName, key) => {
    const r = stores.get(cacheName)?.get(key);
    return r ? await r.clone().text() : null;
  };
  return {
    stores, fire, fetchViaSw, queryReady, cachedText,
    goOffline: () => { online = false; },
    setOverride: (rel, o) => { overrides[rel] = o; },
    claims: () => claimCalls,
  };
}
const json = (obj) => ({ body: JSON.stringify(obj), headers: { 'content-type': 'application/json' } });

// PM11 counterexample 1: install fed the rolled-back 189 payload.
{
  const sw = runSw({
    overrides: { 'data/events.json': json(rolledBack) },
    seed: { 'chasing-v84': { './index.html': new Response('old-v84') } },
  });
  await sw.fire('install');
  const cached = await sw.cachedText('chasing-v85', './data/events.json');
  const data = JSON.parse(cached);
  ok('PM11-1 install 189 -> v85 cache holds clean 185 only',
    data.events.length === 185 && !hasHold(cached));
  await sw.fire('activate');
  ok('PM11-1 activate deletes old v84 after verify',
    !sw.stores.has('chasing-v84') && sw.stores.has('chasing-v85') && sw.claims() === 1);
  const ready = await sw.queryReady();
  ok('PM11-1 offline-ready true with clean 185',
    ready.ready === true && ready.eventCount === 185 && ready.cache === 'chasing-v85');
}

// PM11 counterexample 2: installed clean, then network 200 returns 189.
{
  const sw = runSw();
  await sw.fire('install');
  await sw.fire('activate');
  sw.setOverride('data/events.json', json(rolledBack));
  const res = await sw.fetchViaSw(SCOPE + 'data/events.json');
  const text = await res.text();
  const data = JSON.parse(text);
  ok('PM11-2 network 189 -> visitor response clean 185, quarantined=4',
    res.status === 200 && data.events.length === 185 && !hasHold(text)
    && res.headers.get('X-Chasing-Hold-Quarantined') === '4');
  const cached = await sw.cachedText('chasing-v85', './data/events.json');
  ok('PM11-2 network 189 -> v85 cache clean 185 only',
    JSON.parse(cached).events.length === 185 && !hasHold(cached));
  // Offline reopen still serves the clean snapshot with stale marking.
  sw.goOffline();
  const off = await sw.fetchViaSw(SCOPE + 'data/events.json');
  const offData = JSON.parse(await off.text());
  ok('PM11-2 offline fallback serves clean 185 stale',
    offData.events.length === 185 && off.headers.get('X-Chasing-Stale') === '1');
}

// Non-events rollback payloads: whole-payload quarantine, stale clean kept.
{
  const sw = runSw();
  await sw.fire('install');
  await sw.fire('activate');
  const cleanVenues = await sw.cachedText('chasing-v85', './data/venues.json');
  sw.setOverride('data/venues.json', { body: cleanVenues + holdIds[0] });
  const res = await sw.fetchViaSw(SCOPE + 'data/venues.json');
  const text = await res.text();
  ok('venues rollback -> stale clean venues, no HOLD in response',
    res.status === 200 && text === cleanVenues && !hasHold(text)
    && res.headers.get('X-Chasing-Stale') === '1');
  ok('venues rollback -> cache unchanged clean',
    (await sw.cachedText('chasing-v85', './data/venues.json')) === cleanVenues);

  const cleanIndex = await sw.cachedText('chasing-v85', './index.html');
  sw.setOverride('index.html', { body: cleanIndex + holdIds[1] });
  const nav = await sw.fetchViaSw(SCOPE, 'navigate');
  const navText = await nav.text();
  ok('index rollback -> clean cached index, no HOLD in response',
    nav.status === 200 && navText === cleanIndex && !hasHold(navText));

  // Residual HOLD identity outside event rows rejects the whole payload.
  sw.setOverride('data/events.json', json({ ...clean, source: holdIds[2] }));
  const ev = await sw.fetchViaSw(SCOPE + 'data/events.json');
  const evText = await ev.text();
  ok('events residual HOLD token -> stale clean 185, no HOLD in response',
    JSON.parse(evText).events.length === 185 && !hasHold(evText)
    && ev.headers.get('X-Chasing-Stale') === '1');
}

// Network-only founder-approved rollback: quarantined 503, never cached.
{
  const sw = runSw();
  await sw.fire('install');
  await sw.fire('activate');
  sw.setOverride('data/founder-approved.json',
    json({ events: [{ eventId: holdIds[0] }] }));
  const res = await sw.fetchViaSw(SCOPE + 'data/founder-approved.json');
  const text = await res.text();
  ok('founder-approved rollback -> 503 quarantine, no HOLD in response',
    res.status === 503 && !hasHold(text)
    && res.headers.get('X-Chasing-Hold-Quarantined') === '1');
  ok('founder-approved never enters v85 cache',
    !sw.stores.get('chasing-v85').has('./data/founder-approved.json'));
}

// Static ICS rollback: quarantined 503, never cached or returned.
{
  const sw = runSw();
  await sw.fire('install');
  await sw.fire('activate');
  sw.setOverride('calendar/all.ics',
    { body: `BEGIN:VCALENDAR\r\nUID:${holdIds[3]}@chasing\r\nEND:VCALENDAR\r\n` });
  const res = await sw.fetchViaSw(SCOPE + 'calendar/all.ics');
  const text = await res.text();
  ok('ICS rollback -> 503 quarantine, no HOLD UID in response',
    res.status === 503 && !hasHold(text));
  ok('ICS rollback -> not written to v85 cache',
    ![...sw.stores.get('chasing-v85').keys()].some((k) => k.includes('all.ics')));
}

// Poisoned cache reads self-heal (events) or purge (other payloads).
{
  const sw = runSw();
  await sw.fire('install');
  await sw.fire('activate');
  sw.stores.get('chasing-v85').set('./data/events.json',
    new Response(JSON.stringify(rolledBack), { headers: { 'content-type': 'application/json' } }));
  sw.goOffline();
  const res = await sw.fetchViaSw(SCOPE + 'data/events.json');
  const text = await res.text();
  ok('poisoned cached events -> offline fallback clean 185 stale',
    JSON.parse(text).events.length === 185 && !hasHold(text)
    && res.headers.get('X-Chasing-Stale') === '1');
  const cached = await sw.cachedText('chasing-v85', './data/events.json');
  ok('poisoned cached events -> cache self-healed to clean 185',
    JSON.parse(cached).events.length === 185 && !hasHold(cached));

  const venues = await sw.cachedText('chasing-v85', './data/venues.json');
  sw.stores.get('chasing-v85').set('./data/venues.json', new Response(venues + holdIds[0]));
  const vres = await sw.fetchViaSw(SCOPE + 'data/venues.json');
  ok('poisoned cached venues offline -> 503 hint, entry purged, no HOLD',
    vres.status === 503 && !hasHold(await vres.text())
    && !sw.stores.get('chasing-v85').has('./data/venues.json'));
  const ready = await sw.queryReady();
  ok('offline-ready false after poisoned venues purge', ready.ready === false);
}

// Install failure boundary: poisoned non-events payload, old SW retained;
// fresh install with no old cache leaves no half-built v85 cache.
for (const seedOld of [true, false]) {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = runSw({
    overrides: { 'index.html': { body: index + holdIds[0] } },
    seed: seedOld ? { 'chasing-v84': { './index.html': new Response('old-v84') } } : {},
  });
  let failed = false;
  try { await sw.fire('install'); } catch { failed = true; }
  ok(`install poisoned index fails, no v85 cache (old=${seedOld})`,
    failed && !sw.stores.has('chasing-v85')
    && (seedOld ? sw.stores.has('chasing-v84') : true));
}
// Events payload that is only HOLD rows refuses install, old retained.
{
  const sw = runSw({
    overrides: { 'data/events.json': json({ events: holdIds.map((id) => ({ id })) }) },
    seed: { 'chasing-v84': { './index.html': new Response('old-v84') } },
  });
  let failed = false;
  try { await sw.fire('install'); } catch { failed = true; }
  ok('install HOLD-only events refused, old v84 retained',
    failed && !sw.stores.has('chasing-v85') && sw.stores.has('chasing-v84'));
}

// Activate boundary: poisoned non-events entry deletes new cache and
// keeps old; poisoned events entry self-heals and activates clean.
{
  const sw = runSw({ seed: { 'chasing-v84': { './index.html': new Response('old-v84') } } });
  await sw.fire('install');
  const venues = await sw.cachedText('chasing-v85', './data/venues.json');
  sw.stores.get('chasing-v85').set('./data/venues.json', new Response(venues + holdIds[0]));
  let refused = false;
  try { await sw.fire('activate'); } catch { refused = true; }
  ok('activate poisoned venues refused, v85 deleted, old v84 kept, no claim',
    refused && !sw.stores.has('chasing-v85') && sw.stores.has('chasing-v84')
    && sw.claims() === 0);
}
{
  const sw = runSw({ seed: { 'chasing-v84': { './index.html': new Response('old-v84') } } });
  await sw.fire('install');
  sw.stores.get('chasing-v85').set('./data/events.json',
    new Response(JSON.stringify(rolledBack), { headers: { 'content-type': 'application/json' } }));
  await sw.fire('activate');
  const cached = await sw.cachedText('chasing-v85', './data/events.json');
  ok('activate poisoned events self-heals to 185, old deleted, claimed',
    JSON.parse(cached).events.length === 185 && !hasHold(cached)
    && !sw.stores.has('chasing-v84') && sw.claims() === 1);
}

// Clean regression: real precache install + offline reopen unchanged.
{
  const sw = runSw();
  await sw.fire('install');
  await sw.fire('activate');
  const ready = await sw.queryReady();
  sw.goOffline();
  const nav = await sw.fetchViaSw(SCOPE, 'navigate');
  const ev = await sw.fetchViaSw(SCOPE + 'data/events.json');
  const data = JSON.parse(await ev.text());
  ok('clean install/offline regression: ready 185, navigate 200, events 185',
    ready.ready === true && ready.eventCount === 185
    && nav.status === 200 && data.events.length === 185);
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
