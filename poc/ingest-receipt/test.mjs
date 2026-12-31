import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {verify,consume,current} from './bridge.mjs';
import {FOUNDER_LEDGER} from './assets/founder-approved.mjs';
const stamp='2026-12-31T00:00:00Z';
const row={id:'demo-1',star:'IVE',title:'Demo A',date:'2027-01-15',time:'18:00',timezone:'Asia/Seoul',location:'Demo Hall'};
function pair(change={},meta={},rows=[{...row,...change}],ops={}){
  const events=JSON.stringify({updatedAt:stamp,events:rows});
  const state=JSON.stringify({updatedAt:stamp,eventsSHA256:createHash('sha256').update(events).digest('hex'),pendingReview:[],internal:'PRIVATE_FIXTURE',...ops});
  const source=JSON.stringify({source:'official-public',method:'manual-fixture',rights:'self-authored-facts',
    url:'https://example.test/notice/1',approval:'synthetic-review-1',complete:true,outcome:'OK',...meta});
  return {events,state,source,revision:'71465d19359d1c5d213abe9bd14f81402ed6847d'};
}
async function deny(label,job,pattern){
  await assert.rejects(job,e=>{console.log(label,e.message);return pattern.test(e.message)});
}
const a=pair(),b=pair({title:'Demo B'});
await deny('short base',verify({...a,revision:'71465d1'}),/base/);
await deny('mismatch',verify({...a,state:b.state}),/STATE_MISMATCH/);
await deny('state bytes',verify({...a,state:a.state+' '}),/unapproved/);
await deny('empty',verify(pair({},{},[])),/STATE_MISMATCH/);
await deny('queue',verify(pair({},{},[row],{pendingReview:[row]})),/review/i);
for(const meta of [{complete:false},{outcome:'FAILED'},{outcome:'REVIEW'},{rights:'unknown'},{approval:''},
  {method:'scrape'},{source:'other'},{url:'https://example.test/notice/2'},{url:'https://example.test@fake.invalid'}])
  await deny(JSON.stringify(meta),verify(pair({},meta)),/source-not-reviewed/);
for(const edit of [{title:'unreviewed'},{rawText:'secret'},{ticketUrl:'https://example.test'},{rights:'self-authored-facts'}])
  await deny(Object.keys(edit)[0],verify(pair(edit)),/unapproved|snapshot/);
const held=Object.keys(FOUNDER_LEDGER).filter(id=>FOUNDER_LEDGER[id].star==='aespa');
assert.equal(held.length,4);
for(const id of held)await deny('held',verify(pair({id})),/snapshot/);
assert.equal(await current(),null);
const expired=await verify(a),clock=Date.now;
try{Date.now=()=>expired.expiresAt;await deny('ttl',consume(expired),/expired/)}finally{Date.now=clock}
const first=await verify(a),stale=await verify(b);
assert.ok(Object.isFrozen(first));
await deny('clone',consume({...first}),/unknown/);
const win=consume(first);
await deny('same receipt race',consume(first),/used/);
const gen=await win;
await deny('stale writer',consume(stale),/CAS-mismatch/);
await deny('same digest',consume(await verify(a)),/duplicate-digest/);
assert.equal((await current()).manifest.generation,gen);
const races=await Promise.allSettled((await Promise.all([verify(b),verify(b)])).map(consume));
console.log('race',races.map(x=>x.reason?.message||x.status));
assert.equal(races.filter(x=>x.status==='fulfilled').length,1);
await deny("A after B",consume(await verify(a)),/historical-replay/);
const last=await current();
assert.equal(last.manifest.revision,2);
assert.deepEqual(last.events,[{id:'demo-1',artist:'IVE',title:'Demo B',date:'2027-01-15T18:00:00',timezone:'Asia/Seoul',venue:'Demo Hall',status:'scheduled'}]);
const root=fileURLToPath(new URL('./output',import.meta.url));
for(const file of readdirSync(root,{recursive:true,withFileTypes:true})){
 if(file.isFile())assert.doesNotMatch(readFileSync(join(file.parentPath,file.name),'utf8'),/PRIVATE_FIXTURE|pendingReview|manual-fixture|official-public|synthetic-review|self-authored-facts|notice\/1|eventsSHA256/);
}
console.log('PASS pair -> receipt -> CAS writer, 2 generations, public projection clean');
