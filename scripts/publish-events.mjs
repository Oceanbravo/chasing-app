// 同一目錄內序列化發布。中斷留下鎖及原始位元組，禁止下次覆蓋。
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => JSON.stringify(value, null, 2) + '\n';

export async function publish(events, state, build) {
  const lock = path.join(path.dirname(events), '.publish-lock');
  await mkdir(lock, { mode: 0o700 });
  let retain = false;
  try {
    const old = await readFile(events);
    const prior = await readFile(state);
    const cursor = JSON.parse(prior);
    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor) ||
        (Object.hasOwn(cursor, 'eventsSHA256') && cursor.eventsSHA256 !== digest(old)))
      throw Error('STATE_MISMATCH');
    const result = await build(JSON.parse(old), cursor);
    const bytes = encode(result);
    const next = encode({ ...cursor, updatedAt: result.updatedAt, eventsSHA256: digest(bytes) });
    const files = [events, state];
    const before = [old, prior];
    const after = [bytes, next];
    for (const i of [0, 1]) {
      await writeFile(lock + '/old' + i, before[i], { flush: true });
      await writeFile(lock + '/new' + i, after[i], { flush: true });
      if (!(await readFile(files[i])).equals(before[i])) throw Error('STALE_INPUT');
    }
    let count = 0;
    try {
      for (; count < 2; count++) await rename(lock + '/new' + count, files[count]);
      for (const i of [0, 1])
        if (await readFile(files[i], 'utf8') !== after[i]) throw Error('VERIFY_FAILED');
    } catch (error) {
      retain = true;
      while (count) {
        const i = --count;
        await writeFile(lock + '/restore', before[i], { flush: true });
        await rename(lock + '/restore', files[i]);
      }
      retain = false;
      throw error;
    }
  } finally {
    if (!retain) await rm(lock, { recursive: true });
  }
}
