'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ui=require('../assets/ui-v2-contract.js');
test('provider missing, duplicate blocked, late publish ignored',()=>{
  assert.equal(ui.read().account.auth,'unavailable');
  assert.equal(ui.hasAction('login'),false);
  const a=ui.attach('account',{version:1});
  assert.throws(()=>ui.attach('account',{version:1}));
  a.detach();assert.equal(a.publish({auth:'signed-in',sync:'synced'}),false);
  assert.equal(ui.read().account.auth,'unavailable');
});
test('confirmed snapshots only; no mutation, orphan artists or duplicate sessions',()=>{
  const c=ui.attach('catalog',{version:1});
  const input={artists:[{id:'ive',name:'IVE',members:[{name:'YUJIN',nameZhHant:'安俞真'}]},{id:'bad id',name:'not admitted'}],
    events:[{eventId:'event-1',artistIds:['ive','unknown','ive'],sessions:[{id:'s1',label:'Stage',artistIds:['ive']},{id:'s1',label:'Duplicate'}]}]};
  assert.equal(c.publish(input),true);
  input.artists[0].name='changed without publication';
  const one=ui.read().catalog;one.artists.get('ive').members[0].nameZhHant='unpublished';one.events.get('event-1').sessions[0].label='changed';
  // 測試跟上 P0-1 子場次契約（RC2-CLOSURE 87658f70：note/startTime/timezone，unknown=null）；仍 deepStrictEqual 全欄，未降斷言。
  assert.deepEqual(ui.read().catalog.events.get('event-1'),{artistIds:['ive'],sessions:[{id:'s1',label:'Stage',timeLabel:'',note:'',startTime:null,timezone:null,artistIds:['ive']}],change:null});
  assert.equal(ui.read().catalog.artists.get('ive').name,'IVE');
  assert.deepEqual(ui.read().catalog.artists.get('ive').members,[{name:'YUJIN',nameZhHant:'安俞真'}]);
  c.detach();
});
test('action resolve does not mark success; only verified publish updates UI state',async()=>{
  const c=ui.attach('catalog',{version:1});c.publish({artists:[{id:'ive',name:'IVE'}],events:[{eventId:'event-1',artistIds:['ive'],sessions:[{id:'s1',label:'Stage'}]}]});
  const log=[],a=ui.attach('account',{version:1,actions:{login:()=>log.push('login'),retrySync:()=>log.push('retry'),setFollow:p=>log.push(p),setReminder:p=>log.push(p)}});
  a.publish({auth:'signed-out',sync:'synced',followedArtistIds:['foreign'],reminderEventIds:['secret']});
  assert.equal(ui.read().account.sync,'idle');assert.deepEqual(ui.read().account.followedArtistIds,[]);
  await assert.rejects(ui.run('setFollow',{artistId:'ive',enabled:true}));
  await ui.run('login');assert.equal(ui.read().account.auth,'signed-out');
  a.publish({auth:'signed-in',sync:'failed'});
  await assert.rejects(ui.run('login'));await ui.run('retrySync');
  await assert.rejects(ui.run('setFollow',{artistId:'unknown',enabled:true}));
  await ui.run('setFollow',{artistId:'ive',enabled:true});
  await assert.rejects(ui.run('setReminder',{eventId:'event-1',sessionId:'bad',enabled:true}));
  await ui.run('setReminder',{eventId:'event-1',sessionId:'s1',enabled:true});
  assert.deepEqual(log,['login','retry',{artistId:'ive',enabled:true},{eventId:'event-1',sessionId:'s1',enabled:true}]);
  assert.equal(ui.read().account.sync,'failed');assert.deepEqual(ui.read().account.followedArtistIds,[]);
  a.publish({auth:'signed-in',sync:'synced',lastSyncedAt:'2026-12-19T01:00:00Z',followedArtistIds:['ive']});
  assert.equal(ui.read().account.lastSyncedAt,'2026-12-19T01:00:00Z');
  assert.deepEqual(ui.read().account.followedArtistIds,['ive']);
  const pending=ui.run('setFollow',{artistId:'ive',enabled:false});a.detach();
  await assert.rejects(pending);c.detach();
});
test('queued profile callback is not dispatched after sign-out or an account switch',async()=>{
  const calls=[],a=ui.attach('account',{version:1,actions:{editProfile:()=>calls.push('edit')}});
  const publish=(scope)=>a.publish({auth:'signed-in',sessionScope:scope});
  const A=Symbol(), B=Symbol();
  try{
    publish(A);const signedOut=ui.run('editProfile');a.publish({auth:'signed-out'});
    await assert.rejects(signedOut,/Unavailable/);
    publish(A);const relogin=ui.run('editProfile');a.publish({auth:'checking'});publish(A);
    await assert.rejects(relogin,/Unavailable/);
    publish(A);const switched=ui.run('editProfile');publish(B);
    await assert.rejects(switched,/Unavailable/);
    assert.deepEqual(calls,[]);
    assert.equal(ui.read().account.sessionScope,undefined);
    const stable=ui.run('editProfile');a.publish({auth:'signed-in',sessionScope:B,sync:'syncing'});
    await stable;assert.deepEqual(calls,['edit']);
  }finally{a.detach();}
});
test('recheck required state and catalog before dispatch',async()=>{
  const calls=[],a=ui.attach('account',{version:1,actions:{setReminder:p=>calls.push(p),retrySync:()=>calls.push('retry')}});
  const c=ui.attach('catalog',{version:1});
  try{
    a.publish({auth:'signed-in',sync:'failed'});
    c.publish({events:[{eventId:'known',sessions:[{id:'sub',label:'Sub'}]}]});
    await assert.rejects(ui.run('setReminder',{eventId:'unknown',enabled:true}),/Invalid reminder/);
    await assert.rejects(ui.run('setReminder',{eventId:'known',sessionId:'',enabled:true}),/Invalid reminder/);
    assert.deepEqual(calls,[]);
    await ui.run('setReminder',{eventId:'known',enabled:true});
    const removed=ui.run('setReminder',{eventId:'known',sessionId:'sub',enabled:true});
    c.publish({events:[]});
    await assert.rejects(removed,/Invalid reminder/);
    c.publish({events:[{eventId:'known',change:{id:'stop',kind:'cancelled',summary:'Cancelled'}}]});
    await assert.rejects(ui.run('setReminder',{eventId:'known',enabled:true}),/Invalid reminder/);
    const settled=ui.run('retrySync');a.publish({auth:'signed-in',sync:'synced'});
    await assert.rejects(settled,/Unavailable/);
    assert.deepEqual(calls,[{eventId:'known',enabled:true}]);
  }finally{a.detach();c.detach();}
});
