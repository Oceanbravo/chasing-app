// Exercise timeline-only data adapters against the public catalog.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const runtime=read('assets/r04-integration.js');
const pure=runtime.slice(runtime.indexOf('  const dayMs='),runtime.indexOf('  // Both axes'));
const {timelineDays,timelineStarts,timelineRows}=new Function('sText','t',pure+
  'return {timelineDays,timelineStarts,timelineRows};')(v=>String(v||'').trim(),key=>key);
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
const rows=timelineRows(events.filter(e=>e.date==='2026-12-19'));
assert.deepEqual(rows.map(r=>r.clock),['14:00','14:40','15:30','16:10']);
assert(rows.every((r,i)=>!i||r.angle-rows[i-1].angle>=32));
assert.deepEqual(timelineRows([{time:'18:00'},{time:'12:00'},{}]).map(r=>r.angle),[180,240,272]);
assert.equal(days.length,604);
console.log('Timeline dates, starts, spacing, unknown times OK');

// Sample the shared projection at the centre, halfway and both edges.
const projection=runtime.slice(runtime.indexOf('  const depth=width'),runtime.indexOf('  let disposeTimeline'));
const bend=new Function(projection+'return bend;')();
for(const width of [350,984]){
  assert.equal(bend(0,width),0);
  const edge=bend(width/2,width);
  assert(edge>width*.07&&edge<width*.12);
  assert.equal(bend(width/4,width),edge/4);
  assert.equal(bend(-width/2,width),edge);
}
assert.equal((runtime.match(/\$\{rail\}/g)||[]).length,2);
assert.match(read('assets/layout.css'),/\.xy-strip \.xy-rail\{[^}]*scaleY\(-1\)/);
