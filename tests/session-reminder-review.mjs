import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {legacyToEvent,normalizeEvent,dispatchReminder,resolveFavorite} from '../data-layer/multi-artist.mjs';
import ui from '../assets/ui-v2-contract.js';
const make=(sessions)=>legacyToEvent({id:'fixture-show',star:'IVE',date:'2027-01-16',title:'Test',sessions});
const slots=(a,b)=>[{label:a,start_time:'13:00'},{label:b,start_time:'17:00'}];
const snap={source:'historical-snapshot',snapshotId:'old',capturedAt:'2026-12-01'};
let calls=0;
const provider=()=>++calls;
for(const [name,rows] of [
 ['repeat',slots('A','A')],['blank',slots(null,' ')],['normalized',slots('Ａ','A ')],
 ['fallback collision',slots(null,'session-1')],
 ['different day',[{label:'X',date:'2027-01-17'}]],['invalid day',[{label:'X',date:'2027-02-29'}]]
]){
 const old=make(rows),event=normalizeEvent(make([...rows].reverse()));
 const eventId=old.eventId;
 for(const {sessionId} of old.sessions){
  for(const historical of [false,true]){
   const copy=structuredClone(event);
   if(historical)for(const s of copy.sessions)delete s.reminderReview; // pre-fix snapshot
   const result=await dispatchReminder({events:historical?[]:[copy]},
     {eventId,sessionId,historicalSnapshot:snap},provider,{trustedSnapshots:[{...snap,event:copy}]});
   assert.equal(result.dispatched,false,name);
   const present=copy.sessions.some(s=>s.sessionId===sessionId);
   assert.equal(result.verdict.errorCode,present?'SESSION_RECONFIRM_REQUIRED':'UNKNOWN_SESSION');
  }
 }
 assert.equal(calls,0);
 assert.equal(resolveFavorite(eventId,[event]).retained,true);
 if(rows[0].date)assert.equal(event.sessions[0].date,null);
 console.log(name,'held');
}
const prior=make(slots('A','A'));
for(const s of prior.sessions)delete s.reminderReview;
const remaining=make([{label:'A',start_time:'17:00'}]);
const historical=await dispatchReminder({events:[remaining]},
 {eventId:prior.eventId,sessionId:prior.sessions[0].sessionId,historicalSnapshot:snap},
 provider,{trustedSnapshots:[{...snap,event:prior}]});
assert.equal(historical.verdict.errorCode,'SESSION_RECONFIRM_REQUIRED');
assert.equal(calls,0);
console.log('prior ambiguity survives a now unique catalog entry');
const rows=slots('first','second'),first=make(rows),next=make(rows.reverse());
const request={eventId:first.eventId,sessionId:first.sessions[0].sessionId};
assert.equal(request.sessionId,next.sessions[1].sessionId);
assert.equal((await dispatchReminder({events:[next]},{...request,historicalSnapshot:snap},provider,{trustedSnapshots:[{...snap,event:first}]})).dispatched,true);
assert.equal((await dispatchReminder({events:[make(slots('A','A'))]},{eventId:first.eventId},provider)).dispatched,true);
assert.equal(calls,2);
const data=JSON.parse(readFileSync(new URL('../data/events.json',import.meta.url)));
for(const row of data.events.filter(x=>x.sessions?.length)){
 const item=makeForOrder(row);
 for(const s of item.sessions){
  assert.equal((await dispatchReminder({events:[item]},{eventId:item.eventId,sessionId:s.sessionId,historicalSnapshot:snap},provider,{trustedSnapshots:[{...snap,event:item}]})).dispatched,true);
  console.log(item.eventId,s.sessionId);
 }
}
function makeForOrder(row){
 const item=legacyToEvent(row),other=legacyToEvent({...row,sessions:[...row.sessions].reverse()});
 assert.deepEqual(item.sessions,[...other.sessions].reverse());
 return item;
}
const c=ui.attach('catalog',{version:1}),a=ui.attach('account',{version:1,actions:{setReminder:provider}});
a.publish({auth:'signed-in',reminderSessionIds:[request]});
const publish=reminderReview=>c.publish({events:[{eventId:request.eventId,sessions:[{id:request.sessionId,label:'first',reminderReview}]}]});
publish(false);
const pending=ui.run('setReminder',{...request,enabled:true});
publish(true);
const count=calls;
await assert.rejects(pending,/SESSION_RECONFIRM_REQUIRED/);
assert.equal(calls,count);
assert.deepEqual(ui.read().account.reminderSessionIds,[request]);
await ui.run('setReminder',{...request,enabled:false});
assert.equal(calls,count+1);
console.log('UI recheck blocked stale enable, preserved old state and allowed removal');
