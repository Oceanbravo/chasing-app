#!/usr/bin/env node
// PUBLICATION-ISOLATION-REPAIR-03 — default-deny, transactional public builder.
//
// Contract (fail-closed at every step):
//  * The public set is EXACTLY the runtime dependency closure derived from
//    index.html / manifest.webmanifest / sw.js, recursing through JS imports,
//    dynamic imports, new URL(..., import.meta.url), local fetch() literals,
//    CSS url() and the calendar subscription slug expansion. The allowlist
//    must equal that closure: a missing dependency or an extra (unknown /
//    non-dependency) file both abort the build.
//  * Every allowlist entry pins sha256 + mime + review_status. Only
//    review_status === "approved" may be published. "pending-founder-approval"
//    (or anything else) BLOCKS the build with a named list; it is never
//    silently included or silently dropped. Missing/mismatched sha, wrong
//    mime (extension table + content sniff), symlink (file or any parent
//    component), traversal / encoded / absolute / backslash paths, duplicates,
//    case conflicts, archives, hidden segments, state.json and server-side
//    file types all abort.
//  * Transactional output: files are copied to a unique staging directory
//    next to the target, fully verified there (exact set + hashes), and activated
//    with their checksums by one atomic directory-link replacement. Caught
//    errors quarantine the old output. After abrupt termination, consumers
//    must check the build ID and success status before taking a snapshot.
//    Only the private output parent uses links. A status file outside
//    the public root records building/blocked/failed/success + build id.
//  * publication-manifest.json and SHA256SUMS are generated OUTSIDE the
//    public root (siblings of dist/public) per the allowlist
//    generated_outputs contract (public:false). They are never extra public
//    files. The manifest is deterministic (sorted, no timestamp).
//
// Usage:
//   node scripts/build-public-release.mjs [--root DIR] [--allowlist FILE]
//        [--out DIR] [--print-closure] [--update-pins]
//   --update-pins  re-pin sha256/mime from disk; entries whose hash changed
//                  (or are new) are reset to pending-founder-approval.
//                  Approved status is only preserved for unchanged hashes.
// Exit codes: 0 success, 2 BLOCKED (pending approval), 1 failure.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonicalAllowlistPathError } from './publication-path.mjs';
import { isHoldEventId, textHasHoldContent } from '../assets/founder-approved.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const root = path.resolve(opt('--root', process.cwd()));
const allowlistPath = path.resolve(opt('--allowlist', path.join(root, 'config/publication-allowlist.json')));
const out = path.resolve(opt('--out', path.join(root, 'dist/public')));
const outParent = path.dirname(out);
const buildId = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
const outputName = path.basename(out);
const stagingRoot = path.join(outParent, `.${outputName}.staging-${buildId}`);
const staging = path.join(stagingRoot, 'files');
const release = path.join(outParent, `.${outputName}.release-${buildId}`);
const current = path.join(outParent, `.${outputName}.current`);
const next = current + '-' + buildId;
const claim = path.join(outParent, '.publication-writer-' + buildId);
const statusPath = path.join(outParent, `.${outputName}.build-status.json`);
let previousRelease = null;
const manifestPath = path.join(outParent, 'publication-manifest.json');
const sumsPath = path.join(outParent, 'SHA256SUMS');

export const MIME_BY_EXT = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ics': 'text/calendar',
};
const DENY_EXT = /\.(zip|tar|gz|tgz|7z|rar|sql|toml|ya?ml|md|py|sh|ts|env|key|pem)$/i;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const rel = (p) => path.relative(root, p).split(path.sep).join('/');

function writeStatus(state, extra = {}) {
  const temp = statusPath + '-' + buildId;
  const record = { build_id: buildId, state, at: new Date().toISOString(), previous_release: previousRelease, ...extra };
  fs.writeFileSync(temp, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  fs.renameSync(temp, statusPath);
}

// A directory has one pair of metadata files. Advertise our unique claim
// before checking peers, so concurrent builds cannot both enter the swap.
function claimOutput() {
  fs.mkdirSync(outParent, { recursive: true });
  fs.writeFileSync(claim, '', { flag: 'wx' });
  for (const name of fs.readdirSync(outParent)) {
    const match = /^\.publication-writer-(\d+)-[0-9a-f]{12}$/.exec(name);
    if (!match || name === path.basename(claim)) continue;
    try {
      process.kill(Number(match[1]), 0);
    } catch (e) {
      if (e.code !== 'ESRCH') throw e;
      fs.rmSync(path.join(outParent, name), { force: true });
      continue;
    }
    throw new Error('another publication build is using this output directory');
  }
}

function alias(file, member) {
  const target = path.join(path.basename(current), member);
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() &&
      fs.readlinkSync(file) === target) return;
  const temp = file + '.link-' + buildId;
  fs.symlinkSync(target, temp, member === 'files' ? 'dir' : 'file');
  fs.renameSync(temp, file);
}

// Pin the quarantine directly to the old generation, never through "current".
function detachOutput() {
  const old = fs.lstatSync(out, { throwIfNoEntry: false });
  if (!old) return null;
  const q = path.join(outParent, `${outputName}.quarantine-${buildId}`);
  if (old.isSymbolicLink() && fs.readlinkSync(out) === path.join(path.basename(current), 'files')) {
    if (!fs.existsSync(out)) {
      fs.unlinkSync(out);
      return null;
    }
    fs.symlinkSync(path.join(fs.readlinkSync(current), 'files'), q, 'dir');
    fs.unlinkSync(current);
    fs.unlinkSync(out);
  } else {
    fs.renameSync(out, q);
  }
  return q;
}

function quarantine(reason) {
  fs.rmSync(stagingRoot, { recursive: true, force: true });
  fs.rmSync(next, { force: true });
  const q = detachOutput();
  writeStatus(reason, { quarantined: q && path.basename(q) });
  return q;
}
class BuildError extends Error { constructor(msg, code = 1) { super(msg); this.code = code; } }
const fail = (msg) => { throw new BuildError(msg, 1); };

// ---------- dependency closure ----------
function readText(p) { return fs.readFileSync(path.join(root, p), 'utf8'); }
function isLocalRef(u) {
  return u && !/^(https?:)?\/\//i.test(u) && !/^(data:|blob:|mailto:|webcal:|#)/i.test(u);
}
function resolveRef(fromFile, ref) {
  const clean = ref.split(/[?#]/)[0];
  if (!clean || clean === './' || clean === '/') return null;
  const joined = clean.startsWith('/')
    ? clean.slice(1)
    : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), clean));
  return joined === '.' ? null : joined;
}

export function computeClosure() {
  const edges = new Map(); // path -> Set(required_by)
  const queue = [];
  const add = (p, by) => {
    if (!p) return;
    if (!edges.has(p)) { edges.set(p, new Set()); queue.push(p); }
    edges.get(p).add(by);
  };
  add('index.html', '(entry)');
  add('sw.js', 'index.html serviceWorker.register');
  add('manifest.webmanifest', 'index.html link[rel=manifest]');

  // Calendar subscription: calendar/<slug>.ics for every non-empty artist
  // subset (full/none = all). Slug rule mirrors index.html calSubscriptionSlug.
  const indexHtml = readText('index.html');
  const wl = indexHtml.match(/ARTIST_WHITELIST\s*=\s*\[([^\]]+)\]/);
  if (!wl) fail('closure: ARTIST_WHITELIST not found in index.html');
  const artists = [...wl[1].matchAll(/'([^']+)'/g)].map((m) => m[1].toLowerCase());
  const slugs = new Set(['all']);
  for (let mask = 1; mask < (1 << artists.length); mask++) {
    const picked = artists.filter((_, i) => mask & (1 << i));
    slugs.add(picked.length === artists.length ? 'all' : picked.join('_'));
  }
  for (const s of slugs) add(`calendar/${s}.ics`, 'index.html calSubscriptionSlug');

  const visited = new Set();
  while (queue.length) {
    const file = queue.shift();
    if (visited.has(file)) continue;
    visited.add(file);
    const abs = path.join(root, file);
    if (!fs.existsSync(abs)) fail(`closure: dependency missing on disk: ${file} (required by ${[...edges.get(file)].join(', ')})`);
    if (/\.(png|ics)$/i.test(file)) continue;
    const text = readText(file);
    if (file === 'manifest.webmanifest') {
      for (const icon of JSON.parse(text).icons || []) add(resolveRef(file, icon.src), 'manifest.webmanifest icons');
      continue;
    }
    if (file.endsWith('.css')) {
      for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
        if (isLocalRef(m[1])) add(resolveRef(file, m[1]), `${file} url()`);
      }
      continue;
    }
    if (file.endsWith('.html')) {
      for (const m of text.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)) {
        if (isLocalRef(m[1]) && /\.(css|js|mjs|png|webmanifest)$/i.test(m[1].split(/[?#]/)[0])) {
          add(resolveRef(file, m[1]), 'index.html src/href');
        }
      }
    }
    if (/\.(html|js|mjs)$/i.test(file)) {
      for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) {
        if (isLocalRef(m[1])) add(resolveRef(file, m[1]), `${file} import`);
      }
      for (const m of text.matchAll(/new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g)) {
        if (isLocalRef(m[1])) add(resolveRef(file, m[1]), `${file} new URL(import.meta.url)`);
      }
      for (const m of text.matchAll(/fetch\(\s*['"]([^'"]+)['"]/g)) {
        if (isLocalRef(m[1]) && /\.(json|ics)$/i.test(m[1].split(/[?#]/)[0])) {
          // fetch() string literals resolve against the page URL, not the
          // module URL (unlike new URL(..., import.meta.url) above).
          add(resolveRef('index.html', m[1]), `${file} fetch (page-relative)`);
        }
      }
      // sw.js CORE_ASSETS precache list
      if (file === 'sw.js') for (const m of text.matchAll(/['"](\.\/[^'"]+)['"]/g)) {
        const p = resolveRef(file, m[1]);
        if (p && /\.(html|css|js|mjs|png|webmanifest|json)$/i.test(p)) add(p, `${file} CORE/DATA precache`);
      }
    }
  }
  return edges;
}

// ---------- validation ----------
function checkPathSafety(p) {
  const err = canonicalAllowlistPathError(p);
  if (err) fail(`unsafe path (${err}): ${JSON.stringify(p)}`);
  const segs = p.split('/');
  if (DENY_EXT.test(p)) fail(`denied file type: ${p}`);
  if (segs[segs.length - 1] === 'state.json') fail(`state file denied: ${p}`);
  if (!MIME_BY_EXT[path.posix.extname(p).toLowerCase()]) fail(`unknown extension (no approved mime): ${p}`);
}
function checkNoSymlink(p) {
  let cur = root;
  for (const seg of p.split('/')) {
    // Exact-case check: on case-insensitive filesystems INDEX.html would
    // happily open index.html; the allowlist path must match the on-disk
    // directory entry byte-for-byte at every segment.
    let entries = [];
    try { entries = fs.readdirSync(cur); } catch { fail(`missing file: ${p}`); }
    if (!entries.includes(seg)) fail(`case mismatch or missing segment "${seg}" for path: ${p}`);
    cur = path.join(cur, seg);
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (!st) fail(`missing file: ${p}`);
    if (st.isSymbolicLink()) fail(`symlink denied: ${p} (component ${rel(cur)})`);
  }
  const st = fs.lstatSync(path.join(root, p));
  if (!st.isFile()) fail(`not a regular file: ${p}`);
}
function sniffMime(p, data) {
  const ext = path.posix.extname(p).toLowerCase();
  if (ext === '.png') {
    if (!(data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47)) fail(`mime sniff mismatch (not PNG): ${p}`);
  } else if (ext === '.json' || ext === '.webmanifest') {
    try { JSON.parse(data.toString('utf8')); } catch { fail(`mime sniff mismatch (not JSON): ${p}`); }
  } else if (ext === '.ics') {
    if (!data.toString('utf8').startsWith('BEGIN:VCALENDAR')) fail(`mime sniff mismatch (not iCalendar): ${p}`);
  } else if (ext === '.html') {
    if (!/^\s*<!doctype html/i.test(data.toString('utf8').slice(0, 200))) fail(`mime sniff mismatch (not HTML): ${p}`);
  } else {
    if (data.includes(0)) fail(`mime sniff mismatch (binary content in text file): ${p}`);
  }
}

// HOLD 產物閘門：從實際待發布產物查身份，不只查 UI／檔案數。
// ICS 查 UID、JSON 查 id/eventId/eventIds、文字檔查 <id>@chasing UID 形狀；
// 另以四場標題／來源 URL 指紋查全部文字產物（只有標題或只有來源 URL、
// 無 ID 的負例同樣擋下，R02）。命中同一份 founder HOLD 守衛即整批失敗
// （先於 pending BLOCKED 判定）。二進位產物（PNG）無文字欄位，跳過指紋。
function checkNoHoldArtifact(p, data) {
  const text = data.toString('utf8');
  if (!data.includes(0) && textHasHoldContent(text)) {
    fail(`HOLD event leaked into public artifact: ${p} (title/source-url fingerprint or identity)`);
  }
  const hit = (id) => typeof id === 'string' && isHoldEventId(id.replace(/@chasing$/, ''));
  if (p.endsWith('.ics')) {
    for (const m of text.matchAll(/^UID:(.+)$/gm)) {
      if (hit(m[1].trim())) fail(`HOLD event leaked into public artifact: ${p} (UID)`);
    }
    return;
  }
  if (p.endsWith('.json') || p.endsWith('.webmanifest')) {
    let doc; try { doc = JSON.parse(text); } catch { return; }
    const walk = (v) => {
      if (Array.isArray(v)) return v.some(walk);
      if (!v || typeof v !== 'object') return false;
      for (const [k, val] of Object.entries(v)) {
        if ((k === 'id' || k === 'eventId') && hit(val)) return true;
        if (k === 'eventIds' && Array.isArray(val) && val.some(hit)) return true;
        if (walk(val)) return true;
      }
      return false;
    };
    if (walk(doc)) fail(`HOLD event leaked into public artifact: ${p} (event id field)`);
    return;
  }
  for (const m of text.matchAll(/([A-Za-z0-9][A-Za-z0-9_-]*)@chasing/g)) {
    if (hit(m[1])) fail(`HOLD event leaked into public artifact: ${p} (UID)`);
  }
}

function loadAllowlist() {
  let allow;
  try { allow = JSON.parse(fs.readFileSync(allowlistPath, 'utf8')); }
  catch (e) { fail(`allowlist unreadable: ${e.message}`); }
  if (allow.default !== 'deny') fail('allowlist default must be "deny"');
  if (!Array.isArray(allow.files) || !allow.files.length) fail('allowlist files must be a non-empty array');
  const gen = allow.generated_outputs;
  if (!Array.isArray(gen) || gen.length !== 2 ||
      !gen.every((g) => g.public === false && g.location === 'outside-public-root') ||
      !gen.some((g) => g.path === 'publication-manifest.json') ||
      !gen.some((g) => g.path === 'SHA256SUMS')) {
    fail('generated_outputs contract must declare publication-manifest.json + SHA256SUMS as public:false outside-public-root');
  }
  return allow;
}

function validate(allow, closure) {
  const seen = new Set(), lower = new Map();
  for (const e of allow.files) {
    checkPathSafety(e.path);
    if (seen.has(e.path)) fail(`duplicate allowlist entry: ${e.path}`);
    seen.add(e.path);
    const lc = e.path.toLowerCase();
    if (lower.has(lc) && lower.get(lc) !== e.path) fail(`case conflict: ${e.path} vs ${lower.get(lc)}`);
    lower.set(lc, e.path);
  }
  // Case-variant of a closure path is an alias attempt, named explicitly
  // (closure equality below would also catch it, this says why).
  const closureLower = new Map([...closure.keys()].map((p) => [p.toLowerCase(), p]));
  for (const p of seen) {
    const canon = closureLower.get(p.toLowerCase());
    if (canon && canon !== p) fail(`case-variant alias of closure path: ${p} (canonical: ${canon})`);
  }
  // Offline contract: sw.js must precache the dynamic data set atomically
  // with the core assets, or first-load-then-offline loses all events.
  const swText = readText('sw.js');
  const dataBlock = swText.match(/const DATA_ASSETS = \[([\s\S]*?)\];/);
  if (!dataBlock) fail('sw.js precache contract broken: DATA_ASSETS list missing');
  for (const req of ['./data/events.json', './data/groups.json', './data/venues.json', './data/fan-spots.json']) {
    if (!dataBlock[1].includes(`'${req}'`)) fail(`sw.js precache contract broken: ${req} not in DATA_ASSETS`);
  }
  if (!/verifyOfflineReady/.test(swText) || !/CHASING_OFFLINE_READY/.test(swText)) {
    fail('sw.js offline-ready contract broken: verifyOfflineReady/CHASING_OFFLINE_READY missing');
  }
  // Allowlist must equal the closure exactly.
  for (const p of closure.keys()) if (!seen.has(p)) fail(`closure dependency missing from allowlist: ${p} (required by ${[...closure.get(p)].join(', ')})`);
  for (const p of seen) if (!closure.has(p)) fail(`allowlist entry is not in the runtime closure (unknown/extra file): ${p}`);

  const blocked = [];
  for (const e of allow.files) {
    if (!/^[0-9a-f]{64}$/.test(e.sha256 || '')) fail(`missing/invalid pinned sha256: ${e.path}`);
    const wantMime = MIME_BY_EXT[path.posix.extname(e.path).toLowerCase()];
    if (e.mime !== wantMime) fail(`mime mismatch: ${e.path} declares ${e.mime}, approved mime is ${wantMime}`);
    if (e.review_status !== 'approved') blocked.push(`${e.path} (${e.review_status || 'no review_status'})`);
    checkNoSymlink(e.path);
    const data = fs.readFileSync(path.join(root, e.path));
    if (sha256(data) !== e.sha256) fail(`sha256 mismatch (source changed since pin; re-pin + re-approve): ${e.path}`);
    sniffMime(e.path, data);
    checkNoHoldArtifact(e.path, data);
  }
  if (blocked.length) {
    throw new BuildError(
      `BLOCKED: ${blocked.length} file(s) not approved for publication (review_status != "approved"). ` +
      `Founder must approve each file (path+sha256) before it may be published:\n  - ` + blocked.join('\n  - '), 2);
  }
}

// ---------- modes ----------
function updatePins(allow, closure) {
  const prev = new Map((allow.files || []).map((e) => [e.path, e]));
  const files = [...closure.keys()].sort().map((p) => {
    checkPathSafety(p); checkNoSymlink(p);
    const data = fs.readFileSync(path.join(root, p));
    const hash = sha256(data);
    const old = prev.get(p);
    const unchanged = old && old.sha256 === hash && old.review_status === 'approved';
    return {
      path: p,
      category: p.startsWith('calendar/') ? 'calendar' : p.startsWith('data/') ? 'data'
        : p.startsWith('data-layer/') ? 'data-layer' : p.startsWith('assets/') ? 'asset'
        : p.startsWith('icons/') ? 'pwa-icon' : 'entry',
      purpose: 'runtime dependency closure',
      required_by: [...closure.get(p)].sort(),
      mime: MIME_BY_EXT[path.posix.extname(p).toLowerCase()],
      sha256: hash,
      review_status: unchanged ? 'approved' : 'pending-founder-approval',
    };
  });
  const next = {
    version: 2, default: 'deny',
    baseline_note: 'sha256 pins are exact; any source change fails the build until re-pinned (--update-pins) and re-approved per file by the founder.',
    generated_outputs: [
      { path: 'publication-manifest.json', mime: 'application/json', location: 'outside-public-root', public: false },
      { path: 'SHA256SUMS', mime: 'text/plain', location: 'outside-public-root', public: false },
    ],
    files,
  };
  fs.mkdirSync(path.dirname(allowlistPath), { recursive: true });
  fs.writeFileSync(allowlistPath, JSON.stringify(next, null, 2) + '\n');
  const pending = files.filter((f) => f.review_status !== 'approved').length;
  console.log(`OK pins updated: ${files.length} closure files, ${pending} pending-founder-approval, ${files.length - pending} approved`);
}

function build(allow) {
  // No other writer is active. Recover unfinished copies, never releases.
  for (const name of fs.readdirSync(outParent)) {
    if (name.startsWith(`.${outputName}.staging-`)) {
      fs.rmSync(path.join(outParent, name), { recursive: true, force: true });
    }
  }
  fs.mkdirSync(staging, { recursive: true });
  const manifest = [];
  let copied = 0;
  for (const e of [...allow.files].sort((a, b) => a.path.localeCompare(b.path))) {
    const dest = path.join(staging, e.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, e.path), dest);
    copied++;
    // Test-only fault hook: simulates interruption mid-copy. It can only
    // cause failure, never bypass a check.
    if (process.env.CHASING_BUILD_FAULT === `after-copy:${copied}`) {
      throw new BuildError(`injected fault after copying ${copied} file(s)`, 1);
    }
    const data = fs.readFileSync(dest);
    if (sha256(data) !== e.sha256) fail(`staging hash mismatch: ${e.path}`);
    manifest.push({ path: e.path, mime: e.mime, size: data.length, sha256: e.sha256 });
  }
  // Verify staging is exactly the approved set — no unknown files.
  const staged = [];
  (function walk(d) {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      if (fs.lstatSync(p).isSymbolicLink()) fail(`symlink in staging: ${p}`);
      fs.statSync(p).isDirectory() ? walk(p) : staged.push(path.relative(staging, p).split(path.sep).join('/'));
    }
  })(staging);
  const want = manifest.map((m) => m.path).sort();
  if (JSON.stringify(staged.sort()) !== JSON.stringify(want)) fail('staging set != approved set');

  // Keep each verified generation self-contained. A killed process can
  // leave a complete but uncommitted generation, never mixed A/B metadata.
  fs.writeFileSync(path.join(stagingRoot, 'publication-manifest.json'), JSON.stringify({ files: manifest }, null, 2) + '\n');
  fs.writeFileSync(path.join(stagingRoot, 'SHA256SUMS'), manifest.map((m) => `${m.sha256}  ${m.path}`).join('\n') + '\n');
  fs.renameSync(stagingRoot, release);
  fs.symlinkSync(path.basename(release), next, 'dir');

  // Preserve a legacy, real output directory on first conversion.
  const old = fs.lstatSync(out, { throwIfNoEntry: false });
  if (old && !old.isSymbolicLink()) {
    const archive = detachOutput();
    for (const name of [manifestPath, sumsPath]) {
      if (fs.lstatSync(name, { throwIfNoEntry: false })?.isFile()) {
        fs.renameSync(name, archive + '.' + path.basename(name));
      }
    }
  }
  alias(manifestPath, 'publication-manifest.json');
  alias(sumsPath, 'SHA256SUMS');
  alias(out, 'files');
  fs.renameSync(next, current);
  writeStatus('success', { files: manifest.length, release: path.basename(release) });
  console.log(`OK built ${manifest.length} approved files to ${rel(out) || out} (manifest+sums outside public root)`);
}

function main() {
  const closure = computeClosure();
  if (args.includes('--print-closure')) {
    console.log(JSON.stringify([...closure.keys()].sort().map((p) => ({ path: p, required_by: [...closure.get(p)].sort() })), null, 2));
    return;
  }
  let allow = null;
  try { allow = loadAllowlist(); } catch (e) {
    if (!args.includes('--update-pins')) throw e;
    allow = { files: [] };
  }
  if (args.includes('--update-pins')) { updatePins(allow, closure); return; }
  validate(allow, closure);
  build(allow);
}

const producing = !args.includes('--print-closure') && !args.includes('--update-pins');
let ownsOutput = false;
try {
  if (producing) {
    claimOutput();
    ownsOutput = true;
    if (fs.existsSync(statusPath)) {
      const previous = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      previousRelease = (previous.state === 'success' ? previous.release : previous.previous_release) ?? null;
    }
    writeStatus('building');
  }
  main();
} catch (e) {
  const code = e instanceof BuildError ? e.code : 1;
  if (ownsOutput) {
    try {
      const q = quarantine(code === 2 ? 'blocked' : 'failed');
      if (q) console.error(`previous output quarantined to ${path.basename(q)} (not consumable)`);
    } catch (cleanupError) {
      console.error(`QUARANTINE FAIL: ${cleanupError.message}`);
    }
  }
  console.error(code === 2 ? e.message : `BUILD FAIL: ${e.message}`);
  process.exitCode = code;
} finally {
  if (producing) fs.rmSync(claim, { force: true });
}
