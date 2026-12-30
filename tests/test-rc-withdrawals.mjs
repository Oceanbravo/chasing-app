// All test rows are invented. Existing signed documents are validated in memory only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=f=>import(pathToFileURL(resolve(f)));
const {updatePublicCatalog,PUBLISHED_SNAPSHOT_SOURCE_ID:sourceId,publicationBlock}=await load('data-layer/adapter.mjs');
const {FOUNDER_DECISION,FOUNDER_LEDGER,validateFounderApproved}=await load('assets/founder-approved.mjs');
const {trustedRows,build}=await load('scripts/fetch-events.mjs');
const {checkQueueForGit,validateSnapshot}=await load('scripts/pipeline-integrity.mjs');
const {calendarSnapshot}=await load('scripts/generate-calendar-ics.mjs');
const raw=n=>JSON.parse(fs.readFileSync('data/'+n+'.json'));
const doc=raw('events'),master=raw('curated-events'),signed=raw('founder-approved');
const approved=validateFounderApproved(signed);
assert.equal(approved.length,1);
const reserved=Object.keys(FOUNDER_LEDGER);
const {isHoldEventId}=await load('assets/founder-approved.mjs');
const dates=new Map(master.events.filter(e=>isHoldEventId(e.id)).map(e=>[e.id,e.date]));
const held=[...dates.keys()];
assert.equal(held.length,4);
const row=(id,star='IVE',date='2099-05-01')=>({id,star,date,title:'SYNTHETIC'});
const current=doc.events;
const run=(events,internalEvents=[],admissionLedger=null,previous=null)=>updatePublicCatalog(previous,{sourceId,data:{events}},{internalEvents,admissionLedger});
const old=[...current,...held.map(id=>row(id,'aespa',dates.get(id)))];
const book=[FOUNDER_DECISION.decisionId];
for(const input of [old,current]){
 for(const [extra,ledger,count] of [[approved,book,186],[approved,[],185],[approved,['wrong'],185],[[],null,185]]){
    const result=run(input,extra,ledger);
    assert.ok(result.ok);
    assert.equal(result.catalog.events.length,count);
    assert.equal(new Set(result.catalog.events.map(e=>e.eventId)).size,count);
    assert.ok(result.catalog.events.every(e=>!held.includes(e.eventId)));
 }
}
console.log('PASS legacy overlap and clean snapshot, authorized, absent, bad and no ledger');
const visible=run(current,approved,book).catalog;
for(const invalid of [[],[current[0],current[0]],[current[0],{...current[0],id:current[0].id.toUpperCase()}],
  [{...current[0],admission:'ALLOW'}],[{...current[0],star:'unregistered'}]]){
  const r=run(invalid,approved,book,visible);
  assert.equal(r.ok,false);assert.equal(r.catalog,visible);
}
console.log('PASS empty, exact duplicate, folded duplicate, fake proof and unknown identities rejected; retained prior catalog');
const solo=reserved.find(k=>!held.includes(k));
const collision=[...current,row(solo)];
assert.equal(run(collision).catalog.events.length,185);
const restored=run(collision,approved,book).catalog.events.filter(e=>e.eventId===solo);
assert.equal(restored.length,1);assert.notEqual(restored[0].title,'SYNTHETIC');
const bogus=structuredClone(signed);
bogus.events[0].admission='PENDING';
assert.equal(validateFounderApproved(bogus),null);
assert.throws(()=>calendarSnapshot(doc,bogus),/INVALID_LEDGER/);
console.log('PASS reserved identity cannot spoof signed row; malformed ledger rejected');
assert.deepEqual(trustedRows(current,master.events),current);
assert.throws(()=>validateSnapshot(old,'INVALID'),/FOUNDER_HOLD/);
for(const [idx,id] of held.entries()){
  const date=dates.get(id);
  for(const invalid of [row(id.toUpperCase()),row('synthetic-alt-'+idx,'aespa',date),
      {...row('synthetic-multi-'+idx,'aespa','2026-12-01'),sessions:[{date}]},
      {...row('synthetic-range-'+idx,'aespa','2026-12-01'),endDate:date}]){
    assert.equal(publicationBlock(invalid),'FOUNDER_HOLD');
    assert.throws(()=>trustedRows([current[0]],[current[0],invalid]),/FOUNDER_HOLD/);
    assert.throws(()=>checkQueueForGit([invalid]),/PENDING_IDENTITY/);
  }
}
assert.equal(publicationBlock(row('synthetic-ordinary','aespa')),null);
console.log('PASS held aliases, case, sessions, spans, queue and unrelated positive control');
const prohibited=['ive-sg-1223','ive-minive-hk-1204','auto-berriz-cal-6b07a23690ffb213e402bf5d','auto-berriz-cal-6b18bbf102675887c25a518c'];
for(const id of prohibited){
  const r=row(id.toUpperCase());
  assert.equal(publicationBlock(r),'HISTORICAL_HOLD');
  assert.throws(()=>checkQueueForGit([r]));
  assert.throws(()=>trustedRows([current[0]],[current[0],r]),/HISTORICAL_HOLD/);
}
console.log('PASS historical uppercase withdrawals stop before staging');
const state=raw('state'),before=structuredClone(state);
await assert.rejects(build(doc,state,{curatedDoc:master,providers:{one:async()=>[row(current[0].id.toUpperCase())]}}),/ID_CASE_CONFLICT/);
await assert.rejects(build(doc,state,{curatedDoc:master,providers:{one:async()=>[row(prohibited[0])]}}),/ALL_EXCLUDED/);
assert.deepEqual(state,before);
console.log('PASS no cursor advance on folded provider conflict or fully excluded batch');
