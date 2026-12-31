import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,statSync,chmodSync,symlinkSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {prepareReview,observationHash,approvalRequests} from './projection.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const cli='tools/real-intake/run.mjs';
const fixture='--resume-private-review-fixture',real='--resume-private-review';

test('actual private CLI admits only pinned current field approval', {timeout:90000}, ()=>{
  const temp=mkdtempSync('/tmp/approved-projection-test-'), store=temp+'/store', file=store+'/current.json', policyFile=temp+'/policy.json';
  let step=0;
  const logs=[];
  function call(args, code=0, mode='good', instrumented=true, tamper=''){
    const r=spawnSync(process.execPath,[...(instrumented?['--import','./tools/real-intake/projection.mock.mjs']:[]),cli,...args],
      {encoding:'utf8',timeout:15000,env:{...process.env,STEP:String(++step),SCENARIO:mode,FAULT:'',SIGNAL:temp+'/signal',PROJECTION_TAMPER:tamper}});
    assert.equal(r.status,code,r.stdout+' '+r.stderr);
    assert.equal(r.stderr,'');
    assert(!r.stdout.includes('PRIVATE_SENTINEL'));
    const out=JSON.parse(r.stdout);
    logs.push(out.dir);
    console.log(JSON.stringify({step,mode,args:args[0],result:out.status,review:out.projectionReview?.status,
      eligible:out.projectionReview?.eligible,blocked:out.projectionReview?.blocked,sources:Object.keys(out.sources),
      generation:out.commit?.generation,exit:code}));
    assert.equal(out.publication,'BLOCKED');
    return out;
  }
  const pin=()=>hash(readFileSync(file));
  function save(p){
    const bytes=JSON.stringify(p,null,2)+'\n';writeFileSync(policyFile,bytes,{mode:0o600});return hash(bytes);
  }
  try {
    const init=call(['--init-private',store]);assert.equal(init.status,'INITIALIZED');
    const first=call(['--resume-private',store,pin()]);
    assert.equal(first.status,'REVIEW');assert.equal(first.receipt.rows,185);
    const requests=read(first.dir+'/approval-requests.json');
    assert.equal(requests.purpose,'PRIVATE_APPROVAL_REQUESTS_ONLY');
    assert.equal(requests.observations.length,1);
    const request=requests.observations[0];
    assert.equal(request.venue,'Fixture Hall');assert.equal(request.city,'東京');
    const grant={provider:request.provider,observationSha256:request.observationSha256,
      decisionRef:'fixture approval',rightsRef:'fixture rights only',authoredTitle:true,
      facts:{id:request.id,artist:request.artist,date:request.date,title:'Self-written fixture event',
        city:request.city,venue:request.venue,sourceUrl:request.sourceUrl}};
    const make=(grants=[grant],purpose='FIXTURE_REVIEW_ONLY')=>({schema:'private-projection-1',purpose,
      expectedPrivateHead:pin(),collectorBase:first.base,validFrom:'2027-01-01T00:00:00.000Z',
      validUntil:'2027-01-01T01:00:00.000Z',sources:[{provider:request.provider,method:'PUBLIC_NOTICE_GET',rightsRef:'fixture source rights'}],grants});
    const before=pin(), p=make(), psha=save(p);
    // Real mode rejects preloaded fixtures before any provider call.
    let x=call([real,store,before,policyFile,psha],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    // Fixture mode without instrumentation likewise cannot access live sources.
    x=call([fixture,store,before,policyFile,psha],1,'good',false);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    x=call([fixture,store,before,policyFile,'0'.repeat(64)],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    const extra=make([{...grant,facts:{...grant.facts,desc:'not permitted'}}]);
    x=call([fixture,store,before,policyFile,save(extra)],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    const missingSource=make();missingSource.sources=[];
    x=call([fixture,store,before,policyFile,save(missingSource)],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    const discovery=make([{...grant,provider:'fetchAespaJapan',
      facts:{id:'auto-aespa-jp-fixture',artist:'aespa',date:grant.facts.date,title:'notice'}}]);
    discovery.sources.push({provider:'fetchAespaJapan',method:'PUBLIC_NOTICE_GET',rightsRef:'fixture source rights'});
    x=call([fixture,store,before,policyFile,save(discovery)],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    const expired=make();expired.validUntil='2027-01-01T00:00:01.000Z';
    x=call([fixture,store,before,policyFile,save(expired)],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    const repeat=make([grant,grant]);
    x=call([fixture,store,before,policyFile,save(repeat)],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    const realPolicy=make([grant],'OPERATOR_APPROVED_REVIEW_ONLY');
    x=call([fixture,store,before,policyFile,save(realPolicy)],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    const valid=make();
    const validHash=save(valid);
    chmodSync(policyFile,0o644);
    x=call([fixture,store,before,policyFile,validHash],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);chmodSync(policyFile,0o600);
    symlinkSync(policyFile,temp+'/symlink');
    x=call([fixture,store,before,temp+'/symlink',validHash],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),before);
    x=call([fixture,store,before,policyFile,validHash],1,'good',true,policyFile);
    assert.equal(x.status,'CONTINUITY_BLOCKED');assert.equal(pin(),before);
    assert(!existsSync(x.dir+'/review-projection.json')&&!x.receipt);
    assert.deepEqual(Object.keys(x.sources),[request.provider]);
    const success=call([fixture,store,before,policyFile,save(valid)]);
    assert.equal(success.projectionReview.status,'PRIVATE_REVIEW_READY');
    assert.equal(success.projectionReview.eligible,1);
    assert.deepEqual(Object.keys(success.sources),[request.provider]); // no unauthorized provider
    const preview=readFileSync(success.dir+'/review-projection.json');
    assert.equal(success.projectionReview.sha256,hash(preview));
    assert.equal(statSync(success.dir+'/review-projection.json').mode&0o777,0o600);
    assert.deepEqual(JSON.parse(preview),{schema:'private-review-1',purpose:'FIXTURE_NOT_PUBLIC',events:[grant.facts]});
    assert(!preview.includes('PRIVATE_SENTINEL')&&!preview.includes('rightsRef')&&!preview.includes('observationSha256'));
    const pair=read(file).pair;
    assert.equal(JSON.parse(pair[0]).events.length,185);
    assert.deepEqual(JSON.parse(pair[0]).events,read(first.dir+'/data/events.json').events);
    assert.equal(hash(pair[0]),success.receipt.staged[0]);assert.equal(hash(pair[1]),success.receipt.staged[1]);
    assert.equal(read(file).parent,before);
    // Same policy/head replay is denied before collection even though it was valid once.
    const successor=pin(); x=call([fixture,store,before,policyFile,validHash],1);
    assert.deepEqual(x.sources,{});assert.equal(pin(),successor);
    // Producer failure cannot create preview or change durable store.
    x=call([fixture,store,successor,policyFile,save(make())],1,'detail');
    assert.equal(x.status,'ALL_FAILED');assert.equal(pin(),successor);
    assert(!existsSync(x.dir+'/review-projection.json'));
    // Legitimate source result but value mutated, mismatched or no grant: no preview.
    for(const grants of [[{...grant,observationSha256:'0'.repeat(64)}],
      [{...grant,facts:{...grant.facts,venue:'Forged hall'}}],[]]){
      const out=call([fixture,store,pin(),policyFile,save(make(grants))]);
      assert.equal(out.projectionReview.status,'NO_APPROVED_PROJECTION');
      assert(!existsSync(out.dir+'/review-projection.json'));
      assert.equal(out.receipt.rows,185);
    }
  } finally {
    for(const d of logs)if(/^\/tmp\/chasing-intake-[A-Za-z0-9]{6}$/.test(d))rmSync(d,{recursive:true});
    rmSync(temp,{recursive:true});
  }
});

test('pure projection rejects stale pending, duplicate source identity, hold and existing public IDs',()=>{
  const row={id:'fixture-id',star:'IVE',date:'2027-07-03',title:'raw',city:'東京',location:'Fixture Hall',status:'scheduled'};
  const grant={provider:'fetchIveJapan',observationSha256:observationHash(row),facts:{id:row.id,artist:row.star,date:row.date,title:'authored'}};
  const args={policy:{grants:[grant],validUntil:'2027-01-01T01:00:00.000Z'},observed:new Map([['fetchIveJapan',[row]]]),
    pending:[row],publicRows:[],quarantined:()=>false,checkedAt:'2027-01-01T00:00:00.000Z',fixture:true};
  assert.equal(prepareReview(args).counts.eligible,1);
  const tests=[
    {pending:[]},
    {publicRows:[row]},
    {observed:new Map([['fetchIveJapan',[row]],['fetchAespaJapan',[row]]])},
    {quarantined:()=>true},
    {pending:[{...row,title:'stale'}]},
    {observed:new Map([['fetchIveJapan',[{...row,status:'withdrawn'}]]])},
    {checkedAt:'2027-07-04T00:00:00.000Z',policy:{...args.policy,validUntil:'2027-07-05T00:00:00.000Z'}},
  ];
  for(const bad of tests) assert.equal(prepareReview({...args,...bad}).projection,null);
  for(const status of ['withdrawn','cancelled','已取消']){
    const terminal={...row,status};
    const g={...grant,observationSha256:observationHash(terminal)};
    assert.equal(prepareReview({...args,policy:{...args.policy,grants:[g]},
      observed:new Map([['fetchIveJapan',[terminal]]]),pending:[terminal]}).projection,null);
  }
});

test('announcement-date providers remain discovery-only even when a proposed approval exists',()=>{
  const n={id:'auto-aespa-jp-fixture',star:'aespa',title:'notice',date:'2027-01-01',city:'東京',location:'Fixture Hall'};
  const t={...n,id:'auto-twice-notice-1',star:'NAYEON'};
  const observed=new Map([['fetchAespaJapan',[n]],['fetchTwiceNotice',[t]]]);
  const requests=approvalRequests(observed,[n,t],()=>false);
  assert.equal(requests.length,2);
  assert(requests.every(x=>x.discoveryOnly===true&&x.noticeDate==='2027-01-01'&&!('date' in x)&&!('venue' in x)));
  const projection=prepareReview({policy:{validUntil:'2027-01-01T01:00:00.000Z',
    grants:[{provider:'fetchAespaJapan',observationSha256:observationHash(n),
      facts:{id:n.id,artist:'aespa',date:n.date,title:'authored'}}]},
    observed,pending:[n,t],publicRows:[],quarantined:()=>false,checkedAt:'2027-01-01T00:00:00.000Z',fixture:true});
  assert.equal(projection.projection,null);
  assert.equal(projection.counts.blocked,1);
});
