import assert from 'node:assert';import {mkdtemp,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {publish,readCurrent} from '../lib/publish.mjs';
const policy=JSON.parse(await readFile(new URL('../policy.json',import.meta.url),'utf8'));
const base={source:'official-public',method:'manual-fixture',rights:'self-authored-facts',artist:'IVE',timezone:'Asia/Seoul',venue:'KSPO',ticketUrl:'https://example.com',status:'scheduled'};
const root=await mkdtemp(join(tmpdir(),'autopub-'));
let r=await publish({root,policy,expectedPrev:null,records:[{...base,id:'e1',title:'A',date:'2027-01-01T18:00:00'}]});
assert.equal(r.manifest.count,1); console.log('PASS v1 add');
r=await publish({root,policy,expectedPrev:r.manifest.generation,records:[
 {...base,id:'e1',title:'A2',date:'2027-01-01T19:00:00'},
 {...base,id:'e2',title:'B',date:'2027-01-02T18:00:00',status:'cancelled'},
 {...base,id:'e3',title:'C',date:'2027-01-03T18:00:00',source:'unknown'},
 {...base,id:'aespa-20270306-tokyo',title:'HOLD',date:'2027-03-06T18:00:00'},
 {...base,id:'e4',title:'D',date:'2027-01-04T18:00:00',memberOnly:true},
]});
assert.equal(r.manifest.count,2); assert.equal(r.review.length,1); assert.equal(r.deny.length,2);
let cur=await readCurrent(root); assert.equal(cur.events[0].title,'A2');
const cal=await readFile(join(root,cur.manifest.files.calendar),'utf8');
assert.ok(cal.includes('UID:e1@chasing')&&!cal.includes('UID:e2')); console.log('PASS v2 modify/cancel/review/deny/ics');
await assert.rejects(publish({root,policy,expectedPrev:'stale',records:[{...base,id:'e1',title:'A',date:'2027-01-01T18:00:00'}]}),/CAS/); console.log('PASS CAS');
await assert.rejects(publish({root,policy,expectedPrev:r.manifest.generation,failAt:'before-switch',records:[{...base,id:'e9',title:'X',date:'2027-02-01T18:00:00'}]}),/interrupt/);
cur=await readCurrent(root); assert.equal(cur.manifest.count,2); console.log('PASS interrupt keeps prev');
await assert.rejects(publish({root,policy,expectedPrev:r.manifest.generation,failAt:'before-write',records:[{...base,id:'e1',title:'A',date:'2027-01-01T18:00:00'}]}),/503/);
cur=await readCurrent(root); assert.equal(cur.manifest.count,2); console.log('PASS 503 keeps prev');
console.log('ALL PASS');
