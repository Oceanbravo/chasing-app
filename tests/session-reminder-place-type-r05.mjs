import assert from 'node:assert/strict';
import { legacyToEvent, dispatchReminder } from '../data-layer/multi-artist.mjs';
const base = {id:'qa-show',star:'IVE',title:'QA',date:'2027-03-14',city:'東京',location:'会場',sessions:[{label:'slot',start_time:'17:00'}]};
const good=legacyToEvent(base), pair={eventId:good.eventId,sessionId:good.sessions[0].sessionId};
const ref={snapshotId:'ref',source:'historical-snapshot',capturedAt:'2026-12-01T00:00:00Z'};
let pass=0,fail=0;
async function test(name,current,prior,expected=false) {
  let calls=0;
  try {
    const r=await dispatchReminder({events:[current]},{...pair,historicalSnapshot:ref},()=>++calls,{trustedSnapshots:[{...ref,event:prior}]});
    assert.equal(r.dispatched,expected);assert.equal(calls,expected?1:0);
    if(!expected)assert.equal(r.verdict.errorCode,'SESSION_RECONFIRM_REQUIRED');
    console.log('PASS',name);pass++;
  } catch(e){console.log('FAIL',name,e.message);fail++;}
}
for(const [field,value] of [['city',42],['location',false],['city',{}],['location',[]],['city','  '],['location','']]) {
  const mapped=legacyToEvent({...base,[field]:value});
  // Also simulate a hand-built raw/projected/child-consistent payload, not only the mapper.
  const key=field==='city'?'city':'venue';
  const manual={...good,[key]:value,legacy:{...good.legacy,[field]:value},sessions:[{...good.sessions[0],[key]:value}]};
  for(const [how,event] of [['mapped',mapped],['manual',manual]]) {
    await test(`${field}=${JSON.stringify(value)} ${how} current`,event,good);
    await test(`${field}=${JSON.stringify(value)} ${how} prior`,good,event);
  }
}
await test('known Unicode city and venue',good,good,true);
const missing=legacyToEvent({...base,city:undefined,location:undefined});
await test('missing locations remain unknown, no invented values',missing,missing,true);
const nullPlaces=legacyToEvent({...base,city:null,location:null});
await test('explicit null locations remain compatible',nullPlaces,nullPlaces,true);
const changed=legacyToEvent({...base,city:'大阪',location:'別会場',date:'2027-03-15'});
await test('each valid internally consistent snapshot can carry official update',changed,good,true);
console.log(`${pass} PASS / ${fail} FAIL`);process.exitCode=fail?1:0;
