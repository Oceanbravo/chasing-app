// Construct one tree, using an isolated index. This script cannot update a ref.
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { readFileSync, lstatSync } from 'node:fs';
import { readPair } from './publish-events.mjs';
import { trustedRows, isQuarantined } from './fetch-events.mjs';
import { checkQueueForGit } from './pipeline-integrity.mjs';
import { allSubscriptions, calendarBytes, calendarSnapshot, shanghaiToday } from './generate-calendar-ics.mjs';

const git = (args, input) => execFileSync('git',args,{input,maxBuffer:64*1024*1024});
const rev = (...args) => git(args).toString().trim();
const files = ['data/events.json','data/state.json'];
const blob = (tree,file) => git(['cat-file','blob',tree+':'+file]);
const changed = (a,b) => rev('diff','--name-only','--no-renames',a,b).split('\n').filter(Boolean);
const getPair = tree => readPair(...files.map(file=>blob(tree,file)));

function checkTransition(parent, staged) {
  const changes = changed(parent,staged);
  if (changes.some(p=>!files.includes(p))) throw Error('UNEXPECTED_PATH');
  if (changes.length===1) throw Error('PARTIAL_PAIR');
  const before = getPair(parent), next = getPair(staged);
  const curated = JSON.parse(blob(parent,'data/curated-events.json'));
  const expected = trustedRows(before.events.events,curated.events);
  if (!isDeepStrictEqual(next.events.events,expected)) throw Error('UNTRUSTED_ROWS');
  if (Date.parse(next.events.updatedAt)<Date.parse(before.events.updatedAt)) throw Error('STALE_PAIR');
  for (const k of ['events','state']) {
    const extra = k==='state' ? ['notifiedPartialErrorKeys','notifiedPendingIds','pendingReview','sources'] : [];
    if (Object.keys(next[k]).some(field=>!Object.hasOwn(before[k],field)&&!extra.includes(field)))
      throw Error('UNEXPECTED_FIELD');
    if (Object.keys(before[k]).some(field=>!Object.hasOwn(next[k],field))) throw Error('MISSING_FIELD');
  }
  const queue = next.state.pendingReview ?? [];
  checkQueueForGit(queue);
  const visible = new Set(expected.map(e=>e.id.toLowerCase()));
  for (const item of queue) {
    if (isQuarantined(item)) throw Error('QUARANTINED_PENDING');
    if (visible.has(item.id.toLowerCase())) throw Error('PENDING_IS_PUBLIC');
  }
  const live = new Set([...expected,...queue].map(e=>e.id));
  for (const item of before.state.pendingReview ?? [])
    if (!live.has(item.id) && !isQuarantined(item)) throw Error('MISSING_PENDING');
  return next.events;
}

function stage(parent) {
  const index = process.env.GIT_INDEX_FILE;
  if (!index || !/^[a-f0-9]{40}$/.test(parent) ||
      resolve(index)===resolve(rev('rev-parse','--git-dir'),'index')) throw Error('PRIVATE_INDEX_REQUIRED');
  git(['read-tree',parent]);
  for (const p of files) if (!lstatSync(p).isFile()) throw Error('INVALID_PAIR_PATH');
  git(['add','--',...files]);
  const staged = rev('write-tree');
  const pair = checkTransition(parent,staged);
  // An optional signed layer is determined solely by the immutable parent.
  // Never infer its absence from a missing file in the working directory.
  const ledger = 'data/founder-approved.json';
  const snapshot = rev('ls-tree',parent,'--',ledger)
    ? calendarSnapshot(pair, JSON.parse(blob(parent,ledger))) : pair;
  const day = shanghaiToday(), subs = allSubscriptions();
  const output = new Map(files.map(p=>[p,blob(staged,p)]));
  const existing = rev('ls-tree','-r','--name-only',parent,'calendar').split('\n');
  if (existing.length!==63 || subs.length!==63) throw Error('CALENDAR_COUNT');
  const updates = [];
  for (const sub of subs) {
    const p = 'calendar/'+sub.slug+'.ics';
    if (!existing.includes(p)) throw Error('MISSING_CALENDAR');
    const old = blob(parent,p);
    const bytes = Buffer.from(calendarBytes(snapshot,sub,day,old.toString('utf8')));
    output.set(p,bytes);
    if (!bytes.equals(old)) {
      const oid = git(['hash-object','-w','--stdin'],bytes).toString().trim();
      updates.push('100644 '+oid+'\t'+p+'\n');
    }
  }
  if (updates.length) git(['update-index','--index-info'],updates.join(''));
  const tree = rev('write-tree');
  if (output.size!==65 || changed(parent,tree).some(p=>!output.has(p))) throw Error('TREE_CHANGED');
  const modes = rev('ls-tree','-r',tree,'--',...files,'calendar').split('\n');
  if (modes.length!==65 || modes.some(line=>!line.startsWith('100644 blob '))) throw Error('INVALID_MODE');
  for (const [p,bytes] of output)
    if (!blob(tree,p).equals(bytes)) throw Error('BLOB_CHANGED');
  for (const p of files)
    if (!readFileSync(p).equals(output.get(p))) throw Error('STALE_INPUT');
  if (day!==shanghaiToday()) throw Error('DAY_ROLLOVER');
  console.error('PASS STAGED_PAIR calendar='+subs.length+' changed='+updates.length);
  return tree;
}

try { console.log(stage(process.argv[2])); }
catch (e) {
  console.error('STOP',e instanceof SyntaxError ? 'INVALID_JSON' : e.code || e.message);
  process.exitCode=1;
}
