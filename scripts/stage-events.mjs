// Build an immutable tree in the publisher's private index. Calendar blobs
// come only from the staged pair, never from files lying in the checkout.
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { readBlobs } from './git-blobs.mjs';
import { readPair } from './publish-events.mjs';
import { isQuarantined, trustedRows } from './fetch-events.mjs';
import { checkQueueForGit } from './pipeline-integrity.mjs';
import { allSubscriptions, calendarBytes, shanghaiToday } from './generate-calendar-ics.mjs';

const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 64 * 1024 * 1024 });
const rev = (...args) => git(args).toString().trim();
const read = (tree, path) => git(['cat-file','blob',tree + ':' + path]);
const names = (a, b) => git(['diff','--no-renames','--name-only','-z',a,b]).toString().split('\0').filter(Boolean);
const pairPaths = ['data/events.json','data/state.json'];
const pair = tree => readPair(...pairPaths.map(p => read(tree, p)));

function entries(tree) {
  const list = git(['ls-tree','-r','-z',tree,'--',...pairPaths,'calendar']).toString().split('\0').filter(Boolean);
  return new Map(list.map(row => {
    const [meta,name] = row.split('\t');
    if (!/^100644 blob [a-f0-9]+$/.test(meta)) throw Error('MODE');
    return [name, meta.split(' ')[2]];
  }));
}

function stage(parent) {
  if (!process.env.GIT_INDEX_FILE || !/^[a-f0-9]{40}$/.test(parent)) throw Error('PRIVATE_INDEX_REQUIRED');
  git(['read-tree',parent]);
  git(['add','--',...pairPaths]);
  const staged = rev('write-tree');
  const changed = names(parent, staged);
  if (changed.some(p => !pairPaths.includes(p))) throw Error('UNRELATED_STAGED_PATH');
  if (changed.length === 1) throw Error('PARTIAL_PAIR');
  const old = pair(parent), next = pair(staged);
  const curated = JSON.parse(read(parent,'data/curated-events.json'));
  const expected = trustedRows(old.events.events, curated.events);
  if (!isDeepStrictEqual(next.events.events, expected)) throw Error('UNTRUSTED_ROWS');
  checkQueueForGit(next.state.pendingReview === undefined ? [] : next.state.pendingReview);
  for (const key of ['events','state']) {
    const unexpected = Object.keys(next[key]).some(k => !Object.hasOwn(old[key], k) &&
      !(key === 'state' && ['notifiedPartialErrorKeys','notifiedPendingIds','pendingReview','sources'].includes(k)));
    if (unexpected) throw Error('UNEXPECTED_FIELD');
  }
  const publicIds = new Set(expected.map(e => e.id));
  const pendingIds = new Set((next.state.pendingReview || []).map(e => e.id));
  for (const id of pendingIds) if (publicIds.has(id)) throw Error('PENDING_IS_PUBLIC');
  for (const e of old.state.pendingReview || [])
    if (!pendingIds.has(e.id) && !publicIds.has(e.id) && !isQuarantined(e)) throw Error('MISSING_PENDING');
  if (changed.length && Date.parse(next.events.updatedAt) < Date.parse(old.events.updatedAt))
    throw Error('STALE_PAIR');

  const today = shanghaiToday();
  const wanted = entries(staged);
  const subs = allSubscriptions();
  const ids = subs.map(sub => wanted.get('calendar/' + sub.slug + '.ics'));
  if (ids.some(id => !id)) throw Error('MISSING_CALENDAR');
  const originals = readBlobs(ids);
  const updates = [];
  for (const sub of subs) {
    const path = 'calendar/' + sub.slug + '.ics';
    const prior = originals.next().value.toString('utf8');
    const bytes = calendarBytes(next.events, sub, today, prior);
    if (bytes === prior) continue;
    const oid = git(['hash-object','-w','--stdin'],bytes).toString().trim();
    updates.push('100644 ' + oid + '\t' + path + '\n');
    wanted.set(path, oid);
  }
  if (wanted.size !== pairPaths.length + subs.length) throw Error('UNEXPECTED_CALENDAR');
  if (updates.length) git(['update-index','--index-info'],updates.join(''));
  const tree = rev('write-tree');
  if (!isDeepStrictEqual(entries(tree), wanted) || names(parent, tree).some(p => !wanted.has(p)))
    throw Error('TREE_CHANGED');
  console.error('PASS STAGED_PAIR calendar=' + subs.length + ' changed=' + updates.length);
  return tree;
}

try { console.log(stage(process.argv[2])); }
catch (error) {
  console.error('STOP', error instanceof SyntaxError ? 'INVALID_JSON' : error.code || error.message);
  process.exitCode = 1;
}
