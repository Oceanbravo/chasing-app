// All writers share this directory lock. Readers must verify the pair, or use
// an immutable Git tree. The live filesystem cannot replace two paths at once.
import { link, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';

const digest = data => createHash('sha256').update(data).digest('hex');
const encode = data => Buffer.from(JSON.stringify(data, null, 2) + '\n');
const parse = raw => JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(raw));
const exclusive = { flag: 'wx', flush: true };

export function readPair(raw, prior) {
  const events = parse(raw), state = parse(prior);
  if (!Array.isArray(events?.events) || !events.events.length ||
      typeof events.updatedAt !== 'string' || !Number.isFinite(Date.parse(events.updatedAt)) ||
      state?.updatedAt !== events.updatedAt || state.eventsSHA256 !== digest(raw))
    throw Error('STATE_MISMATCH');
  const ids = events.events.map(row => row?.id);
  if (ids.some(id => typeof id !== 'string' || !id || id.trim() !== id) ||
      new Set(ids.map(id => id.toLowerCase())).size !== ids.length)
    throw Error('INVALID_EVENT_IDS');
  return {events, state};
}

export async function readRegular(file) {
  if (!(await lstat(file)).isFile()) throw Error('INVALID_PAIR_PATH');
  return readFile(file);
}

// Capture the live name first. Never rename over a live name, even on rollback.
// A writer racing the capture either leaves its inode in the journal, or wins
// the empty name. link() is atomic and refuses to replace the latter.
export async function install(file, expected, prepared, captured) {
  await rename(file, captured);
  try {
    if (!(await readRegular(captured)).equals(expected)) throw Error('STALE_INPUT');
    await link(prepared, file);
  } catch (error) {
    try { await link(captured, file); }
    catch { throw Error('RECOVERY_REQUIRED', {cause:error}); }
    throw error;
  }
}

export async function publish(events, state, build) {
  const files = [events, state];
  const lock = path.join(path.dirname(events), '.publish-lock');
  await mkdir(lock, {mode:0o700});
  let retain = false;
  try {
    await writeFile(lock+'/owner', encode({host:hostname(),pid:process.pid}), exclusive);
    const before = await Promise.all(files.map(readRegular));
    const initial = readPair(...before);
    const cursor = structuredClone(initial.state);
    const result = await build(structuredClone(initial.events), cursor);
    const verify = async bytes => {
      for (const i of [0, 1])
        if (!(await readRegular(files[i])).equals(bytes[i])) throw Error('STALE_INPUT');
    };
    if (isDeepStrictEqual(initial.events, result) && isDeepStrictEqual(initial.state, cursor)) {
      await verify(before);
      return false;
    }
    const raw = encode(result);
    const after = [raw, encode({...cursor, updatedAt:result.updatedAt, eventsSHA256:digest(raw)})];
    readPair(...after);
    if (Date.parse(result.updatedAt) < Date.parse(initial.events.updatedAt)) throw Error('STALE_PAIR');
    for (const i of [0, 1]) {
      await writeFile(lock+'/old'+i, before[i], exclusive);
      await writeFile(lock+'/new'+i, after[i], exclusive);
    }
    // The installed links can be modified in place. Keep their original
    // digests independently so manual recovery can recognise a third writer.
    await writeFile(lock+'/intent', encode(after.map(digest)), exclusive);
    await verify(before);
    const written = [];
    try {
      for (const i of [0, 1]) {
        await install(files[i], before[i], lock+'/new'+i, lock+'/taken'+i);
        written.push(i);
        // A completed journal entry still names the installed inode.
        await rename(lock+'/new'+i, lock+'/installed'+i);
      }
      await verify(after);
    } catch (error) {
      retain = true;
      for (const i of written.reverse()) {
        if (!(await readRegular(files[i])).equals(after[i])) throw Error('RECOVERY_REQUIRED');
        // Keep oldN independent of any future writes to the restored inode.
        await writeFile(lock+'/restore', before[i], exclusive);
        const prepared = lock+'/rollback'+i;
        await rename(lock+'/restore', prepared);
        await install(files[i], after[i], prepared, lock+'/displaced'+i);
      }
      await verify(before);
      retain = error.message === 'RECOVERY_REQUIRED';
      throw error;
    }
    return true;
  } finally {
    if (!retain) await rm(lock,{recursive:true});
  }
}
