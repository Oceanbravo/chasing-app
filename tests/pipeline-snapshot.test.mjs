// Synthetic fixtures. Every adapter test installs a fake transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, collectSource, dedupe, fetchStarship, fetchBerrizCalendar, matchKnownVenue,
  fetchIveJapan, twiceNoticeToEvents, kopisToEvents, trustedRows } from '../scripts/fetch-events.mjs';
import { checkQueueForGit, reviewReason, validateSnapshot } from '../scripts/pipeline-integrity.mjs';
import { notify } from '../scripts/notify-pending.mjs';
import { buildIcs, calendarBytes, tzToUtc } from '../scripts/generate-calendar-ics.mjs';
import { REGISTRY } from '../data-layer/registry.mjs';
import { identifyArtist, legacyToEvent, normalizeEvent } from '../data-layer/multi-artist.mjs';

const at = '2027-01-01T00:00:00.000Z';
const now = new Date('2027-01-02T00:00:00Z');
const row = (id, props = {}) => ({ id, star:'IVE', title:'SYNTHETIC SHOW', date:'2027-05-12',
  location:'SYNTHETIC HALL', time:'19:00 KST', ...props });
const old = row('synthetic-old');
const fresh = row('auto-x-123', {tags:['自动抓取','待核实']});
const previous = { events:[old], updatedAt:at, autoFetchedAt:at, manualVerifiedAt:at.slice(0,10) };
const cursor = () => ({pendingReview:[],sources:{},xSinceId:'100',xUserId:'1',igLastCheck:at});
const step = (state, providers, extra={}) => build(previous, state, {
  providers, curatedDoc:previous, now, ...extra,
});
const source = async () => [fresh];
const fake = (t, fn) => t.mock.method(globalThis,'fetch',fn);

test('01/02 valid discovery stays pending, duplicate page and reverse completion are byte-stable', async () => {
  const state = cursor();
  const first = await step(state, {slow:async()=>{await new Promise(r=>setTimeout(r,10));return [fresh,fresh]},fast:async()=>[]});
  assert.deepEqual(Object.keys(state.sources),['slow','fast']);
  assert.deepEqual(state.pendingReview,[fresh]);
  assert.deepEqual(first.events,[old]);
  assert.equal(first.autoFetchedAt,now.toISOString());
  const expected = JSON.stringify([first,state]);
  const again = await build(first,state,{curatedDoc:previous,providers:{slow:source,fast:async()=>[]},
    now:new Date('2028-01-01T00:00:00Z')});
  assert.equal(JSON.stringify([again,state]),expected);
});

test('03 zero, skipped, empty+failure and invalid pending never clear a snapshot or advance cursors', async () => {
  const data = cursor();
  for (const providers of [{empty:async()=>[]},{none:async()=>null},
    {fetchX:async draft=>{draft.xSinceId='999';return []},bad:async()=>{throw Error('offline')}}]) {
    await assert.rejects(step(data,providers),/ALL_/);
    assert.deepEqual(data,cursor());
  }
  await assert.rejects(step({...data,pendingReview:{}},{source}),/INVALID_PENDING/);
  await assert.rejects(step(data,{source},{curatedDoc:{events:[]}}),/INVALID_CURATED/);
});

for (const [name, response, reason] of [
  ['04 HTTP 503',()=>new Response('',{status:503}),/HTTP 503/],
  ['05 timeout',()=>{throw new DOMException('synthetic timeout','TimeoutError')},/timeout/i],
  ['06 malformed JSON',()=>new Response('{'),/JSON|Unexpected|property name/i],
  ['07 missing boards',()=>Response.json({}),/BAD_RESPONSE/],
  ['07 missing native ID',()=>Response.json({boards:[{title:'IVE'}]}),/INVALID_BOARD/],
]) test(name+' isolated in the actual Starship adapter', async t=>{
  fake(t, async (_,options)=>{assert.ok(options.signal);return response()});
  const state=cursor();
  await step(state,{fetchStarship,source});
  assert.equal(state.sources.fetchStarship.status,'failed');
  assert.match(state.sources.fetchStarship.errors.join(' '),reason);
  assert.deepEqual(state.pendingReview,[fresh]);
});

test('08/09 missing artist, unknown artist, English names, conflicting IDs and SOLO membership',async()=>{
  const state=cursor();
  const out=await step(state,{unknown:async()=>[row('auto-s-1',{star:'Unknown'})],bad:async()=>[row('auto-s-2',{star:''})]});
  assert.deepEqual(out.events,[old]);
  assert.deepEqual(state.pendingReview.map(e=>e.star),['Unknown']);
  assert.throws(()=>checkQueueForGit(state.pendingReview),/REVIEW_PENDING_IDENTITY/);
  assert.doesNotThrow(()=>checkQueueForGit([row('auto-twice-notice-10',{star:'NAYEON'})]));
  assert.equal(state.sources.bad.status,'failed');
  for (const change of [{star:'Unknown'},{memberIds:['twice-nayeon']},{artistIds:['iu']},{star:'MISAMO'}])
    assert.throws(()=>validateSnapshot([{...old,...change}],'INPUT'),/REVIEW/);
  assert.equal(identifyArtist({englishKeywords:['Winter','Liz','IVE']}).artistId,null);
  assert.equal(identifyArtist({registeredSourceArtistId:'ive',officialAccountArtistId:'aespa'}).basis,'ambiguous');
  assert.deepEqual(normalizeEvent({memberIds:['twice-nayeon']}).artistIds,[]);
  const notices=['SNAYEON SHOWCASE','TWICE TOUR','NAYEON SHOWCASE'].map((title,num)=>
    ({title,num,pubDate:'2027-01-01',url:'https://example.invalid/notice'}));
  assert.deepEqual(twiceNoticeToEvents(notices,now).map(e=>e.star),['NAYEON']);
});

test('09 registry mirrors and member/subunit links are consistent',()=>{
  assert.deepEqual(JSON.parse(readFileSync(new URL('../data-layer/registry.json',import.meta.url))),REGISTRY);
  const members=new Map(REGISTRY.members.map(m=>[m.memberId,m]));
  assert.equal(members.size,REGISTRY.members.length);
  assert.equal(new Set(REGISTRY.artists.map(a=>a.artistId)).size,REGISTRY.artists.length);
  for(const a of REGISTRY.artists){
    const parent=a.parentArtistId || a.artistId;
    for(const id of a.memberIds) assert.equal(members.get(id)?.artistId,parent);
    if(a.type==='subunit') {
      assert.equal(a.followable,false);
      assert.ok(a.memberIds.every(id=>REGISTRY.artists.find(g=>g.artistId===parent).memberIds.includes(id)));
    }
  }
});

test('09 Starship does not confuse LIVE/DIVE/Oliver with IVE',async t=>{
  const calls=[];
  fake(t,async url=>{calls.push(new URL(url).search);return Response.json({boards:[{id:1,title:'DIVE LIVE Oliver concert 2027-05-01'}]})});
  const {items,entry}=await collectSource(fetchStarship);
  const list='?category=notice&page=1&pageSize=20';
  assert.deepEqual(calls.sort(),[list,list+'&search=IVE',list+'&search=KiiiKiii'].sort());
  assert.deepEqual(items,[]);assert.deepEqual(entry.errors,[]);
});

test('10 only exact IDs collapse, similar titles or different providers remain reviewable',async()=>{
  const other={...fresh,id:'auto-yt-123'};
  const state=cursor(),hints=[];
  const result=await step(state,{x:source,y:async()=>[other]},{onReview:(reason,e)=>hints.push([reason,e.id])});
  assert.deepEqual(state.pendingReview,[fresh,other]);
  assert.deepEqual(result.events,[old]);
  assert.equal(hints.length,2);
  assert.equal(hints[0][0],'POSSIBLE_DUPLICATE');
  assert.equal(dedupe([old],[old,fresh,other]).length,3);
  for(const change of [{time:'21:00 KST'},{star:'IU'},{date:'2027-05-13'},{location:'SYNTHETIC TWO'}])
    assert.equal(dedupe([old],[{...fresh,...change}]).length,2);
  assert.equal(reviewReason(old,{...other,time:'21:00 KST'}),'DISTINCT_SESSIONS');
});

test('10 conflicting same ID inside or across sources cannot silently win',async()=>{
  const state=cursor(),collision={...fresh,star:'IU'};
  await assert.rejects(step(state,{one:source,two:async()=>[collision]}),/CONFLICTING_NATIVE_ID/);
  assert.deepEqual(state,cursor());
  await step(state,{bad:async()=>[fresh,collision],good:source});
  assert.equal(state.sources.bad.status,'failed');
  assert.deepEqual(state.pendingReview,[fresh]);
  await assert.rejects(step(state,{bad:async()=>[collision]}),/PENDING_IDENTITY/);
  assert.deepEqual(state.pendingReview,[fresh]);
});

test('11 preserve multi-day ranges, same-day sessions, labels and unknown times',()=>{
  const k={mt20id:'SYN01',prfnm:'SYNTHETIC',prfpdfrom:'2027.05.01',prfpdto:'2027.05.04',artists:['IVE']};
  const list=kopisToEvents([k,{...k,prfpdto:'2027.04.29'},{...k,prfpdfrom:'2027.02.29'}]);
  assert.equal(list.length,1);assert.equal(list[0].endDate,'2027-05-04');
  assert.equal(list[0].time,'未公布');assert.equal(list[0].sessions,undefined);
  const show={...old,sessions:[{label:'A',start_time:'13:00'},{label:'B',start_time:null}]};
  const view=legacyToEvent(show);
  assert.deepEqual(view.sessions.map(s=>s.startTime),['13:00',null]);
  assert.equal(new Set(view.sessions.map(s=>s.sessionId)).size,2);
  assert.throws(()=>trustedRows([show],[old]),/MISSING_SESSION/);
  assert.throws(()=>trustedRows([show],[{...show,sessions:[{label:'A',start_time:'25:90'}]}]),/SESSION/);
});

test('12/13/14/15 changed date, time, zone, venue, artist and cancellation need a trusted row',async()=>{
  for (const change of [{date:'2027-05-13'},{time:'21:00 KST'},{location:'OTHER'},{star:'IU'},{status:'cancelled'}]){
    const changed={...old,...change};
    const hints=[];
    const result=await step(cursor(),{feed:async()=>[changed]},{onReview:r=>hints.push(r)});
    assert.deepEqual(result.events,[old]);
    assert.equal(hints.length,1);
  }
  const moved={...old,date:'2027-05-13',time:'20:00',timezone:'America/New_York',location:'NEW HALL'};
  assert.deepEqual(trustedRows([old],[moved]),[moved]);
  assert.throws(()=>trustedRows([old],[{...old,star:'IU'}]),/CHANGED_ARTIST/);
  assert.throws(()=>trustedRows([old],[{...old,status:'cancelled'}]),/CANCELLATION/);
  const verified={...old,status:'cancelled',verifiedAt:'2027-01-02',official_url:'https://example.invalid/notice'};
  assert.deepEqual(trustedRows([old],[verified]),[verified]);
  assert.match(buildIcs([verified],['IVE'],'2027-01-01','20270102T000000Z'),/STATUS:CANCELLED/);
});

test('14 venue is not inferred from a city or conflicting venue hints',()=>{
  assert.equal(matchKnownVenue('高雄 Kaohsiung'),null);
  assert.equal(matchKnownVenue('Tokyo Dome and KSPO'),null);
  assert.equal(matchKnownVenue('高雄國家體育場')[0],'高雄');
  assert.equal(matchKnownVenue('Gocheok 高尺')[0],'首尔');
});

test('15 UTC round trips include DST gaps, folds, half-hour DST, invalid dates and unknown timezone',()=>{
  const utc=(d,t,z)=>tzToUtc(d,t,z)?.toISOString() ?? null;
  assert.equal(utc('2027-01-10','19:00','America/New_York'),'2027-01-11T00:00:00.000Z');
  assert.equal(utc('2027-07-10','19:00','America/New_York'),'2027-07-10T23:00:00.000Z');
  assert.equal(utc('2027-03-14','02:30','America/New_York'),null);
  assert.equal(utc('2027-11-07','01:30','America/New_York'),null);
  assert.equal(utc('2027-04-04','01:45','Australia/Lord_Howe'),null);
  assert.equal(utc('2027-01-10','00:30','Asia/Tokyo'),'2027-01-09T15:30:00.000Z');
  assert.equal(utc('2027-02-29','00:30','Asia/Tokyo'),null);
  for(const zone of [undefined,'Missing/Zone','CST']){
    const ics=buildIcs([{...old,time:'19:00',timezone:zone}],['IVE'],'2027-01-01','20270102T000000Z');
    assert.doesNotMatch(ics,/DTSTART:/);assert.match(ics,/DTSTART;VALUE=DATE:20270512/);
  }
});

test('15 calendar reuses stable bytes for metadata-only changes and expires only at date boundary',()=>{
  const sub={artists:['IVE']},today='2027-05-12';
  const prior=calendarBytes(previous,sub,today);
  const next={...previous,updatedAt:now.toISOString()};
  assert.equal(calendarBytes(next,sub,today,prior),prior);
  assert.doesNotMatch(calendarBytes(next,sub,'2027-05-13',prior),/BEGIN:VEVENT/);
  assert.match(calendarBytes({...next,events:[{...old,time:'18:00 JST'}]},sub,today,prior),/DTSTART:20270512T090000Z/);
});

test('18 isolated drafts and partial source errors retain old queue, cursors and healthy observations',async t=>{
  const state=cursor();
  const queued=row('auto-x-999');
  state.pendingReview=[queued];
  fake(t,async url=>url.includes('communityId=7') ? Response.json({data:[{
    id:'SYN02',type:'CONCERT',title:'SYNTHETIC',isAllDay:true,startDate:'2099-12-31T15:00:00Z'},
    {type:'CONCERT',title:'INVALID'}]}) : new Response('',{status:503}));
  const result=await step(state,{fetchBerrizCalendar,fetchX:async draft=>{
    draft.xSinceId='999';draft.pendingReview.length=0;throw Error('timeout');
  },fetchInstagram:async draft=>{draft.igLastCheck=now.toISOString();return []}});
  assert.deepEqual(result.events,[old]);
  assert.equal(state.sources.fetchBerrizCalendar.status,'partial');
  assert.ok(state.sources.fetchBerrizCalendar.partialErrors.length);
  assert.equal(state.pendingReview.length,2);
  assert.equal(state.pendingReview[1].date,'2100-01-01');
  assert.equal(state.pendingReview[1].time,'未公布');
  assert.equal(state.xSinceId,'100');assert.equal(state.igLastCheck,at);
});

test('19/20 lost row, bogus date, self-approved, disguised pending and case collision',async()=>{
  const backup={...old,id:'auto-x-222',date:'2026-01-01'};
  const state=cursor();
  const out=await build({...previous,events:[backup,old]},state,{curatedDoc:previous,
    providers:{feed:async()=>[{...backup,title:'UNREVIEWED'}]},now});
  assert.deepEqual(out.events,[backup,old]);
  for (const extra of [{date:'2027-02-29'},{id:'bad id'},{title:' '},{admission:'ALLOW'},
      {tags:['待核实']},{id:old.id.toUpperCase()},{id:'nayeon-mg-tokyo-20270123'}])
    assert.throws(()=>trustedRows([old],[old,row('synthetic-new',extra)]),/INVALID_CURATED/);
});

test('18 HTTP failure requires explicit rejection evidence before a mock retry',async t=>{
  const state={pendingReview:[fresh]};
  let count=0,claimed=false;
  fake(t,async()=>new Response('',{status:++count===1?503:200}));
  const adapter={
    claim(){if(claimed)return 'unknown';claimed=true;return 'claimed';},
    async send(){return (await fetch('https://example.invalid/hook')).ok?'confirmed':'unknown';},
    confirm(){return true;},
  };
  await notify(state,adapter);
  await notify(state,adapter);
  assert.equal(state.notifiedPendingIds,undefined);assert.equal(count,1);
  // Simulate manual confirmation of non-delivery. No implicit 503 retry.
  claimed=false;
  await notify(state,adapter);
  await notify(state,adapter);
  assert.deepEqual(state.notifiedPendingIds,[fresh.id]);assert.equal(count,2);
});

test('11 Japan notice keeps same-day slots on reordered pages and never invents time',async t=>{
  const list='IVE JAPAN OFFICIAL SITE entry_list <a href="newsShw.php?cd=OF111">INFO 2099.01.01 公演</a>';
  const details=['●2099年1月2日 開演 13:00 JST','●2099年1月2日 開演 17:00 JST','●2099年1月3日'];
  let page=details;
  fake(t, async url=>new Response(url.includes('newsLis') ? list : page.map(s=>'<p>'+s+'</p>').join('')));
  const first=await fetchIveJapan();
  assert.deepEqual(first.map(e=>e.time),['13:00 JST','17:00 JST','未公布']);
  assert.equal(new Set(first.map(e=>e.id)).size,3);
  assert.equal(first[2].id,'auto-ivejp-OF111-2099-01-03');
  page=[...details,details[0]].reverse();
  const second=await fetchIveJapan();
  assert.deepEqual(second.map(e=>e.id).sort(),first.map(e=>e.id).sort());
});

test('12 verified single-session cancellation preserves siblings and requires evidence',()=>{
  const show={...old,sessions:[{label:'A',start_time:'13:00'},{label:'B',start_time:'18:00'}]};
  const updated={...show,sessions:[{...show.sessions[0],status:'cancelled'},show.sessions[1]]};
  assert.throws(()=>trustedRows([show],[updated]),/CANCELLATION/);
  const confirmed={...updated,verifiedAt:'2027-01-01',sourceUrl:'https://example.invalid/post'};
  const [next]=trustedRows([show],[confirmed]);
  assert.equal(next.sessions[0].status,'cancelled');
  assert.deepEqual(next.sessions[1],show.sessions[1]);
  assert.equal(next.id,old.id);
});

test('13/14 revised pending entry loses only its own stale acknowledgement',async()=>{
  const other=row('auto-yt-123');
  const state={...cursor(),pendingReview:[fresh,other],notifiedPendingIds:[fresh.id,other.id]};
  const feed=async()=>[{...fresh,date:'2027-05-14',location:'SYNTHETIC TWO'}];
  const result=await step(state,{feed});
  assert.deepEqual(result.events,[old]);
  assert.equal(state.pendingReview.find(e=>e.id===fresh.id).date,'2027-05-14');
  assert.deepEqual(state.notifiedPendingIds,[other.id]);
  state.notifiedPendingIds.push(fresh.id);
  await step(state,{feed});
  assert.deepEqual(state.notifiedPendingIds,[other.id,fresh.id]);
});

test('06 malformed parser input is never copied into status diagnostics',async t=>{
  fake(t,async()=>new Response('NOT_JSON_SYNTHETIC_MARKER'));
  const report=await collectSource(fetchStarship);
  assert.match(report.entry.errors[0],/INVALID_JSON/);
  assert.doesNotMatch(JSON.stringify(report),/SYNTHETIC_MARKER/);
});

test('15 doors do not imply a show time, explicit opening act times win over admission times',()=>{
  const ics=time=>buildIcs([{...old,time,timezone:'Asia/Tokyo'}],['IVE'],'2027-01-01','20270102T000000Z');
  assert.doesNotMatch(ics('開場 17:00，開演未公布'),/DTSTART:/);
  assert.doesNotMatch(ics('Doors 17:00'),/DTSTART:/);
  assert.match(ics('開場 17:00，開演 19:00'),/DTSTART:20270512T100000Z/);
});

test('18 fully read, non-event social pages keep rate-limit checkpoints but never count as event success',async t=>{
  const env={X_BEARER_TOKEN:'synthetic-x',APIFY_TOKEN:'synthetic-ig',IG_CHECK_INTERVAL_HOURS:'2'};
  const initial=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  let adapter;
  try {
    Object.assign(process.env,env);
    adapter=await import('../scripts/fetch-events.mjs?synthetic-social');
  } finally {
    for(const [key,value] of Object.entries(initial)) {
      if(value===undefined) delete process.env[key]; else process.env[key]=value;
    }
  }
  const wait=globalThis.setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>wait(fn,ms===15000?0:ms,...args));
  let posts=0;
  fake(t,async (url,options)=>{
    if(url.startsWith('https://api.x.com/')) return Response.json({data:[{id:'654',text:'unrelated'}]});
    if(options.method==='POST') { posts++;return Response.json({data:{id:'fake',defaultDatasetId:'sample'}}); }
    if(url.includes('/actor-runs/'))return Response.json({data:{status:'SUCCEEDED'}});
    if(url.includes('/datasets/'))return Response.json([{caption:'no events here'}]);
    throw Error('unexpected synthetic endpoint');
  });
  const providers={fetchX:adapter.fetchX,fetchInstagram:adapter.fetchInstagram,source};
  const state={...cursor(),igLastCheck:null};
  const first=await adapter.build(previous,state,{providers,curatedDoc:previous,now});
  assert.equal(state.sources.fetchX.status,'empty');assert.equal(state.sources.fetchInstagram.status,'empty');
  assert.equal(state.xSinceId,'654');assert.ok(state.igLastCheck);
  assert.deepEqual(state.pendingReview,[fresh]);
  const before=JSON.stringify([first,state]);
  const repeat=await adapter.build(first,state,{providers,curatedDoc:previous,now:new Date(+now+30000)});
  assert.equal(posts,1);
  assert.equal(JSON.stringify([repeat,state]),before);
  const untouched=cursor();
  await assert.rejects(adapter.build(previous,untouched,{providers:{fetchX:adapter.fetchX},curatedDoc:previous}),/ALL_EMPTY/);
  assert.deepEqual(untouched,cursor());
});

test('18 single failed detail does not suppress a valid sibling in the same source',async t=>{
  fake(t,async url=>{
    if (url.includes('boards?')) return Response.json({boards:[{id:10,title:'IVE'},{id:11,title:'IVE'}]});
    if (url.includes('boards/10?')) return new Response('',{status:503});
    return Response.json({title:'IVE concert 2099-03-03',desc:'SYNTHETIC'});
  });
  const state=cursor();
  const result=await step(state,{fetchStarship,source});
  assert.equal(state.sources.fetchStarship.status,'partial');
  assert.equal(state.sources.fetchStarship.count,1);
  assert.match(state.sources.fetchStarship.partialErrors[0].error,/HTTP 503/);
  assert.ok(state.pendingReview.some(r=>r.id==='auto-starship-11'));
  assert.deepEqual(result.events,[old]);
});

test('three search lists collapse only identical native board IDs and fetch one KiiiKiii detail',async t=>{
  const detail=[];
  fake(t,async url=>{
    if(url.includes('boards?'))return Response.json({boards:[{id:44,title:'KiiiKiii exhibition'}]});
    detail.push(new URL(url).pathname);
    return Response.json({title:'KiiiKiii exhibition 2099-05-03',desc:'SYNTHETIC'});
  });
  const {items,entry}=await collectSource(fetchStarship);
  assert.deepEqual(detail,['/api/boards/44']);
  assert.deepEqual(entry.errors,[]);
  assert.deepEqual(items.map(e=>[e.id,e.star]),[['auto-starship-44','KiiiKiii']]);
});

test('conflicting boards and joint billing never silently select a star',async t=>{
  let mode='different',details=0;
  fake(t,async url=>{
    if(!url.includes('boards?'))details++;
    const title=mode==='different'?(url.includes('search=IVE')?'IVE':'KiiiKiii'):'IVE + KiiiKiii';
    return Response.json({boards:[{id:22,title}]});
  });
  const conflict=await collectSource(fetchStarship);
  assert.deepEqual(conflict.items,[]);
  assert.match(conflict.entry.errors.join(),/BOARD_CONFLICT/);
  mode='joint';
  const joint=await collectSource(fetchStarship);
  assert.deepEqual(joint.items,[]);
  assert.match(joint.entry.partialErrors[0].error,/REVIEW_IDENTITY/);
  assert.equal(details,0);
});

test('stale primary list preserves the #106 source-failed alert exactly once',async t=>{
  fake(t,async()=>Response.json({boards:[{id:77,title:'SYNTHETIC',date:'2000.01.01'}]}));
  const state=cursor();
  await step(state,{fetchStarship,source});
  const entry=state.sources.fetchStarship;
  assert.equal(entry.status,'failed');
  assert.match(entry.errors.join(),/45/);
  assert.equal(entry.partialErrors.filter(p=>p.kind==='source-failed').length,1);
});
