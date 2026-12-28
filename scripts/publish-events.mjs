// A lock is shared by collection, notification acknowledgements and Git staging.
// An interrupted rename leaves old0/old1 available to recover-events.mjs.
import { lstat, mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const decoder = new TextDecoder('utf8', { fatal: true });

export function readPair(raw, prior) {
  const events = JSON.parse(decoder.decode(raw));
  const state = JSON.parse(decoder.decode(prior));
  if (!Array.isArray(events?.events) || !events.events.length ||
      typeof events.updatedAt !== 'string' || !Number.isFinite(Date.parse(events.updatedAt)) ||
      state?.updatedAt !== events.updatedAt || state.eventsSHA256 !== digest(raw))
    throw Error('STATE_MISMATCH');
  return { events, state };
}

async function readRegular(file) {
  if (!(await lstat(file)).isFile()) throw Error('INVALID_PAIR_PATH');
  return readFile(file);
}

export async function publish(events, state, build) {
  const lock = path.join(path.dirname(events), '.publish-lock');
  await mkdir(lock, { mode: 0o700 });
  let retain = false;
  try {
    const files = [events, state];
    const before = await Promise.all(files.map(readRegular));
    const original = readPair(...before);
    const cursor = structuredClone(original.state);
    const result = await build(structuredClone(original.events), cursor);
    const unchanged = isDeepStrictEqual(result, original.events) && isDeepStrictEqual(cursor, original.state);
    const verify = async i => {
      if (!(await readRegular(files[i])).equals(before[i])) throw Error('STALE_INPUT');
    };
    if (unchanged) {
      for (const i of [0, 1]) await verify(i);
      return false;
    }
    const bytes = encode(result);
    const after = [bytes, encode({ ...cursor, updatedAt: result.updatedAt, eventsSHA256: digest(bytes) })];
    readPair(...after);
    for (const i of [0, 1]) {
      await writeFile(lock + '/old' + i, before[i], { flush: true, flag: 'wx' });
      await writeFile(lock + '/new' + i, after[i], { flush: true, flag: 'wx' });
    }
    for (const i of [0, 1]) await verify(i);
    let count = 0;
    try {
      for (; count < 2; count++) {
        await verify(count);
        await rename(lock + '/new' + count, files[count]);
      }
      for (const i of [0, 1])
        if (!(await readRegular(files[i])).equals(after[i])) throw Error('VERIFY_FAILED');
    } catch (error) {
      retain = true;
      while (count) {
        const i = --count;
        // Do not overwrite a third writer's bytes on rollback.
        if (!(await readRegular(files[i])).equals(after[i])) throw Error('RECOVERY_REQUIRED');
        await writeFile(lock + '/restore', before[i], { flush: true });
        await rename(lock + '/restore', files[i]);
      }
      for (const i of [0, 1]) await verify(i);
      retain = false;
      throw error;
    }
    return true;
  } finally {
    if (!retain) await rm(lock, { recursive: true });
  }
}
