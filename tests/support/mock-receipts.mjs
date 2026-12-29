// Synthetic-only prototype. Caller supplies one shared temporary directory.
// A single filesystem is sufficient for the tests, not for hosted workers.
import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export function mockReceipts(dir, send) {
  const file = key => {
    if (!/^[0-9a-f]{64}$/.test(key)) throw Error('INVALID_DELIVERY_ID');
    return join(dir, key);
  };
  return {
    send,
    async claim(key) {
      try {
        const fd = await open(file(key), 'wx', 0o600);
        try { await fd.sync(); } finally { await fd.close(); }
        const parent = await open(dir, 'r');
        try { await parent.sync(); } finally { await parent.close(); }
        return 'claimed';
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        return await readFile(file(key), 'utf8') === 'confirmed\n' ? 'confirmed' : 'unknown';
      }
    },
    async confirm(key) {
      const fd = await open(file(key), 'r+');
      try {
        await fd.writeFile('confirmed\n');
        await fd.sync();
        return true;
      } finally { await fd.close(); }
    },
  };
}
