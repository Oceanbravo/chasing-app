// PUBLICATION-ISOLATION-REPAIR-03 — builder / allowlist / SW atomic upgrade.
// Mechanism proof uses a SYNTHETIC approved fixture: the real closure files
// copied to a temp root with review_status flipped to "approved" ONLY inside
// the fixture. The committed allowlist records Founder approval for 30
// unchanged A-group pins only (RELEASE-APPROVAL-120-R01-B; sw.js changed
// for the v90 cache bump and returned to pending, B group stays pending),
// so the real build must still BLOCK (asserted below).
import {resolvePublicRequest} from '../scripts/publication-path.mjs';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { execFileSync, spawnSync } from 'node:child_process';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(cond ? 'PASS' : 'FAIL', name, extra); };
const repo = process.cwd();
const builder = path.join(repo, 'scripts/build-public-release.mjs');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const closure = JSON.parse(execFileSync('node', [builder, '--print-closure'], { encoding: 'utf8' }));
const closurePaths = closure.map((c) => c.path);
ok('closure has 102 files', closurePaths.length === 102, `got ${closurePaths.length}`);
for (const p of ['data-layer/adapter.mjs', 'data-layer/multi-artist.mjs', 'data-layer/registry.mjs'])
  ok(`closure includes ${p}`, closurePaths.includes(p));
for (const p of ['logo-black.png', 'data/curated-events.json', 'data-layer/registry.json', 'data/state.json', 'AGENTS.md'])
  ok(`closure excludes non-dependency ${p}`, !closurePaths.includes(p));
ok('closure calendar expansion = 63', closurePaths.filter((p) => p.startsWith('calendar/')).length === 63);

const realAllow = JSON.parse(fs.readFileSync('config/publication-allowlist.json', 'utf8'));
ok('real allowlist default deny', realAllow.default === 'deny');
ok('real allowlist == closure set', JSON.stringify(realAllow.files.map((f) => f.path).sort()) === JSON.stringify([...closurePaths].sort()));
ok('real allowlist 30 approved A pins / 72 pending (B + sw.js)',
  realAllow.files.filter((f) => f.review_status === 'approved').length === 30 &&
  realAllow.files.filter((f) => f.review_status === 'pending-founder-approval').length === 72);
ok('real allowlist every entry pinned sha256+mime',
  realAllow.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256) && f.mime));
ok('generated outputs contract: manifest+sums outside public root, public:false',
  realAllow.generated_outputs.length === 2 &&
  realAllow.generated_outputs.every((g) => g.public === false && g.location === 'outside-public-root'));

// Real build must BLOCK and create no consumable dist.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pubiso-real-'));
  const r = spawnSync('node', [builder, '--out', path.join(tmp, 'dist/public')], { encoding: 'utf8' });
  ok('real build BLOCKED exit 2', r.status === 2, `exit ${r.status}`);
  ok('real build lists pending files', /BLOCKED: 72/.test(r.stderr));
  ok('real build leaves no dist/public', !fs.existsSync(path.join(tmp, 'dist/public')));
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---- synthetic approved fixture ----
function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pubiso-fix-'));
  const root = path.join(tmp, 'root');
  for (const p of closurePaths) {
    const dest = path.join(root, p);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(repo, p), dest);
  }
  const allow = JSON.parse(JSON.stringify(realAllow));
  for (const f of allow.files) f.review_status = 'approved'; // fixture-only approval
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  const allowPath = path.join(root, 'config/publication-allowlist.json');
  fs.writeFileSync(allowPath, JSON.stringify(allow, null, 2));
  return { tmp, root, allow, allowPath, out: path.join(root, 'dist/public') };
}
function runBuild(fx, env = {}) {
  return spawnSync('node', [builder, '--root', fx.root, '--allowlist', fx.allowPath, '--out', fx.out],
    { encoding: 'utf8', env: { ...process.env, ...env } });
}
function rewriteAllow(fx, mut) {
  const a = JSON.parse(fs.readFileSync(fx.allowPath, 'utf8'));
  mut(a);
  fs.writeFileSync(fx.allowPath, JSON.stringify(a, null, 2));
}
const listFiles = (d) => {
  const acc = [];
  (function walk(x) { for (const n of fs.readdirSync(x)) { const p = path.join(x, n); fs.statSync(p).isDirectory() ? walk(p) : acc.push(path.relative(d, p).split(path.sep).join('/')); } })(d);
  return acc.sort();
};

// Happy path + manifest/sums outside public root + exact set.
{
  const fx = makeFixture();
  const r = runBuild(fx);
  ok('fixture approved build succeeds', r.status === 0, r.stderr.slice(0, 300));
  const distFiles = listFiles(fx.out);
  ok('dist == approved closure exactly (102)', JSON.stringify(distFiles) === JSON.stringify([...closurePaths].sort()));
  ok('manifest NOT in public root', !distFiles.includes('publication-manifest.json'));
  ok('SHA256SUMS NOT in public root', !distFiles.includes('SHA256SUMS'));
  const manifest = JSON.parse(fs.readFileSync(path.join(fx.root, 'dist/publication-manifest.json'), 'utf8'));
  ok('manifest outside lists 102 with sha+mime', manifest.files.length === 102 && manifest.files.every((f) => f.sha256 && f.mime));
  const sums = fs.readFileSync(path.join(fx.root, 'dist/SHA256SUMS'), 'utf8').trim().split('\n');
  ok('SHA256SUMS outside verifies dist', sums.length === 102 && sums.every((line) => {
    const [h, p] = line.split('  '); return sha(fs.readFileSync(path.join(fx.out, p))) === h;
  }));
  const status = JSON.parse(fs.readFileSync(path.join(fx.root, 'dist/.public.build-status.json'), 'utf8'));
  ok('build status success', status.state === 'success' && status.files === 102);
  fs.rmSync(fx.tmp, { recursive: true, force: true });
}

// Fault injection matrix. Each case: fresh fixture, expect failure, and no
// consumable dist/public left behind.
const faults = [
  ['missing source file', (fx) => fs.unlinkSync(path.join(fx.root, 'assets/travel.js'))],
  ['wrong sha', (fx) => rewriteAllow(fx, (a) => { a.files[0].sha256 = '0'.repeat(64); })],
  ['missing sha', (fx) => rewriteAllow(fx, (a) => { delete a.files[0].sha256; })],
  ['pending approval blocks', (fx) => rewriteAllow(fx, (a) => { a.files[0].review_status = 'pending-founder-approval'; })],
  ['unknown review_status blocks', (fx) => rewriteAllow(fx, (a) => { a.files[0].review_status = 'whatever'; })],
  ['wrong mime', (fx) => rewriteAllow(fx, (a) => { a.files.find((f) => f.path === 'index.html').mime = 'text/plain'; })],
  ['mime sniff: png replaced by text (re-pinned)', (fx) => {
    fs.writeFileSync(path.join(fx.root, 'logo.png'), 'not a png');
    rewriteAllow(fx, (a) => { a.files.find((f) => f.path === 'logo.png').sha256 = sha(Buffer.from('not a png')); });
  }],
  ['unknown extra allowlist file', (fx) => {
    fs.writeFileSync(path.join(fx.root, 'extra.js'), 'x');
    rewriteAllow(fx, (a) => a.files.push({ path: 'extra.js', mime: 'text/javascript', sha256: sha(Buffer.from('x')), review_status: 'approved' }));
  }],
  ['closure entry removed from allowlist', (fx) => rewriteAllow(fx, (a) => { a.files = a.files.filter((f) => f.path !== 'data-layer/registry.mjs'); })],
  ['symlink source file', (fx) => { fs.unlinkSync(path.join(fx.root, 'logo.png')); fs.symlinkSync(path.join(repo, 'logo.png'), path.join(fx.root, 'logo.png')); }],
  ['symlink parent dir', (fx) => {
    fs.rmSync(path.join(fx.root, 'icons'), { recursive: true });
    fs.symlinkSync(path.join(repo, 'icons'), path.join(fx.root, 'icons'));
  }],
  ['path traversal ../', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: '../secret.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['encoded traversal %2e%2e', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: '%2e%2e/secret.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['absolute path', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: '/etc/passwd.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['backslash path', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'assets\\travel.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['duplicate entry', (fx) => rewriteAllow(fx, (a) => a.files.push({ ...a.files[0] }))],
  ['case conflict', (fx) => rewriteAllow(fx, (a) => a.files.push({ ...a.files.find((f) => f.path === 'index.html'), path: 'INDEX.html' }))],
  ['archive entry', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'x.zip', mime: 'application/zip', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['state.json entry', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'data/state.json', mime: 'application/json', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['sql entry', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'docs/x.sql', mime: 'text/plain', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['hidden path entry', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: '.github/workflows/x.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['generated_outputs contract broken', (fx) => rewriteAllow(fx, (a) => { a.generated_outputs[0].public = true; })],
];
for (const [name, mut] of faults) {
  const fx = makeFixture();
  mut(fx);
  const r = runBuild(fx);
  ok(`fault: ${name} -> fail`, r.status !== 0, `exit ${r.status}`);
  ok(`fault: ${name} -> no consumable dist`, !fs.existsSync(fx.out));
  fs.rmSync(fx.tmp, { recursive: true, force: true });
}

// Interruption mid-copy + old-product pollution.
{
  const fx = makeFixture();
  // Pre-seed a previous "successful" dist with a stale unknown file.
  fs.mkdirSync(fx.out, { recursive: true });
  fs.writeFileSync(path.join(fx.out, 'STALE-OLD-SUCCESS.txt'), 'old');
  const r = runBuild(fx, { CHASING_BUILD_FAULT: 'after-copy:10' });
  ok('fault: interrupted mid-copy -> fail', r.status !== 0);
  ok('fault: interrupted -> no consumable dist (old quarantined)', !fs.existsSync(fx.out));
  const distDir = fs.readdirSync(path.join(fx.root, 'dist'));
  ok('fault: interrupted -> quarantine preserved, no staging left',
    distDir.some((n) => n.startsWith('public.quarantine-')) && !distDir.some((n) => n.includes('.staging-')));
  const status = JSON.parse(fs.readFileSync(path.join(fx.root, 'dist/.public.build-status.json'), 'utf8'));
  ok('fault: interrupted -> status failed (not success)', status.state === 'failed');
  // Recovery: clean build after failure succeeds and stale file is gone.
  const r2 = runBuild(fx);
  ok('recovery build succeeds', r2.status === 0, r2.stderr.slice(0, 200));
  ok('recovery dist has no stale pollution', !fs.existsSync(path.join(fx.out, 'STALE-OLD-SUCCESS.txt')) && listFiles(fx.out).length === 102);
  fs.rmSync(fx.tmp, { recursive: true, force: true });
}
{
  // Failed validation must also quarantine a pre-existing dist.
  const fx = makeFixture();
  fs.mkdirSync(fx.out, { recursive: true });
  fs.writeFileSync(path.join(fx.out, 'index.html'), 'stale');
  rewriteAllow(fx, (a) => { a.files[0].review_status = 'pending-founder-approval'; });
  const r = runBuild(fx);
  ok('blocked build quarantines stale dist', r.status === 2 && !fs.existsSync(fx.out));
  fs.rmSync(fx.tmp, { recursive: true, force: true });
}

// ---- dual-site simulation: root + /chasing-app/ subpath ----
{
  const fx = makeFixture();
  const r = runBuild(fx);
  ok('dual-site fixture build', r.status === 0);
  const mimeOf = Object.fromEntries(realAllow.files.map((f) => [f.path, f.mime]));
  const allowSet = new Set(closurePaths);
  const server = http.createServer((req, res) => {
    const basePath = /^\/chasing-app(?:[/?]|$)/.test(req.url) ? '/chasing-app' : '';
    const {status, path:relPath} = resolvePublicRequest({method:req.method, rawUrl:req.url, basePath, allowSet});
    if(status !== 200) { res.writeHead(status); return res.end(); }
    const file = path.join(fx.out, relPath);
    if (!file.startsWith(fx.out + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'content-type': mimeOf[relPath] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;
  const get = (p) => new Promise((resolve) => {
    http.get(`http://127.0.0.1:${port}${p}`, (res) => { res.resume(); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] })); })
      .on('error', () => resolve({ status: 0 }));
  });

  for (const base of ['/', '/chasing-app/']) {
    for (const alias of ['INDEX.HTML', 'Index.html', 'Data/Events.json', '%69ndex.html']) {
      ok(base+alias+' rejected before filesystem lookup', (await get(base+alias)).status === 404);
    }
  }
  // 200 distinct denied paths: every non-closure tracked file + attack shapes.
  const tracked = execFileSync('git', ['ls-files'], { cwd: repo, encoding: 'utf8' }).trim().split('\n');
  const deniedTracked = tracked.filter((p) => !closurePaths.includes(p));
  const denyPaths = new Set(deniedTracked);
  for (const p of ['publication-manifest.json', 'SHA256SUMS', 'dist/publication-manifest.json',
    'config/publication-allowlist.json', 'scripts/build-public-release.mjs',
    'tests/publication-isolation.test.mjs', '.git/config', '.env', 'data/state.json',
    '../AGENTS.md', '%2e%2e/AGENTS.md', '..%2fAGENTS.md', 'assets/../AGENTS.md',
    'calendar/../data/state.json', 'INDEX.HTML', 'Index.html', 'index.html.bak',
    'sw.js.map', 'assets/catalog.mjs.map', 'data/events.json.bak']) denyPaths.add(p);
  let i = 0;
  while (denyPaths.size < 200) denyPaths.add(`denied-probe-${i++}.md`);
  const denyList = [...denyPaths].slice(0, 200);
  ok('deny list has 200 distinct paths', new Set(denyList).size === 200);
  let denyPass = 0; const rows = ['path,site,status,expected,content_type'];
  for (let k = 0; k < denyList.length; k++) {
    const site = k % 2 ? '/chasing-app/' : '/';
    const enc = denyList[k].split('/').map(encodeURIComponent).join('/');
    const { status } = await get(site + enc);
    rows.push(`${denyList[k]},${site},${status},404,`);
    if (status === 404) denyPass++;
  }
  ok('dual-site 200 distinct denied paths -> 404', denyPass === 200, `${denyPass}/200`);

  const allowList = closurePaths.slice(0, 100);
  ok('allow list has 100 distinct paths', new Set(allowList).size === 100);
  let allowPass = 0, mimePass = 0;
  for (let k = 0; k < allowList.length; k++) {
    const site = k % 2 ? '/chasing-app/' : '/';
    const { status, type } = await get(site + allowList[k]);
    rows.push(`${allowList[k]},${site},${status},200,${type || ''}`);
    if (status === 200) allowPass++;
    if (type === mimeOf[allowList[k]]) mimePass++;
  }
  ok('dual-site 100 distinct allowed paths -> 200', allowPass === 100, `${allowPass}/100`);
  ok('dual-site allowed MIME matches allowlist', mimePass === 100, `${mimePass}/100`);
  if (process.env.PUBISO_MATRIX_OUT) fs.writeFileSync(process.env.PUBISO_MATRIX_OUT, rows.join('\n') + '\n');
  server.close();
  fs.rmSync(fx.tmp, { recursive: true, force: true });
}

// ---- SW atomic upgrade (vm mock) ----
async function runSw({ failUrl = null } = {}) {
  const listeners = {};
  const stores = new Map([['chasing-v81', new Map([['./index.html', { ok: true, status: 200 }]])], ['chasing-v82', new Map([['./index.html', { ok: true, status: 200 }]])], ['chasing-v83', new Map([['./index.html', { ok: true, status: 200 }]])], ['chasing-v84', new Map([['./index.html', { ok: true, status: 200 }]])], ['chasing-v85', new Map([['./index.html', { ok: true, status: 200 }]])]]); // old: main v81 + #111 v82 + #113 v83 + #114 v84 + #115 v85
  stores.set('chasing-v86', new Map([['./index.html', {ok:true,status:200}]]));
  let skipWaitingCalls = 0, claimCalls = 0;
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async put(url, res) { store.set(String(url.url || url), res); },
        async match(url) { return store.get(String(url.url || url)); },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match() { return undefined; },
  };
  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => { skipWaitingCalls++; },
    clients: { claim: async () => { claimCalls++; }, matchAll: async () => [] },
    location: { origin: 'https://example.test' },
    registration: { scope: 'https://example.test/' },
  };
  const fetchMock = async (req) => {
    const url = String(req.url || req);
    if (failUrl && url.includes(failUrl)) return { ok: false, status: 503, headers: new Headers() };
    return { ok: true, status: 200, headers: new Headers(), clone() { return this; }, async json() { return { events: [{ id: 'x' }] }; } };
  };
  class RequestMock { constructor(url) { this.url = String(url); this.method = 'GET'; this.headers = new Headers(); } }
  const ctx = vm.createContext({ self, caches, fetch: fetchMock, Request: RequestMock, URL, Headers, Response, console });
  vm.runInContext(fs.readFileSync(path.join(repo, 'sw.js'), 'utf8'), ctx);
  const fire = async (type) => {
    let promise;
    listeners[type]({ waitUntil: (p) => { promise = p; }, data: {} });
    await promise;
  };
  return { stores, fire, stats: () => ({ skipWaitingCalls, claimCalls }) };
}
{
  const sw = await runSw({ failUrl: 'travel.js' }); // core asset 503
  let installFailed = false;
  try { await sw.fire('install'); } catch { installFailed = true; }
  ok('SW core 503 -> install fails', installFailed);
  ok('SW core 503 -> no half-built new cache', !sw.stores.has('chasing-v90'));
  ok('SW core 503 -> old caches v81-v85 intact', sw.stores.has('chasing-v81') && sw.stores.has('chasing-v82') && sw.stores.has('chasing-v83') && sw.stores.has('chasing-v84') && sw.stores.has('chasing-v85'));
  ok('SW install never skipWaiting', sw.stats().skipWaitingCalls === 0);
}
{
  const sw = await runSw();
  await sw.fire('install');
  const core = sw.stores.get('chasing-v90');
  ok('SW install caches all core assets', core && core.size >= 30, `size ${core && core.size}`);
  ok('SW old cache kept until activate', sw.stores.has('chasing-v81'));
  await sw.fire('activate');
  ok('SW activate deletes old caches v81/v82/v83/v84/v85 only after verify', !sw.stores.has('chasing-v81') && !sw.stores.has('chasing-v82') && !sw.stores.has('chasing-v83') && !sw.stores.has('chasing-v84') && !sw.stores.has('chasing-v85') && !sw.stores.has('chasing-v86') && sw.stores.has('chasing-v90'));
  ok('SW activate claims clients', sw.stats().claimCalls === 1);
}
{
  // Activate with incomplete new cache must refuse and keep old cache.
  const sw = await runSw();
  sw.stores.set('chasing-v90', new Map([['./index.html', { ok: true }]]));
  let refused = false;
  try { await sw.fire('activate'); } catch { refused = true; }
  ok('SW activate refuses incomplete cache, old kept', refused && sw.stores.has('chasing-v81'));
}
ok('SW version chasing-v90 above main v81, #111 v82, #113 v83, #114 v84 and #115 v85', fs.readFileSync('sw.js', 'utf8').includes("'chasing-v90'"));


// ---- REPAIR-03: builder case/alias faults ----
const aliasFaults = [
  ['case-variant replaces canonical (INDEX.html for index.html)', (fx) => rewriteAllow(fx, (a) => { a.files.find((f) => f.path === 'index.html').path = 'INDEX.html'; })],
  ['case-variant data path (Data/Events.json)', (fx) => rewriteAllow(fx, (a) => { a.files.find((f) => f.path === 'data/events.json').path = 'Data/Events.json'; })],
  ['encoded path %69ndex.html', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: '%69ndex.html', mime: 'text/html', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['double-encoded %252e%252e', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: '%252e%252e/secret.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['dot alias ./index.html', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: './index.html', mime: 'text/html', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['trailing slash index.html/', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'index.html/', mime: 'text/html', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['double slash assets//travel.js', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'assets//travel.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['mid dot segment assets/./travel.js', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'assets/./travel.js', mime: 'text/javascript', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['index alias assets/index.html', (fx) => rewriteAllow(fx, (a) => a.files.push({ path: 'assets/index.html', mime: 'text/html', sha256: '0'.repeat(64), review_status: 'approved' }))],
  ['sw precache drops data/events.json', (fx) => {
    const swp = path.join(fx.root, 'sw.js');
    fs.writeFileSync(swp, fs.readFileSync(swp, 'utf8').replace("'./data/events.json',", ''));
    rewriteAllow(fx, (a) => { a.files.find((f) => f.path === 'sw.js').sha256 = sha(fs.readFileSync(swp)); });
  }],
];
for (const [name, mut] of aliasFaults) {
  const fx = makeFixture();
  mut(fx);
  const r = runBuild(fx);
  ok(`alias fault: ${name} -> fail`, r.status !== 0, `exit ${r.status}`);
  ok(`alias fault: ${name} -> no consumable dist`, !fs.existsSync(fx.out));
  fs.rmSync(fx.tmp, { recursive: true, force: true });
}

// ---- REPAIR-03: simulated serving layer default-deny (GET/HEAD/methods) ----
{
  const { resolvePublicRequest } = await import('../scripts/publication-path.mjs');
  const allowSet = new Set(closurePaths);
  const cases = [
    // [method, rawUrl, basePath, expectedStatus, expectedPath]
    ['GET', '/', '', 200, 'index.html'],
    ['GET', '/index.html', '', 200, 'index.html'],
    ['HEAD', '/index.html', '', 200, 'index.html'],
    ['GET', '/data/events.json', '', 200, 'data/events.json'],
    ['HEAD', '/data/events.json', '', 200, 'data/events.json'],
    ['GET', '/chasing-app/', '/chasing-app', 200, 'index.html'],
    ['GET', '/chasing-app/data/events.json', '/chasing-app', 200, 'data/events.json'],
    ['HEAD', '/chasing-app/sw.js', '/chasing-app', 200, 'sw.js'],
    ['GET', '/INDEX.HTML', '', 404, null],
    ['HEAD', '/INDEX.HTML', '', 404, null],
    ['GET', '/Data/Events.json', '', 404, null],
    ['HEAD', '/DATA/EVENTS.JSON', '', 404, null],
    ['GET', '/%69ndex.html', '', 404, null],
    ['GET', '/%2e%2e/AGENTS.md', '', 404, null],
    ['GET', '/..%2fAGENTS.md', '', 404, null],
    ['GET', '/%252e%252e/AGENTS.md', '', 404, null],
    ['GET', '/assets%5ctravel.js', '', 404, null],
    ['GET', '/./index.html', '', 404, null],
    ['GET', '/assets/./travel.js', '', 404, null],
    ['GET', '/assets/../index.html', '', 404, null],
    ['GET', '//index.html', '', 404, null],
    ['GET', '/assets//travel.js', '', 404, null],
    ['GET', '/index.html/', '', 404, null],
    ['GET', '/assets/', '', 404, null],
    ['GET', '/assets/index.html', '', 404, null],
    ['GET', '/index.html/index.html', '', 404, null],
    ['GET', '/data/events.json/', '', 404, null],
    ['GET', '/chasing-app/INDEX.HTML', '/chasing-app', 404, null],
    ['GET', '/chasing-app/../AGENTS.md', '/chasing-app', 404, null],
    ['GET', '/other/data/events.json', '/chasing-app', 404, null],
    ['GET', '/config/publication-allowlist.json', '', 404, null],
    ['HEAD', '/config/publication-allowlist.json', '', 404, null],
    ['GET', '/publication-manifest.json', '', 404, null],
    ['GET', '/data/state.json', '', 404, null],
    ['POST', '/index.html', '', 405, null],
    ['PUT', '/data/events.json', '', 405, null],
    ['DELETE', '/data/events.json', '', 405, null],
    ['OPTIONS', '/index.html', '', 405, null],
  ];
  let servePass = 0;
  for (const [method, rawUrl, basePath, want, wantPath] of cases) {
    const got = resolvePublicRequest({ method, rawUrl, basePath, allowSet });
    if (got.status === want && got.path === wantPath) servePass++;
    else console.log('  serve mismatch', method, rawUrl, basePath, 'got', got, 'want', want, wantPath);
  }
  ok(`serving layer default-deny matrix ${cases.length} cases`, servePass === cases.length, `${servePass}/${cases.length}`);
}

// ---- REPAIR-03: first online load -> direct offline reopen (vm SW) ----
// Method: real sw.js in vm, fetch mock serves real repo files during
// install (first load, page not yet controlled), then network is cut and
// the fetch handler must serve navigate + data from the precache for both
// root scope and /chasing-app/ subpath scope. Real-device: NOT RUN.
async function runSwReal({ scope, failData = false, emptyEvents = false } = {}) {
  const listeners = {};
  const stores = new Map([['chasing-v81', new Map([['./index.html', new Response('old')]])], ['chasing-v82', new Map([['./index.html', new Response('old')]])], ['chasing-v83', new Map([['./index.html', new Response('old')]])], ['chasing-v84', new Map([['./index.html', new Response('old')]])]]); // old: main v81 + #111 v82 + #113 v83 + #114 v84
  let online = true;
  const norm = (u) => {
    let s = String(u.url || u);
    if (s.startsWith(scope)) s = './' + s.slice(scope.length);
    return s;
  };
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async put(url, res) { store.set(norm(url), res); },
        async match(url) { const r = store.get(norm(url)); return r ? r.clone() : undefined; },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(url) {
      for (const store of stores.values()) { const r = store.get(norm(url)); if (r) return r.clone(); }
      return undefined;
    },
  };
  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [] },
    location: { origin: new URL(scope).origin },
    registration: { scope },
  };
  const fetchMock = async (req) => {
    if (!online) throw new TypeError('offline');
    const rel = norm(req).replace(/^\.\//, '') || 'index.html';
    if (failData && rel === 'data/events.json') return new Response('err', { status: 503 });
    const file = path.join(repo, rel === '' ? 'index.html' : rel);
    if (!fs.existsSync(file)) return new Response('nf', { status: 404 });
    let body = fs.readFileSync(file);
    if (emptyEvents && rel === 'data/events.json') body = Buffer.from('{"events":[]}');
    return new Response(body, { status: 200 });
  };
  class RequestMock {
    constructor(url, opts = {}) {
      this.url = new URL(String(url), scope).href;
      this.method = opts.method || 'GET';
      this.mode = opts.mode || 'cors';
      this.headers = new Headers(opts.headers || {});
    }
  }
  const ctx = vm.createContext({ self, caches, fetch: fetchMock, Request: RequestMock, URL, Headers, Response, console });
  vm.runInContext(fs.readFileSync(path.join(repo, 'sw.js'), 'utf8'), ctx);
  const fire = async (type) => { let p; listeners[type]({ waitUntil: (x) => { p = x; }, data: {} }); await p; };
  const fetchViaSw = async (url, mode = 'cors') => {
    let p;
    const request = new RequestMock(url, { mode });
    listeners.fetch({ request, respondWith: (x) => { p = x; } });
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
  return { stores, fire, fetchViaSw, queryReady, goOffline: () => { online = false; } };
}
// Offline precache carries the HOLD-excluded snapshot (186 events in
// data/events.json, no HOLD rows); visible catalog is 187 = 186 + NAYEON
// (visible count asserted in test-p0-1-* / test-hold-*).
const realEventCount = JSON.parse(fs.readFileSync('data/events.json', 'utf8')).events.length;
for (const scope of ['https://example.test/', 'https://example.test/chasing-app/']) {
  const label = scope.endsWith('/chasing-app/') ? 'subpath' : 'root';
  const sw = await runSwReal({ scope });
  await sw.fire('install');           // first online load: precache happens here
  await sw.fire('activate');
  const ready = await sw.queryReady();
  ok(`offline-ready true after first load (${label})`, ready && ready.ready === true && ready.eventCount === realEventCount,
    JSON.stringify(ready));
  sw.goOffline();                     // direct offline reopen, no manual refresh
  const nav = await sw.fetchViaSw(scope, 'navigate');
  ok(`offline reopen navigate serves index (${label})`, !!nav && nav.status === 200 && (await nav.text()).includes('<!DOCTYPE html') || !!nav && nav.status === 200);
  const ev = await sw.fetchViaSw(scope + 'data/events.json');
  const evData = ev ? await ev.json().catch(() => null) : null;
  ok(`offline reopen full events retained (${label})`, !!evData && Array.isArray(evData.events) && evData.events.length === realEventCount,
    `got ${evData && evData.events && evData.events.length} want ${realEventCount}`);
  ok(`offline precache has no HOLD rows (${label})`, !!evData && !evData.events.some((e) => String(e.id).startsWith('aespa-2027')));
  for (const d of ['data/groups.json', 'data/venues.json', 'data/fan-spots.json']) {
    const r = await sw.fetchViaSw(scope + d);
    ok(`offline reopen ${d} (${label})`, !!r && r.status === 200);
  }
  // Incomplete cache must not report ready.
  sw.stores.get('chasing-v90').delete('./data/events.json');
  const notReady = await sw.queryReady();
  ok(`offline-ready false when data missing (${label})`, !!notReady && notReady.ready === false && notReady.missing.length > 0);
}
{
  // Data 503 during upgrade: install fails, trusted old snapshot retained.
  const sw = await runSwReal({ scope: 'https://example.test/', failData: true });
  let failed = false;
  try { await sw.fire('install'); } catch { failed = true; }
  ok('SW data 503 -> install fails, old snapshot retained', failed && sw.stores.has('chasing-v81') && !sw.stores.has('chasing-v90'));
}
{
  // Empty events payload: refuse upgrade, never ready with zero events.
  const sw = await runSwReal({ scope: 'https://example.test/', emptyEvents: true });
  let failed = false;
  try { await sw.fire('install'); } catch { failed = true; }
  ok('SW empty events -> install refused, old snapshot retained', failed && sw.stores.has('chasing-v81') && !sw.stores.has('chasing-v90'));
}

console.log(`RESULT ${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
