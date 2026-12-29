// 合成邊界驗證，不提供給產品或真實命中報表。
import {preview} from '../scripts/kopis-preview.mjs';
import assert from 'node:assert/strict';
import {readFile,rm,writeFile} from 'node:fs/promises';
const k={mt20id:'TEST01',artists:['IVE'],prfnm:'IVE TEST',prfpdfrom:'2027.01.29',prfpdto:'2027.01.31',verifiedAt:'TEST',prfstate:'공연예정',fcltynm:'KSPO DOME',periods:['future'],links:[]};
const batch={records:[k,{...k,mt20id:'TEST02',prfnm:'aespa TEST',artists:['aespa'],fcltynm:'TEST'}]};
const dirs=[];
try {
  const first=await preview(batch);
  dirs.push(first.dir);
  assert.equal(first.duplicates[0].possibleIds.length,3);
  assert.equal(first.added.length,1);
  const prior=()=>readFile(first.dir+'/data/events.json','utf8');
  const initial=await prior();
  const next=await preview({...batch,afterdate:'20261217'},first.dir);
  dirs.push(next.dir);
  const merged=JSON.parse(await readFile(next.dir+'/data/events.json'));
  const source=JSON.parse(await readFile(new URL('../data/events.json',import.meta.url))).events;
  const curated=JSON.parse(await readFile(new URL('../data/curated-events.json',import.meta.url))).events;
  assert.deepEqual(source.map(e=>e.id).sort(),curated.map(e=>e.id).sort());
  assert.equal(new Set(merged.events.map(e=>e.id)).size,merged.events.length);
  assert.equal(merged.events.length,source.length+1);
  assert.deepEqual(merged.events.slice(0,-1),source);
  assert.deepEqual(first.added,['auto-kopis-TEST02']);
  assert.equal(merged.events.at(-1).id,first.added[0]);
  assert.equal(merged.events.at(-1).endDate,'2027-01-31');
  assert.equal(await readFile(next.dir+'/data/events.json','utf8'),initial);
  assert.equal(merged.kopis.length,2);
  const meta=dir=>readFile(dir+'/data/state.json','utf8');
  assert.equal(await meta(next.dir),await meta(first.dir));
  const revision=await preview({records:[{...batch.records[1],prfnm:'Revised synthetic'}]},next.dir);
  dirs.push(revision.dir);
  const revised=JSON.parse(await readFile(revision.dir+'/data/events.json'));
  assert.equal(revised.events.at(-1).title,'Revised synthetic');
  assert.notEqual(JSON.parse(await meta(revision.dir)).eventsSHA256,JSON.parse(await meta(first.dir)).eventsSHA256);
  await writeFile(revision.dir+'/data/state.json','{}');
  await assert.rejects(preview(batch,revision.dir),/STATE_MISMATCH/);
  await assert.rejects(preview({records:[]},next.dir));
  assert.equal(await prior(),initial);
  console.log('PASS 三場交疊、跨日不拆、重複匯入、空批保護');
} finally {
  for(const dir of dirs) await rm(dir,{recursive:true,force:true});
}
