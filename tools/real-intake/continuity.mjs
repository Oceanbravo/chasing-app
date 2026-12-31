// Local Linux only. The trusted operator supplies the last acknowledged digest
// independently. A file under the store must never act as its own rollback pin.
import { open, mkdir, realpath, rename, constants } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const requireValid = ok => { if (!ok) throw Error('CONTINUITY_BLOCKED'); };

export async function withStore(args, work) {
  const [mode, root, expected] = args;
  const init = mode === '--init-private';
  requireValid(root === resolve(root) && await realpath(dirname(root)) === dirname(root));
  // No private stage in this checkout, including via a symlinked parent.
  const checkout = await realpath(process.cwd());
  requireValid(root !== checkout && !root.startsWith(checkout + '/'));
  if (init) await mkdir(root, {mode:0o700}); // Never initialize an existing store.
  const lock = await open(root, constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const stat = await lock.stat();
    requireValid(stat.uid === process.getuid() && (stat.mode & 0o777) === 0o700);
    // flock(2) lives on the shared open file description, including after
    // the short-lived util-linux helper exits. SIGKILL releases it too.
    const held = spawnSync('/usr/bin/flock', ['-n','3'],
      {stdio:['ignore','ignore','ignore',lock.fd]});
    requireValid(held.status === 0);
    const file = root + '/current.json';
    const read = async () => {
      const handle = await open(file, constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const s = await handle.stat();
        requireValid(s.isFile() && s.nlink === 1 && s.uid === process.getuid() && !(s.mode & 0o077));
        const bytes = await handle.readFile();
        requireValid(digest(bytes) === expected);
        return JSON.parse(bytes);
      } finally { await handle.close(); }
    };
    const prior = init ? null : await read();
    requireValid(init || prior?.version === 1);
    const next = await work(prior);
    if (!next) return;
    const {pair, report} = next;
    const history = prior?.history ?? [];
    // Fence old versions by pending ID even when unrelated IDs are added.
    const previous = new Map((prior ? JSON.parse(prior.pair[1]).pendingReview : []).map(x => [x.id,x]));
    for (const row of JSON.parse(pair[1]).pendingReview) {
      if (isDeepStrictEqual(previous.get(row.id),row)) continue;
      const key = digest(JSON.stringify(row));
      requireValid(!history.includes(key));
      history.push(key);
    }
    const generation = (prior?.generation ?? -1) + 1;
    requireValid(Number.isSafeInteger(generation));
    const bytes = JSON.stringify({version:1, store:prior?.store ?? randomUUID(), generation,
      parent:expected ?? null, history, report, pair}) + '\n';
    const tmp = root + '/.stage-' + randomUUID();
    const stage = await open(tmp,'wx',0o600);
    try { await stage.writeFile(bytes); await stage.sync(); }
    finally { await stage.close(); }
    if (!init) await read();
    await rename(tmp,file);
    await lock.sync();
    if (init) {
      const parent = await open(dirname(root),'r');
      try { await parent.sync(); } finally { await parent.close(); }
    }
    return {generation, head:digest(bytes)};
  } finally { await lock.close(); }
}
