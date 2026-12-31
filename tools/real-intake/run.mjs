// Private, one-shot operational check. No public sink or external receipt input.
import { withStore } from './continuity.mjs';
import { loadPolicy, prepareReview, approvalRequests } from './projection.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';

const base = '30cb932df3e9db49abe5dd2ba55e1499df072bea';
const pins = {
  'assets/founder-approved.mjs': 'bfb29c92a4d49b473039894f6286f64954737d2f',
  'data-layer/adapter.mjs': '531ee1be38541f6d7575e888ff9344ad62b3b9cc',
  'data-layer/multi-artist.mjs': 'ce773e352de8418f9f9e957b45c0f60a25b4ffcc',
  'data-layer/registry.mjs': '3ad68aac4a1676c19d50912977f9dd6268469a3a',
  'data/curated-events.json': '204d865c489cf1bf56e31b3e0cc9508e2c39d43e',
  'data/events.json': '28376e2230465f4e62d574bdc1d8b669c92da0a1',
  'data/state.json': '1b76f5149fd9c204cb3067dfb8a254429d39de83',
  'scripts/fetch-events.mjs': 'd2ecf163c23bac9976745688f43698259f981e0e',
  'scripts/pipeline-integrity.mjs': '0a69498e64a5ce1a9f5332c5892de037f9b49657',
  'scripts/publish-events.mjs': '987e06934fff9494594fb7352b4217fa576351b7',
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = doc => Buffer.from(JSON.stringify(doc, null, 2) + '\n');
const check = ok => { if (!ok) throw Error('INVALID_EVIDENCE'); };
const now = () => new Date().toISOString();
const scopes = {
  fetchIveJapan: /^https:\/\/ive-official\.jp\/mob\/news\/(?:newsLis\.php\?site=DIVE|newsShw\.php\?site=DIVE&cd=OF[0-9]+)$/,
  fetchAespaJapan: /^https:\/\/aespa-official\.jp\/news\/(?:page\/2\/)?$/,
  fetchTwiceNotice: /^https:\/\/twice\.jype\.com\/notice$/,
};

async function checkout(dir) {
  const data = {};
  for (const [file, oid] of Object.entries(pins)) {
    const raw = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', base + ':' + file],
      { env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, stdio: ['ignore','pipe','ignore'], maxBuffer: 8 << 20 });
    check(createHash('sha1').update('blob ' + raw.length + '\0').update(raw).digest('hex') === oid);
    await mkdir(dirname(dir + '/' + file), {recursive:true});
    await writeFile(dir + '/' + file, raw, {flag:'wx'});
    data[file] = raw;
  }
  return data;
}

// Review-only admission reuses the exact existing public HOLD fingerprint
// implementation; the older disposable intake does not acquire a new dependency.
async function reviewHoldGuard(dir) {
  const base122='b1ee5067cb023bad791df2d738a2d17265fbba85';
  const oid='1ebd0d57e8e2c394522b660e1b06743ec9e5e5c5';
  const bytes=execFileSync('git',['--no-replace-objects','cat-file','blob',base122+':poc/data-autopublish/lib/hold.mjs'],
    {env:{...process.env,GIT_NO_LAZY_FETCH:'1'},stdio:['ignore','pipe','ignore'],maxBuffer:1<<20});
  check(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===oid);
  const path=dir+'/review-hold.mjs';
  await writeFile(path,bytes,{flag:'wx'});
  const {isHoldEventId,textHasHoldContent}=await import(path);
  const held=value=>typeof value==='string'?textHasHoldContent(value):value&&typeof value==='object'?
    Object.entries(value).some(([k,v])=>held(k)||held(v)):false;
  return row=>isHoldEventId(String(row.id).toLowerCase())||held(row);
}

// Serial scopes constrain even detail requests to the selected provider.
// Preserve source diagnostics on ALL_EXCLUDED without exporting raw warnings.
async function collect(api, uniqueBatch, sources, observed, selected) {
  const transport = globalThis.fetch;
  const providers = {};
  for (const [name, pattern] of Object.entries(scopes)) {
    if (!selected.has(name)) continue;
    const status = sources[name] = {http:[], status:'FAILED'};
    const seen = new Set();
    let fault = false;
    globalThis.fetch = async (url, init = {}) => {
      try {
        check(typeof url === 'string' && pattern.test(url) && !seen.has(url) &&
          seen.size < 9 && (init.method ?? 'GET') === 'GET' && !init.body);
        seen.add(url);
        const response = await transport(url, {method:'GET', redirect:'error', credentials:'omit',
          headers:{'User-Agent':init.headers['User-Agent']}, signal:init.signal});
        status.http.push(response.status);
        check(response.status === 200 && !response.redirected && (!response.url || response.url === url));
        // A list shell alone cannot attest a successful empty observation.
        if (name === 'fetchAespaJapan') check(api.parseAespaNewsList(await response.clone().text()).length);
        if (name === 'fetchIveJapan' && seen.size === 1)
          check(/newsShw\.php[^"]*cd=OF[0-9]+/.test(await response.clone().text()));
        return response;
      } catch (e) { fault = true; throw e; }
    };
    try {
      const {entry, items} = await api.collectSource(api[name]);
      check(!fault && seen.size && !entry.errors.length && !entry.partialErrors.length);
      const rows = uniqueBatch(items);
      status.count = rows.length;
      status.excluded = rows.filter(api.isQuarantined).length;
      status.status = !rows.length ? 'EMPTY' : status.excluded === rows.length ? 'EXCLUDED' : 'OBSERVED';
      observed.set(name, structuredClone(rows));
      providers[name] = async () => structuredClone(rows);
    } catch { status.status = 'FAILED'; }
    finally { globalThis.fetch = transport; status.checkedAt = now(); }
  }
  return providers;
}

async function run(dir, report, prior, init, staged, admission) {
  const input = await checkout(dir);
  const api = await import(dir + '/scripts/fetch-events.mjs');
  const {publish, readPair, readRegular} = await import(dir + '/scripts/publish-events.mjs');
  const {uniqueBatch, validateQueue, validateSnapshot, checkQueueForGit} = await import(dir + '/scripts/pipeline-integrity.mjs');
  const names = ['data/events.json','data/state.json'];
  const files = names.map(name => dir + '/' + name);
  const baseline = names.map(name => input[name]);
  const original = readPair(...baseline);
  const initial = prior ? prior.pair.map(s => Buffer.from(s)) : baseline;
  if (prior) {
    const last = prior.report;
    check(last.base === base && last.instrumented === report.instrumented &&
      last.publication === 'BLOCKED' && last.policy === hash(encode(pins)) &&
      same(last.pairHashes, initial.map(hash)) && Date.parse(report.startedAt) > Date.parse(last.checkedAt));
    for (const i of [0,1]) await writeFile(files[i], initial[i]);
  }
  const before = readPair(...initial);
  const validate = pair => {
    validateQueue(pair.state.pendingReview);
    validateSnapshot(pair.events.events, 'INTAKE');
    check(!pair.events.events.some(api.isQuarantined));
  };
  validate(before);
  check(same(before.events.events, original.events.events) &&
    before.events.manualVerifiedAt === original.events.manualVerifiedAt);
  if (init) {
    staged.pair = initial;
    return 'INITIALIZED';
  }
  const heldForReview=admission?await reviewHoldGuard(dir):null;
  const observed = new Map();
  const selected = admission?.sources ?? new Set(Object.keys(scopes));
  const providers = await collect(api, uniqueBatch, report.sources, observed, selected);
  const count = Object.keys(providers).length;
  if (count !== selected.size) return count ? 'SOURCE_FAILURE' : 'ALL_FAILED';

  check(same(await Promise.all(files.map(f => readRegular(f))), initial));
  let expected = initial;
  let outcome = 'NO_PUBLIC_DELTA';
  const entries = Object.values(report.sources);
  try {
    const changed = await publish(...files, async (events, state) => {
      check(same(events, before.events) && same(state, before.state));
      const result = await api.build(events, state, {providers,
        curatedDoc:JSON.parse(input['data/curated-events.json']), onReview:()=>{ report.reviewSignals++; }});
      const raw = encode(result);
      expected = [raw, encode({...state, updatedAt:result.updatedAt, eventsSHA256:hash(raw)})];
      return result;
    });
    if (!changed) expected = initial;
  } catch (e) {
    if (e.message === 'ALL_EXCLUDED' && entries.some(s => s.count) &&
        entries.every(s => s.count === s.excluded)) outcome = 'ALL_EXCLUDED';
    else if (e.message === 'ALL_EMPTY_OR_FAILED' && entries.every(s => s.count === 0)) outcome = 'ALL_EMPTY';
    else throw e;
  }

  // Only these in-memory expectations can issue an operational receipt.
  // On-disk reports are audit output, never capabilities to publish.
  const raw = await Promise.all(files.map(f => readRegular(f)));
  check(same(raw, expected));
  const after = readPair(...raw);
  validate(after);
  const rows = after.events.events;
  check(same(rows, before.events.events) && after.events.manualVerifiedAt === before.events.manualVerifiedAt);
  for (const [file, original] of Object.entries(input))
    if (!names.includes(file)) check(original.equals(await readRegular(dir + '/' + file)));
  const end = Date.now();
  const times = [Date.parse(report.startedAt), ...entries.map(s => Date.parse(s.checkedAt)), end];
  check(end - times[0] <= 300000 && times.every((t,i) => !i || t >= times[i-1]));
  const pendingChanged = !same(after.state.pendingReview, before.state.pendingReview);
  staged.pair = raw;
  const requests=approvalRequests(observed,after.state.pendingReview,api.isQuarantined);
  if (requests.length) {
    staged.requests=encode({purpose:'PRIVATE_APPROVAL_REQUESTS_ONLY',observations:requests});
    report.approvalRequests={count:requests.length,sha256:hash(staged.requests)};
  }
  if (admission) {
    const policy=await loadPolicy({...admission.input,instant:new Date(end).toISOString()});
    // The policy is reread after all sources and raw-pair validation. No
    // on-disk receipt or approval request is accepted as proof of collection.
    check(policy.pin===admission.pin && same(policy.policy,admission.policy));
    const review=prepareReview({policy:policy.policy,observed,pending:after.state.pendingReview,
      publicRows:rows,quarantined:row=>{
        if(api.isQuarantined(row)||heldForReview(row))return true;
        try{checkQueueForGit([row]);return false;}catch{return true;}
      },checkedAt:new Date(end).toISOString(),
      fixture:admission.input.fixture});
    report.projectionReview={status:review.projection?'PRIVATE_REVIEW_READY':'NO_APPROVED_PROJECTION',
      ...review.counts,policySha256:policy.pin,mode:admission.input.fixture?'FIXTURE':'REVIEW_ONLY'};
    if(review.projection){
      staged.review=encode(review.projection);
      report.projectionReview.sha256=hash(staged.review);
    }
  }
  report.receipt = {kind:'PRIVATE_CHECK_ONLY', base, inputs:initial.map(hash), staged:raw.map(hash),
    observations:hash(encode(report.sources)), projection:hash(encode(rows)), policy:hash(encode(pins)), rows:rows.length,
    pending:after.state.pendingReview.length, pendingChanged, issuedAt:new Date(end).toISOString()};
  return pendingChanged || report.reviewSignals ? 'REVIEW' : outcome;
}

const args = process.argv.slice(2);
const once = same(args,['--collect-private']);
const init = args.length === 2 && args[0] === '--init-private';
const resume = args.length === 3 && args[0] === '--resume-private' && /^[a-f0-9]{64}$/.test(args[2]);
const fixtureReview=args[0]==='--resume-private-review-fixture';
const reviewMode=args.length===5 && (args[0]==='--resume-private-review'||fixtureReview)
  && /^[a-f0-9]{64}$/.test(args[2]) && /^[a-f0-9]{64}$/.test(args[4]);
if (!once && !init && !resume && !reviewMode) {
  process.stderr.write('DISABLED\n');
  process.exitCode = 2;
} else {
  process.umask(0o077);
  console.log = console.warn = console.error = () => {};
  const report = {base, instrumented:process.execArgv.some(a => /import|require|loader/.test(a)) || !!process.env.NODE_OPTIONS, startedAt:now(), sources:{}, reviewSignals:0, publication:'BLOCKED'};
  try {
    const dir = await mkdtemp('/tmp/chasing-intake-');
    let committedStage, admission;
    const work = async prior => {
      const staged = {};
      report.status = await run(dir, report, prior, init, staged, admission);
      if (!staged.pair) return;
      committedStage=staged;
      const pair = staged.pair.map(b => b.toString());
      return {pair, report:{...report, policy:hash(encode(pins)),
        checkedAt:report.receipt?.issuedAt ?? report.startedAt, pairHashes:staged.pair.map(hash)}};
    };
    try {
      if(reviewMode){
        check(report.instrumented===fixtureReview);
        const input={path:args[3],pin:args[4],expectedHead:args[2],
          expectedBase:base,fixture:fixtureReview,instant:report.startedAt};
        admission={...await loadPolicy(input),input};
      }
      if (once) await work(null);
      else report.commit = await withStore(reviewMode?['--resume-private',args[1],args[2]]:args, work);
    } catch {
      delete report.receipt;
      delete report.approvalRequests;
      delete report.projectionReview;
      committedStage=undefined;
      report.status = once ? 'INVALID_EVIDENCE' : 'CONTINUITY_BLOCKED';
    }
    // The private store commit is authoritative for continuity, never for
    // publication. Review files appear only after a successful commit, or
    // one successful disposable private receipt for the original one-shot.
    if(committedStage && report.receipt && (once||report.commit)){
      try{
        if(committedStage.requests)await writeFile(dir+'/approval-requests.json',committedStage.requests,{flag:'wx',flush:true});
        if(committedStage.review)await writeFile(dir+'/review-projection.json',committedStage.review,{flag:'wx',flush:true});
      }catch{
        report.reviewArtifactStatus='FAILED_PRIVATE_ARTIFACT';
        delete report.projectionReview;
        delete report.approvalRequests;
        process.exitCode=1;
      }
    }
    await writeFile(dir + '/check.json', encode(report), {flag:'wx', flush:true});
    process.stdout.write(JSON.stringify({dir, ...report}) + '\n');
    if (!report.receipt && !report.commit) process.exitCode = 1;
  } catch { process.stderr.write('PRIVATE_STAGE_FAILED\n'); process.exitCode = 1; }
}
