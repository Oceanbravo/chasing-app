import assert from 'node:assert/strict';
import {legacyToEvent,dispatchReminder} from '../data-layer/multi-artist.mjs';
const make=(date='2027-03-14',time='17:00')=>legacyToEvent({id:'qa-show',star:'IVE',title:'QA',date,city:'Tokyo',location:'Fixture',sessions:[{label:'slot',start_time:time}]});
const now=make();const ref={snapshotId:'ref',source:'historical-snapshot',capturedAt:'2026-12-01T00:00:00Z'},pair={eventId:now.eventId,sessionId:now.sessions[0].sessionId};
let p=0,f=0;
async function check(name,current,prior,ok=false){let calls=0;try{const r=await dispatchReminder({events:[current]},{...pair,historicalSnapshot:ref},()=>++calls,{trustedSnapshots:[{...ref,event:prior}]});assert.equal(r.dispatched,ok);assert.equal(calls,ok?1:0);if(!ok)assert.equal(r.verdict.ok,false);console.log('PASS',name);p++;}catch(e){console.log('FAIL',name,e.message);f++;}}
const badParent={...now,legacy:{...now.legacy,date:'2027-03-13'}};
await check('QA raw parent date conflict in trusted prior',now,badParent);
await check('QA raw parent date conflict in current catalog',badParent,now);
await check('raw father identity mismatch with projected ID',now,{...now,legacy:{...now.legacy,id:'other-show'}});
await check('raw parent venue and projection disagree',now,{...now,legacy:{...now.legacy,location:'Other'}});
await check('raw parent city and projection disagree',{...now,legacy:{...now.legacy,city:'Osaka'}},now);
await check('projected child venue conflicts with proven raw parent',now,{...now,sessions:[{...now.sessions[0],venue:'Other'}]});
await check('nonexistent matching parent date rejected',make('2027-02-30'),make('2027-02-30'));
await check('valid current and trusted prior remain allowed',now,now,true);
await check('confirmed unique slot time update still dispatches',now,make('2027-03-14','13:00'),true);
await check('consistent official date update preserves unique identity',now,make('2027-03-13'),true);
console.log(p+' PASS / '+f+' FAIL');process.exitCode=f?1:0;
