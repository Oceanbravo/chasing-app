import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {cpSync,readFileSync,writeFileSync,readdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';

// Each namespace is an independent synthetic store inside run.mjs's temp export.
export async function exercise(dir){
  const bridge=readFileSync(join(dir,'bridge.mjs'),'utf8');
  const test=readFileSync(join(dir,'test.mjs'),'utf8');
  const fixture=test.slice(test.indexOf('const stamp='),test.indexOf('async function deny'));
  const worker=join(dir,'worker.mjs');
  writeFileSync(worker,`import {createHash} from 'node:crypto';
import {verify,consume} from './case.mjs';
${fixture}
const receipt=await verify(pair({title:'Demo '+process.argv[2]}));
process.send('ready');
process.once('message',async()=>{
 try{await consume(receipt);process.send('ok')}
 catch(e){process.send(e.message)}
 process.disconnect();
});`);
  function select(name){
    // Instrument only the disposable copy; no hook in the writer or bridge.
    const source=bridge.replace('./output','./'+name)
      .replace('  const result=await publish', "  if(process.argv[3]==='before')process.exit(71);\n  const result=await publish")
      .replace('  await acknowledge', "  if(process.argv[3]==='gap')process.exit(72);\n  await acknowledge")
      .replace('  return result.manifest.generation;', "  if(process.argv[3]==='after')process.exit(73);\n  return result.manifest.generation;");
    writeFileSync(join(dir,'case.mjs'),source);
    return join(dir,name);
  }
  async function batch(...inputs){
    const kids=inputs.map(x=>fork(worker,x.split(' '),{execArgv:[]}));
    const results=kids.map(async(k,i)=>{
      let result;
      k.on('message',m=>{if(m!=='ready')result=m});
      const [code]=await once(k,'exit');
      console.log(k.pid,inputs[i],code,result);
      return code===0?result:code;
    });
    await Promise.all(kids.map(k=>Promise.race([once(k,'message'),once(k,'exit')]).then(([v])=>assert.equal(v,'ready'))));
    for(const k of kids)k.send('consume');
    return Promise.all(results);
  }
  async function expect(input,value){assert.deepEqual(await batch(input),[value])}
  const root=select('restart');
  const log=root+'-private/history';
  console.log('independent A B A and same digest');
  await expect('A','ok');
  await expect('B','ok');
  const before=readFileSync(join(root,'current.json'),'utf8');
  await expect('A','historical-replay');
  await expect('B','duplicate-digest');
  console.log('missing, damaged, rolled back, restored');
  renameSync(log,log+'.saved');
  await expect('A','history-incomplete');
  renameSync(log+'.saved',log);
  const second=readFileSync(join(log,'2'));
  writeFileSync(join(log,'2'),'{');
  await expect('A','history-invalid');
  cpSync(join(log,'1'),join(log,'2'));
  await expect('A','history-invalid');
  writeFileSync(join(log,'2'),second);
  await expect('A','historical-replay');
  assert.equal(readFileSync(join(root,'current.json'),'utf8'),before);
  console.log('crash before writer, after acknowledgement');
  select('clean');
  await expect('A before',71);
  await expect('A','ok');
  await expect('B after',73);
  await expect('A','historical-replay');
  console.log('crash after writer pointer, before acknowledgement');
  const gap=select('gap');
  await expect('A','ok');
  await expect('B gap',72);
  assert.equal(JSON.parse(readFileSync(join(gap,'current.json'))).revision,2);
  await expect('A','history-incomplete');
  await expect('B','history-incomplete');
  console.log('contending processes, identical expectedPrev');
  const race=select('race');
  await expect('A','ok');
  const r=await batch('B','B');
  assert.equal(r.filter(x=>x==='ok').length,1);
  assert.ok(r.some(x=>['publish-locked','CAS-mismatch','history-incomplete'].includes(x)));
  assert.equal(JSON.parse(readFileSync(join(race,'current.json'))).revision,2);
  await expect('A','historical-replay');
  for(const folder of [root,gap,race,join(dir,'clean')]){
    for(const f of readdirSync(folder,{recursive:true,withFileTypes:true})){
      assert.doesNotMatch(f.name,/history|receipt|private/);
      if(f.isFile())assert.doesNotMatch(readFileSync(join(f.parentPath,f.name),'utf8'),/PRIVATE_FIXTURE|pendingReview|manual-fixture|official-public|synthetic-review|self-authored-facts|notice\/1|eventsSHA256|nonce|expiresAt/);
    }
  }
  console.log('PASS independent processes, private history and public leakage scan');
}
