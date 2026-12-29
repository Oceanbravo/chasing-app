// Local Git and synthetic rows only. Never invoke a publisher in the source tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { publish, readPair } from '../scripts/publish-events.mjs';
import { allSubscriptions, calendarBytes } from '../scripts/generate-calendar-ics.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const stamp='2027-03-01T00:00:00.000Z', nextStamp='2027-03-01T02:00:00.000Z';
const event={id:'synthetic-old',star:'IVE',title:'SYNTHETIC',date:'2099-01-02',time:'20:00 KST'};
const events={updatedAt:stamp,autoFetchedAt:stamp,manualVerifiedAt:stamp.slice(0,10),events:[event]};
const pending={...event,id:'auto-x-777',tags:['待核实']};
const state={pendingReview:[],sources:{}};
const encode=obj=>JSON.stringify(obj,null,2)+'\n';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const paths=['data/events.json','data/state.json'];
const pairPaths=dir=>paths.map(file=>join(dir,file));
const snapshot=dir=>pairPaths(dir).map(file=>readFileSync(file));
function setPair(dir,doc=events,meta=state){
  const [a,b]=pairPaths(dir), raw=encode(doc);
  writeFileSync(a,raw);
  writeFileSync(b,encode({...meta,updatedAt:doc.updatedAt,eventsSHA256:sha(raw)}));
}
const change=(dir,id=pending.id)=>setPair(dir,{...events,updatedAt:nextStamp,autoFetchedAt:nextStamp},
  {...state,pendingReview:[{...pending,id}]});
const env=home=>({HOME:home,PATH:process.env.PATH,LANG:'C',GIT_CONFIG_NOSYSTEM:'1',
  GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:'file',GIT_TERMINAL_PROMPT:'0',
  GIT_AUTHOR_NAME:'Synthetic',GIT_COMMITTER_NAME:'Synthetic',
  GIT_AUTHOR_EMAIL:'synthetic@example.invalid',GIT_COMMITTER_EMAIL:'synthetic@example.invalid'});
function run(cwd,cmd,args,extra={}){
  return spawnSync(cmd,args,{cwd,env:{...env(cwd),...extra},timeout:45000,encoding:'utf8'});
}
function git(cwd,...args){
  return execFileSync('git',args,{cwd,env:env(cwd),encoding:'utf8',stdio:['ignore','pipe','pipe']}).trimEnd();
}
function local(t,repo=false){
  const home=mkdtempSync(join(tmpdir(),'pipeline-test-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const a=join(home,'a'),remote=join(home,'remote.git');
  mkdirSync(join(a,'data'),{recursive:true});
  setPair(a);
  if(!repo) return a;
  for(const p of ['scripts','data-layer','assets/founder-approved.mjs','.github/workflows/update-events.yml'])
    cpSync(join(root,p),join(a,p),{recursive:true});
  writeFileSync(join(a,'data/curated-events.json'),encode({updatedAt:stamp,events:[event]}));
  mkdirSync(join(a,'calendar'));
  for(const sub of allSubscriptions())
    writeFileSync(join(a,'calendar',sub.slug+'.ics'),calendarBytes(events,sub,'2027-03-01'));
  git(a,'init','-q','-b','synthetic');
  git(a,'add','.');
  git(a,'commit','-qm','fixture');
  git(a,'clone','--bare','-q',a,remote);
  git(a,'remote','add','origin',remote);
  const checkout=name=>{
    const dir=join(home,name);
    git(home,'clone','-q',remote,dir);
    return dir;
  };
  const head=()=>git(remote,'rev-parse','HEAD');
  return {a,remote,checkout,head,base:head()};
}
function pipeline(dir){
  const r=run(dir,'bash',['scripts/publish-checked.sh']);
  if(r.error) throw r.error;
  return {code:r.status,log:r.stdout+r.stderr};
}
function accepted(dir,pattern){
  const {code,log}=pipeline(dir);
  assert.equal(code,0,log);assert.match(log,pattern);return log;
}
function stopped(dir,pattern){
  const {code,log}=pipeline(dir);
  assert.notEqual(code,0,log);assert.match(log,pattern);
}

test('02 byte-identical replay leaves original formatting untouched',async t=>{
  const dir=local(t);
  const [,file]=pairPaths(dir);
  writeFileSync(file,JSON.stringify(JSON.parse(readFileSync(file))));
  const before=snapshot(dir);
  assert.equal(await publish(...pairPaths(dir),async doc=>doc),false);
  assert.deepEqual(snapshot(dir),before);
});

test('03/06/07/19 empty result, malformed JSON, missing digest, bad time and wrong digest refuse writes',async t=>{
  const dir=local(t);
  const [a,b]=pairPaths(dir);
  for(const override of [{eventsSHA256:undefined},{updatedAt:nextStamp},{eventsSHA256:'bad'}]){
    setPair(dir);
    writeFileSync(b,encode({...JSON.parse(readFileSync(b)),...override}));
    const initial=snapshot(dir);
    await assert.rejects(publish(a,b,async()=>events),/STATE_MISMATCH/);
    assert.deepEqual(snapshot(dir),initial);
  }
  setPair(dir);
  const before=snapshot(dir);
  await assert.rejects(publish(a,b,async()=>({...events,events:[]})),/STATE_MISMATCH/);
  assert.deepEqual(snapshot(dir),before);
  writeFileSync(b,'{');
  await assert.rejects(publish(a,b,async()=>events),SyntaxError);
  assert.equal(readFileSync(b,'utf8'),'{');
});

test('16 one lock owner, competing writer refused, modifications during callback detected',async t=>{
  const dir=local(t),files=pairPaths(dir);
  let entered,finish;
  const start=new Promise(r=>{entered=r}),wait=new Promise(r=>{finish=r});
  const first=publish(...files,async doc=>{entered();await wait;return {...doc,updatedAt:nextStamp}});
  await start;
  try {
    await assert.rejects(publish(...files,async()=>events),{code:'EEXIST'});
  } finally {finish()}
  assert.equal(await first,true);
  assert.equal(readPair(...snapshot(dir)).events.updatedAt,nextStamp);
  await assert.rejects(publish(...files,async doc=>{writeFileSync(files[1],'outside');return doc}),/STALE_INPUT/);
  assert.equal(readFileSync(files[1],'utf8'),'outside');
});

test('17 process exits after first rename, wrong recovery rejected, exact HEAD recovery and retry',async t=>{
  const {a,base,head}=local(t,true), before=snapshot(a);
  const interrupt=run(a,process.execPath,['--input-type=module','-e',
    "import fs from 'node:fs/promises';import {syncBuiltinESMExports} from 'node:module';"+
    "const rename=fs.rename;fs.rename=async(...args)=>{await rename(...args);process.exit(86)};syncBuiltinESMExports();"+
    "const {publish}=await import('./scripts/publish-events.mjs');"+
    "await publish('data/events.json','data/state.json',async d=>({...d,updatedAt:'"+nextStamp+"'}));"]);
  assert.equal(interrupt.status,86,interrupt.stderr);
  assert.notDeepEqual(snapshot(a)[0],before[0]);assert.deepEqual(snapshot(a)[1],before[1]);
  stopped(a,/PUBLISH_LOCK/);
  assert.notEqual(run(a,process.execPath,['scripts/recover-events.mjs','not-head']).status,0);
  const recovered=run(a,process.execPath,['scripts/recover-events.mjs',base]);
  assert.equal(recovered.status,0,recovered.stderr);
  assert.deepEqual(snapshot(a),before);
  assert.equal(existsSync(join(a,'data/.publish-lock')),false);
  assert.ok(readdirSync(join(a,'.git')).some(p=>p.startsWith('recovery-')));
  change(a);
  accepted(a,/PUBLISHED_COMMIT/);
  assert.notEqual(head(),base);
});

test('01/02 no change, then pending-only update, all 63 calendars untouched, fresh checkout retry',t=>{
  const {a,remote,head,base,checkout}=local(t,true);
  accepted(a,/NO_CHANGE/);assert.equal(head(),base);
  change(a);
  accepted(a,/PUBLISHED_COMMIT/);
  assert.equal(git(remote,'rev-parse','HEAD^'),base);
  assert.equal(git(remote,'diff','--name-only',base,'HEAD'),paths.join('\n'));
  const b=checkout('b');
  assert.deepEqual(readPair(...snapshot(b)).state.pendingReview,[pending]);
  assert.equal(readdirSync(join(b,'calendar')).length,63);
  accepted(b,/NO_CHANGE/);
  assert.equal(git(remote,'rev-list','--count','HEAD'),'2');
  assert.equal(git(a,'diff','--cached','--name-only'),'');
});

test('16 real concurrent clones with different observations publish at most one complete tree',async t=>{
  const {a,remote,checkout,base}=local(t,true),b=checkout('b');
  change(a,'auto-x-101');change(b,'auto-x-102');
  const both=await Promise.allSettled([a,b].map(cwd=>promisify(execFile)('bash',['scripts/publish-checked.sh'],
    {cwd,env:env(cwd),timeout:45000})));
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1,JSON.stringify(both));
  assert.match(both.find(x=>x.status==='rejected').reason.stderr,/STALE_DEPENDENCY|PUSH_REJECTED/);
  assert.equal(git(remote,'rev-parse','HEAD^'),base);
  const snap=readPair(...snapshot(checkout('c')));
  assert.ok(['auto-x-101','auto-x-102'].includes(snap.state.pendingReview[0].id));
  assert.deepEqual(snap.events.events,[event]);
});

test('16 remote advance on unrelated path is retained, concurrent curation forces fresh run',t=>{
  for(const related of [false,true]){
    const {a,remote,head,checkout}=local(t,true);
    const b=checkout('b'),path=related?'data/curated-events.json':'note.txt';
    writeFileSync(join(b,path),related?encode({...events,events:[{...event,title:'reviewed'}]}):'independent');
    git(b,'add',path);git(b,'commit','-qm','other');git(b,'push','-q','origin','synthetic');
    const other=head();change(a);
    if(related){stopped(a,/STALE_DEPENDENCY/);assert.equal(head(),other)}
    else {
      accepted(a,/PUBLISHED_COMMIT/);
      assert.equal(git(remote,'rev-parse','HEAD^'),other);
      assert.equal(git(remote,'show','HEAD:note.txt'),'independent');
    }
  }
});

test('19/20 index contamination, missing pair, forged digest, invalid public rows and extra ICS never commit',t=>{
  const {a,base,head}=local(t,true);
  const [e,s]=pairPaths(a);
  writeFileSync(join(a,'spill'),'x');git(a,'add','spill');
  stopped(a,/PREEXISTING_INDEX/);
  assert.equal(git(a,'diff','--cached','--name-only'),'spill');
  git(a,'restore','--staged','spill');
  const extra=join(a,'calendar','unapproved.ics');
  writeFileSync(extra,'not allowed');
  stopped(a,/UNTRACKED_DEPENDENCY/);rmSync(extra);
  rmSync(s);
  stopped(a,/MISSING_PAIR/);
  setPair(a);
  writeFileSync(s,encode({...state,updatedAt:stamp,eventsSHA256:'bad'}));
  stopped(a,/PARTIAL_PAIR/);
  change(a);
  writeFileSync(e,readFileSync(e,'utf8')+' ');
  stopped(a,/STATE_MISMATCH/);
  setPair(a,{...events,updatedAt:nextStamp,events:[event,pending]});
  stopped(a,/UNTRUSTED_ROWS/);
  assert.equal(head(),base);
  assert.equal(git(a,'diff','--cached','--name-only'),'');
});

test('13/14 new approved bytes regenerate the matching subset and preserve the other subscriptions',t=>{
  const {a,remote,head,checkout}=local(t,true);
  const moved={...event,date:'2099-04-01',location:'SECOND HALL',time:'18:00 JST'};
  writeFileSync(join(a,'data/curated-events.json'),encode({updatedAt:nextStamp,events:[moved]}));
  git(a,'add','data/curated-events.json');git(a,'commit','-qm','manual change');
  git(a,'push','-q','origin','synthetic');
  const parent=head();
  setPair(a,{...events,events:[moved],updatedAt:nextStamp,autoFetchedAt:nextStamp});
  accepted(a,/changed=32/);
  const b=checkout('after');
  const result=readPair(...snapshot(b)).events;
  assert.deepEqual(result.events,[moved]);
  for(const sub of allSubscriptions()){
    const bytes=readFileSync(join(b,'calendar',sub.slug+'.ics'),'utf8');
    assert.equal(bytes,calendarBytes(result,sub,'2027-01-01'));
    if(sub.artists.includes('IVE')){
      assert.match(bytes,/DTSTART:20990401T090000Z/);
      assert.match(bytes,/LOCATION:SECOND HALL/);
    }
  }
  assert.equal(git(remote,'diff','--name-only',parent,'HEAD').split('\n').length,34);
});

test('16 remote rejects candidate, working HEAD and index intact, retry succeeds exactly once',t=>{
  const {a,remote,base,head}=local(t,true);
  const hook=join(remote,'hooks/pre-receive');
  writeFileSync(hook,'#!/bin/sh\nexit 1\n',{mode:0o755});
  change(a);
  stopped(a,/PUSH_REJECTED/);
  assert.equal(head(),base);assert.equal(git(a,'rev-parse','HEAD'),base);
  assert.equal(git(a,'diff','--cached','--name-only'),'');
  rmSync(hook);
  accepted(a,/PUBLISHED_COMMIT/);
  assert.equal(git(remote,'rev-parse','HEAD^'),base);
});

test('workflow writers share a non-cancelling main-only job, notification receipts are scoped',()=>{
  const wf=readFileSync(join(root,'.github/workflows/update-events.yml'),'utf8');
  assert.match(wf,/^concurrency:\n  group: chasing-shared-events-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false/m);
  assert.match(wf,/if: github\.ref == 'refs\/heads\/main'/);
  assert.match(wf,/ref: \$\{\{ github\.ref \}\}/);
  assert.match(wf,/CHASING_COLLECTED_AT: \$\{\{ steps\.collect\.outputs\.collected_at \}\}/);
  assert.doesNotMatch(wf,/continue-on-error|always\(\)|pull_request|--force/);
  assert.match(wf,/cron: '0 \* \* \* \*'/);
  assert.match(wf,/workflow_dispatch:/);
  assert.match(wf,/run: node scripts\/fetch-events.mjs[\s\S]+run: node scripts\/notify-pending.mjs[\s\S]+run: bash scripts\/publish-checked.sh/);
  assert.match(readFileSync(join(root,'.github/workflows/test-easykol.yml'),'utf8'),/contents: read/);
});

test('trace follows pending, curation, date revision and removal without copying source queries',t=>{
  const {a,base}=local(t,true),id='auto-berriz-9001';
  const first={...pending,id,ticket_url:'https://example.invalid/x?private=marker'};
  const commit=title=>{
    git(a,'add','data');git(a,'commit','-qm',title);return git(a,'rev-parse','HEAD');
  };
  setPair(a,events,{pendingReview:[first]});
  const seen=commit('pending');
  const approved={...event,id,sourceUrl:'https://berriz.in/en/IVE/notice/9001/'};
  const pair={...events,events:[event,approved]};
  setPair(a,pair);writeFileSync(join(a,'data/curated-events.json'),encode(pair));
  commit('curated');
  const moved={...pair,events:[event,{...approved,date:'2099-01-03'}]};
  setPair(a,moved);writeFileSync(join(a,'data/curated-events.json'),encode(moved));
  const current=commit('moved');
  const trace=ref=>run(a,process.execPath,['scripts/trace-events.mjs',ref,id]);
  assert.notEqual(trace(base).status,0);
  const response=trace(current);
  assert.equal(response.status,0,response.stderr);assert.doesNotMatch(response.stdout,/private=marker/);
  const [r]=JSON.parse(response.stdout).records;
  assert.equal(r.firstCommit,seen);assert.equal(r.lastCommit,current);
  assert.deepEqual(Object.keys(r.active).sort(),['curated','legacySnapshot']);
  const last=r.changes[r.active.legacySnapshot];
  assert.deepEqual(last.fields,['date']);
  assert.equal(last.sources.find(s=>s.basis==='sourceUrl').nativeId,'9001');
  assert.match(last.version,/^[a-f0-9]{64}$/);
  assert.ok(r.changes.some(c=>c.action==='removed' && c.path==='data/state.json'));
  assert.equal(git(a,'status','--porcelain'),'');
});

test('18 notification CLI consumes a real collection receipt and atomically rewrites both hashes',t=>{
  const {a}=local(t,true);
  change(a);
  const script='scripts/notify-pending.mjs';
  const before=snapshot(a);
  const pre=run(a,process.execPath,[script],{CHASING_COLLECTED_AT:stamp});
  assert.notEqual(pre.status,0);assert.match(pre.stderr,/STALE_COLLECTION/);
  assert.deepEqual(snapshot(a),before);
  const receipt={CHASING_COLLECTED_AT:'2027-03-01T02:01:00.000Z',SLACK_WEBHOOK_URL:'https://example.invalid/hook'};
  const hold=run(a,process.execPath,[script],receipt);
  assert.equal(hold.status,0);assert.match(hold.stderr,/DELIVERY_HOLD/);
  assert.deepEqual(snapshot(a),before);
  // Same projection path with a synthetic store. No production adapter exists.
  const store=join(a,'.git','receipts');
  mkdirSync(store);
  const mock=join(a,'.git','mock.mjs');
  cpSync(join(root,'tests/support/mock-receipts.mjs'),join(a,'.git','mock-receipts.mjs'));
  writeFileSync(mock,[
    "import {mockReceipts} from './mock-receipts.mjs'",
    "import {processQueue} from '../scripts/notify-pending.mjs'",
    "await processQueue(process.env.CHASING_COLLECTED_AT,mockReceipts('.git/receipts',async()=> 'confirmed'))"
  ].join(';'));
  const args=[mock];
  const p=run(a,process.execPath,args,receipt);assert.equal(p.status,0,p.stderr);
  const result=readPair(...snapshot(a));
  assert.equal(result.events.updatedAt,receipt.CHASING_COLLECTED_AT);
  assert.deepEqual(result.state.notifiedPendingIds,[pending.id]);
  const after=snapshot(a);
  const retry=run(a,process.execPath,args,receipt);
  assert.equal(retry.status,0,retry.stderr);
  assert.deepEqual(snapshot(a),after);
  accepted(a,/PUBLISHED_COMMIT/);
});

test('DESCRIPTION drift: check is read only, stage repairs exactly 32 files, replay creates no commit',t=>{
  const {a,head,checkout,remote}=local(t,true);
  const updated={...event,desc:'Synthetic revised description / 更新說明 '.repeat(12)};
  const doc={...events,events:[updated]};
  setPair(a,doc);
  writeFileSync(join(a,'data/curated-events.json'),encode(doc));
  git(a,'add','data');git(a,'commit','-qm','description without calendars');
  git(a,'push','-q','origin','synthetic');
  const start=head();
  const check=dir=>run(dir,process.execPath,['scripts/check-calendar.mjs']);
  const fail=check(a);
  assert.equal(fail.status,1,fail.stderr);
  const names=allSubscriptions().filter(s=>s.artists.includes(event.star)).map(s=>s.slug+'.ics').sort();
  assert.equal(names.length,32);
  assert.deepEqual(JSON.parse(fail.stdout).drift.sort(),names);
  assert.equal(git(a,'status','--porcelain'),'');
  const before=snapshot(a);
  accepted(a,/changed=32/);
  const end=head(), b=checkout('subscriptions');
  assert.equal(git(remote,'rev-parse','HEAD^'),start);
  assert.deepEqual(git(remote,'diff','--name-only',start,end).split('\n').sort(),names.map(x=>'calendar/'+x));
  assert.deepEqual(snapshot(b),before);
  assert.equal(check(b).status,0);
  for(const s of allSubscriptions()){
    const raw=readFileSync(join(b,'calendar',s.slug+'.ics'),'utf8');
    assert.equal(raw,calendarBytes(doc,s,'2027-03-01'));
    assert.equal(raw.replace(/\r\n /g,'').includes('Synthetic revised'),s.artists.includes(event.star));
  }
  accepted(b,/NO_CHANGE/);
  assert.equal(head(),end);
  writeFileSync(join(b,'calendar','extra.ics'),'synthetic');
  assert.match(check(b).stderr,/CALENDAR_COUNT/);
  writeFileSync(join(b,'data/events.json'),encode(events));
  assert.match(check(b).stderr,/STATE_MISMATCH/);
});

test('a reserved ID copied into legacy blocks collection, direct ICS and Git before writes',t=>{
  const {a,head}=local(t,true);
  const collision={...event,id:'aespa-20270306-synk-complaexity-japan-tokyo',star:'aespa'};
  const doc={...events,events:[event,collision]};
  setPair(a,doc);
  writeFileSync(join(a,'data/curated-events.json'),encode(doc));
  git(a,'add','data');git(a,'commit','-qm','synthetic reserved ID collision');
  const before=head();
  writeFileSync(join(a,'.git','offline.cjs'),"globalThis.fetch=()=>{process.exit(99)}");
  for(const [bin,cmd] of [[process.execPath,'scripts/fetch-events.mjs'],
    [process.execPath,'scripts/generate-calendar-ics.mjs'],['bash','scripts/publish-checked.sh']]){
    const r=run(a,bin,[cmd],{NODE_OPTIONS:'--require=./.git/offline.cjs'});
    assert.notEqual(r.status,0);
    assert.match(r.stdout+r.stderr,/FOUNDER_ID_CONFLICT/);
    assert.equal(head(),before);
    assert.equal(git(a,'status','--porcelain'),'');
  }
});
