import { execFileSync } from 'node:child_process';

// Bound memory independently of history length. Match each binary payload to
// its requested object ID and byte count rather than parsing blobs as lines.
export function* readBlobs(ids) {
  for (let start = 0; start < ids.length; start += 64) {
    const batch = ids.slice(start, start + 64);
    if (!batch.every(id => /^[0-9a-f]{40}$/.test(id))) throw Error('INVALID_BLOB_ID');
    const bytes = execFileSync('git', ['cat-file', '--batch'], {
      input: batch.join('\n') + '\n', maxBuffer: 64 * 1024 * 1024,
    });
    let pos = 0;
    for (const expected of batch) {
      const end = bytes.indexOf(10, pos);
      const [id, type, len] = bytes.toString('ascii', pos, end).split(' ');
      if (end < pos || id !== expected || type !== 'blob' || !/^\d+$/.test(len)) throw Error('BAD_BLOB_HEADER');
      pos = end + 1;
      const stop = pos + Number(len);
      if (bytes[stop] !== 10) throw Error('TRUNCATED_BLOB');
      yield bytes.subarray(pos, stop);
      pos = stop + 1;
    }
    if (pos !== bytes.length) throw Error('BAD_BLOB_LENGTH');
  }
}
