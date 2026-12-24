// 合成邊界驗證，不提供給產品或真實命中報表。
import {preview} from '../scripts/kopis-preview.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const k={mt20id:'TEST01',artists:['IVE'],prfnm:'IVE TEST',prfpdfrom:'2027.01.29',prfpdto:'2027.01.31',verifiedAt:'TEST',prfstate:'공연예정',fcltynm:'KSPO DOME',periods:['future'],links:[]};
const batch={records:[k,{...k,mt20id:'TEST02',prfnm:'aespa TEST',artists:['aespa'],fcltynm:'TEST'}]};
const first=await preview(batch);
assert.equal(first.duplicates[0].possibleIds.length,3);
assert.equal(first.added.length,1);
const prior=()=>readFile(first.dir+'/data/events.json','utf8');
const initial=await prior();
const next=await preview({...batch,afterdate:'20261217'},first.dir);
const merged=JSON.parse(await readFile(next.dir+'/data/events.json'));
assert.equal(merged.events.length,155); // 154（HelloLive 入庫後）+ 1 合成
assert.equal(merged.kopis.length,2);
await assert.rejects(preview({records:[]},next.dir));
assert.equal(await prior(),initial);
console.log('PASS 三場交疊、跨日不拆、重複匯入、空批保護');
