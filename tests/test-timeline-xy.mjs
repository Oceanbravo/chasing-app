// Exercise timeline-only data adapters against the public catalog.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const runtime=read('assets/r04-integration.js');
const pure=runtime.slice(runtime.indexOf('  const dayMs='),runtime.indexOf('  function timelineTrack'));
const {timelineDays,timelineStarts,timelineGap}=new Function('sText','t',pure+
  'return {timelineDays,timelineStarts,timelineGap};')(v=>String(v||'').trim(),key=>key);
const events=JSON.parse(read('data/events.json')).events;
const days=timelineDays(events.map(e=>e.date),'2026-12-26');
assert(days.includes('2026-12-25')&&days.includes('2026-12-26'));
assert(days.every((d,i)=>!i||Date.parse(d)-Date.parse(days[i-1])===86400000));
const starts=date=>events.filter(e=>e.date===date).flatMap(timelineStarts);
assert.deepEqual(starts('2026-12-19').map(x=>x.minute),[840,880,930,970]);
assert(starts('2026-12-19').every(x=>x.zone==='時區待確認'));
assert.equal(starts('2027-01-23').length,0);
assert.deepEqual(starts('2027-01-10').map(x=>[x.minute,x.zone]),[[1080,'ICT']]);
assert.deepEqual(starts('2027-07-03').map(x=>[x.minute,x.zone]),[[1020,'JST']]);
assert(timelineGap(1)>0&&timelineGap(40)<timelineGap(50));
assert.equal(timelineGap(180),timelineGap(600));
console.log('Timeline: civil dates, session times, unknown times, local starts, compressed gaps');
