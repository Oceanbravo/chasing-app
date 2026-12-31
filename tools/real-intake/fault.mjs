// Test-only process checkpoints, entirely behind the offline transport.
import './mock.mjs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const {rename} = fs;
const {STEP, FAULT, SIGNAL} = process.env;
Date.now = () => Date.parse('2027-01-01T00:00:00Z') + Number(STEP)*1000;
fs.rename = async (from,to) => {
  if (!to.endsWith('/current.json')) return rename(from,to);
  if (FAULT === 'hold') {
    await fs.writeFile(SIGNAL,'locked');
    while (!(await fs.stat(SIGNAL+'.go').catch(()=>null))) await new Promise(r=>setTimeout(r,25));
  }
  if (FAULT === 'before') process.kill(process.pid,'SIGKILL');
  await rename(from,to);
  if (FAULT === 'after') process.kill(process.pid,'SIGKILL');
};
syncBuiltinESMExports();
const offline = globalThis.fetch;
globalThis.fetch = async (...args) => {
  const res = await offline(...args);
  if (FAULT === 'revision' && args[0].includes('newsLis'))
    return new Response((await res.text()).replace('PRIVATE_SENTINEL','REVISED_PRIVATE'));
  return res;
};
