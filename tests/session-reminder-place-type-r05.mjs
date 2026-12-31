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
const blanks = [9,10,11,12,13,32,0x85,0xa0,0x1680,
  ...Array.from({length:11},(_,i)=>0x2000+i),0x2028,0x2029,0x202f,0x205f,0x3000,0xfeff];
for (const field of ['city','location']) {
  for (const cp of [...blanks,null]) {
    const value=cp===null?String.fromCodePoint(...blanks):String.fromCodePoint(cp);
    const event=legacyToEvent({...base,[field]:value});
    const label=field+' '+(cp===null?'mixed':'U+'+cp.toString(16));
    await test(label+' prior',good,event);
    await test(label+' current',event,good);
  }
  const text=legacyToEvent({...base,[field]:'서울\u0085São Paulo　東京'});
  await test(field+' internal whitespace',text,text,true);
}
await test('known Unicode city and venue',good,good,true);
const missing=legacyToEvent({...base,city:undefined,location:undefined});
await test('missing locations remain unknown, no invented values',missing,missing,true);
const nullPlaces=legacyToEvent({...base,city:null,location:null});
await test('explicit null locations remain compatible',nullPlaces,nullPlaces,true);
const changed=legacyToEvent({...base,city:'大阪',location:'別会場',date:'2027-03-15'});
await test('each valid internally consistent snapshot can carry official update',changed,good,true);
console.log(`${pass} PASS / ${fail} FAIL`);process.exitCode=fail?1:0;
