// Verify independently of the serializer. The stage subprocess writes only an alternate index.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const load=rel=>import(pathToFileURL(resolve(rel)));
const {publish,readPair}=await load('scripts/publish-events.mjs');
const {build,trustedRows}=await load('scripts/fetch-events.mjs');
const {validateFounderApproved}=await load('assets/founder-approved.mjs');
const read=f=>fs.readFileSync(f);
const data=n=>'data/'+n+'.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
const roster=rows=>sha(JSON.stringify(rows.map(e=>e.id).sort()));
const approved=validateFounderApproved(JSON.parse(read(data('founder-approved'))));
const {isHoldEventId}=await load('assets/founder-approved.mjs');
const held=new Set(JSON.parse(read(data('curated-events'))).events.filter(e=>isHoldEventId(e.id)).map(e=>e.id));
const solo=approved.filter(e=>e.legacy.star==='TWICE').map(e=>e.legacy);
const curatedDoc=JSON.parse(read(data('curated-events')));
const pair=()=>readPair(read(data('events')),read(data('state')));
const {events,state}=pair();
assert.equal(held.size,4);assert.equal(solo.length,1);
assert.equal(events.events.length,185);
assert.equal(roster(events.events),'b5e72f58c5ca8acda3fc410a2ae23a0bfd96dd5bd28061e24527d8b5198ff3cb');
assert.equal(sha(read(data('events'))),'1ecfeece62492d218897bc004a09b277ab3f31b0c15524684227902f98ac2452');
assert.equal(sha(read(data('founder-approved'))),'5d22930192d297f0437598cbbb6a3fe8ed7caf40681627ab2f027fc751ca99b9');
assert.deepEqual(trustedRows(events.events,curatedDoc.events),events.events);
const master=new Map(curatedDoc.events.map(r=>[r.id,r]));
assert.equal(master.size,curatedDoc.events.length);
for(const row of events.events){assert.ok(!held.has(row.id));assert.deepEqual(row,master.get(row.id))}
const visible=[...events.events,...solo];
assert.equal(new Set(visible.map(e=>e.id.toLowerCase())).size,186);
const html=read('index.html').toString();
const pins=Object.entries(JSON.parse(html.match(/const eventDigests = (\{[^}]+\});/)[1]));
assert.equal(pins.length,7);
for(const [id,val] of pins)assert.equal(sha(JSON.stringify(visible.find(e=>e.id===id))),val);
console.log('PASS paired 185 unique, signed projection 1, held 4, verified 7/7 digests; exact roster',roster(events.events));
const artists=['IVE','i-dle','KiiiKiii','IU','aespa','NAYEON'];
const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts().map(x=>[x.type,x.value]));
const day=[parts.year,parts.month,parts.day].join('-');
const calendars=new Map();
for(let mask=1;mask<64;mask++){
  const chosen=artists.filter((_,i)=>mask&(1<<i));
  const slug=mask===63?'all':chosen.map(a=>a.toLowerCase()).join('_');
  const filename='calendar/'+slug+'.ics';
  const bytes=read(filename);
  calendars.set(filename,bytes);
  const lines=bytes.toString().split('\r\n');
  assert.ok(lines.every(l=>Buffer.byteLength(l)<=75));
  const ics=bytes.toString().replace(/\r\n[ \t]/g,'');
  const ids=[...ics.matchAll(/^UID:(.+)@chasing\r?$/gm)].map(m=>m[1]);
  const expected=visible.filter(e=>e.date>=day&&chosen.includes(e.star==='TWICE'?'NAYEON':e.star));
  assert.equal(ids.length,(ics.match(/BEGIN:VEVENT/g)||[]).length);
  assert.equal(ids.length,new Set(ids).size);
  assert.ok(ids.every(id=>!held.has(id)));
  assert.deepEqual(ids.sort(),expected.map(e=>e.id).sort());
  console.log('PASS',filename,'count',ids.length,'sha256',sha(bytes));
}
assert.equal(fs.readdirSync('calendar').length,63);
const dir=fs.mkdtempSync(join(tmpdir(),'tree-'));
try{
  for(const name of ['calendar','data','scripts','assets','data-layer'])
    fs.cpSync(name,join(dir,name),{recursive:true});
  for(let i=0;i<2;i++){
    execFileSync(process.execPath,['scripts/generate-calendar-ics.mjs'],{cwd:dir});
    for(const [name,bytes] of calendars)assert.ok(read(join(dir,name)).equals(bytes));
  }
  console.log('PASS same day repeat x2, all 63 files unchanged',day);
  const git=(...args)=>execFileSync('git',args,{cwd:dir,maxBuffer:32*1024*1024});
  git('init','-q');git('add','--','calendar','data');
  const parent=git('write-tree').toString().trim();
  const stage=tree=>{
    const r=spawnSync(process.execPath,[resolve('scripts/stage-events.mjs'),tree],
      {cwd:dir,env:{...process.env,GIT_INDEX_FILE:join(dir,'alternate')},encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);return r.stdout.trim();
  };
  assert.equal(stage(parent),parent);
  console.log('PASS real parent, no-change stage stable');
  const e=join(dir,data('events')),s=join(dir,data('state'));
  const row=events.events.find(x=>x.date>=day && x.star==='IVE');
  assert.ok(row);
  const now=new Date(Date.parse(events.updatedAt)+86400000);
  const source={id:'auto-x-4321',title:'SYNTHETIC',date:'2099-06-01',star:'IVE'};
  const manual=title=>({...curatedDoc,events:curatedDoc.events.map(x=>x.id===row.id?{...x,shortTitle:title}:x)});
  const edited=(tree,title)=>{
    const edit=(...args)=>execFileSync('git',args,{cwd:dir,env:{...process.env,GIT_INDEX_FILE:join(dir,'manual-index')}});
    edit('read-tree',tree);
    fs.writeFileSync(join(dir,data('curated-events')),JSON.stringify(manual(title)));
    edit('add','--',data('curated-events'));
    return edit('write-tree').toString().trim();
  };
  const run=(title,rev,version)=>publish(e,s,(prior,cursor)=>build(prior,cursor,{
    curatedDoc:manual(title),
    providers:{fetchX:async draft=>{draft.xSinceId=String(rev);return [{...source,title:'SYNTHETIC '+version}]}},
    now:new Date(+now+rev*1000),onReview:()=>{},
  }));
  assert.equal(await run('Synthetic A',300,1),true);
  const mid=stage(edited(parent,'Synthetic A'));
  assert.notEqual(mid,parent);
  assert.equal(await run('Synthetic A',300,1),false);
  assert.equal(stage(mid),mid);
  const check=(tree,title,version)=>{
    const bytes=p=>git('show',tree+':'+p);
    const snap=readPair(bytes(data('events')),bytes(data('state')));
    assert.equal(snap.events.events.length,185);
    assert.equal(snap.state.pendingReview.filter(x=>x.id===source.id).length,1);
    assert.equal(snap.state.pendingReview.find(x=>x.id===source.id).title,'SYNTHETIC '+version);
    for(const [filename] of calendars){
      const content=bytes(filename).toString().replace(/\r\n[ \t]/g,'');
      assert.equal(content.includes('UID:'+source.id+'@chasing'),false);
      assert.equal(content.includes(title),filename==='calendar/all.ics'||filename.startsWith('calendar/ive'));
    }
  };
  check(mid,'Synthetic A',1);
  assert.equal(await run('Synthetic B',301,2),true);
  const final=stage(edited(mid,'Synthetic B'));assert.notEqual(mid,final);check(final,'Synthetic B',2);
  assert.equal(git('write-tree').toString().trim(),parent);
  console.log('PASS A to repeat to B, both verified pair + 63 subscriptions, no pending leakage, original index intact');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
