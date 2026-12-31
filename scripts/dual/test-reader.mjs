import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHash,webcrypto} from 'node:crypto';
const code=readFileSync(new URL('reader.js',import.meta.url),'utf8');
const data='{"events":[{"id":"demo"}]}';
const hash=createHash('sha256').update(data).digest('hex');
const release={revision:93,generation:'gen-'+hash};
let head=release,body=data,status=200;
const memory=new Map();
const window={ChasingDatabase:{events:[{}]},addEventListener(){}};
const context=vm.createContext({
  window,location:{href:'https://example.test/site/'},URL,TextEncoder,TextDecoder,
  document:{querySelectorAll:()=>[],addEventListener(){},createTextNode:x=>x,body:{replaceChildren(){}}},
  crypto:webcrypto,createFloor:()=>({observe:async()=>{},get:async()=>head}),
  BroadcastChannel:class{postMessage(){}},__RELEASE__:release,
  localStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},
  fetch:async url=>({ok:status===200,url:url.href,headers:new Headers({'Content-Type':'application/json'}),
    arrayBuffer:async()=>new TextEncoder().encode(body)})
});
vm.runInContext(code,context);
const run=s=>vm.runInContext(s,context);
const load=()=>run("verifiedJSON('events.json','"+hash+"',{id:epoch})");
await run('ready');await run('check()');
assert.equal((await load()).events[0].id,'demo');
for(const [s,text] of [[503,''],[404,'<html>'],[200,'{}']]){
  status=s;body=text;run('gate(true)');
  assert.equal((await load()).events[0].id,'demo');
  assert.equal(run('calendar'),false);
}
memory.clear();await assert.rejects(load(),/REPLAY/);
head={...release,revision:94};
await assert.rejects(run('check()'),/RELEASE_CHANGED/);
assert.equal(window.ChasingDatabase.events.length,0);
console.log('PASS synthetic reader: 503, 404, wrong digest, cold miss, higher revision');
