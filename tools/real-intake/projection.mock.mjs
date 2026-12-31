// Offline fixture for the actual CLI. It cannot reach an upstream provider.
import './fault.mjs';
import {appendFile} from 'node:fs/promises';
const offline=globalThis.fetch;
globalThis.fetch=async (...args)=>{
  const result=await offline(...args);
  if(process.env.PROJECTION_TAMPER && args[0].includes('newsLis.php'))
    await appendFile(process.env.PROJECTION_TAMPER,' ');
  if(args[0].includes('newsShw.php')&&result.status===200){
    return new Response('<div>●2027年7月3日</div><div>会場：【東京】Fixture Hall</div>');
  }
  return result;
};
