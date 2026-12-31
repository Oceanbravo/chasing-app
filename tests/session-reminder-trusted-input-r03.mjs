import assert from 'node:assert/strict';
import {legacyToEvent,dispatchReminder} from '../data-layer/multi-artist.mjs';
const now=legacyToEvent({id:'qa-show',star:'IVE',title:'QA',date:'2027-03-14',sessions:[{label:'slot',start_time:'17:00'}]});
const snap={snapshotId:'ref',source:'historical-snapshot',capturedAt:'2026-12-01T00:00:00Z'};
const good={...snap,event:now};
const pair={eventId:now.eventId,sessionId:now.sessions[0].sessionId};
let pass=0,fail=0;
async function check(name,request,records,current=now,expected=false){
 let calls=0;try{
 const r=await dispatchReminder({events:[current]},{...pair,historicalSnapshot:request},()=>++calls,{trustedSnapshots:records});
 assert.equal(r.dispatched,expected);assert.equal(calls,expected?1:0);if(!expected)assert.equal(r.verdict.ok,false);
 console.log('PASS',name);pass++;
 }catch(e){console.log('FAIL',name,e.message);fail++;}
}
await check('N2 wrong source in trusted record',snap,[{...good,source:'self'}]);
await check('N3 illegal matching capturedAt', {...snap,capturedAt:'not-a-date'},[{...good,capturedAt:'not-a-date'}]);
await check('N3 nonexistent calendar date normalized by Date.parse',{...snap,capturedAt:'2026-02-30'},[{...good,capturedAt:'2026-02-30'}]);
await check('N4 contradictory legacy source vs projection',snap,[{...good,event:{...now,legacy:{...now.legacy,sessions:[{label:'other',start_time:'13:00'}]}}}]);
await check('N4 same derived ID but projected time contradicts raw',snap,[{...good,event:{...now,sessions:[{...now.sessions[0],startTime:'13:00'}]}}]);
await check('malformed prior sessions null returns explicit refusal',snap,[{...good,event:{...now,sessions:[null]}}]);
await check('malformed current sessions null returns explicit refusal',snap,[good],{...now,sessions:[null]});
await check('malformed trusted list object returns explicit refusal',snap,{record:good});
await check('valid trusted record stays dispatchable',snap,[good],now,true);
await check('legacy historical ISO date only remains supported',{...snap,capturedAt:'2026-12-01'},[{...good,capturedAt:'2026-12-01'}],now,true);
console.log(pass+' PASS / '+fail+' FAIL');process.exitCode=fail?1:0;
