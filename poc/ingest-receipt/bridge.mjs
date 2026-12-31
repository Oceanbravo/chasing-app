import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readPair} from './scripts/publish-events.mjs';
import {validateSnapshot,checkQueueForGit} from './scripts/pipeline-integrity.mjs';
import {classify} from './poc/data-autopublish/lib/admission.mjs';
import {policyHash,readCurrent,publish} from './poc/data-autopublish/lib/publish.mjs';

const policy=JSON.parse(readFileSync(new URL('./poc/data-autopublish/policy.json',import.meta.url)));
const policyDigest=await policyHash(policy);
const hash=s=>createHash('sha256').update(s).digest('hex');
const base='71465d19359d1c5d213abe9bd14f81402ed6847d';
const evidence={source:'official-public',method:'manual-fixture',rights:'self-authored-facts',
  url:'https://example.test/notice/1',approval:'synthetic-review-1',complete:true,outcome:'OK'};
const stamp='2026-12-31T00:00:00Z';
// Closed, synthetic review set, independent of the submitted bytes. No runtime enrollment.
const approved=new Map();
for(const title of ['Demo A','Demo B']){
  const row={id:'demo-1',star:'IVE',title,date:'2027-01-15',time:'18:00',timezone:'Asia/Seoul',location:'Demo Hall'};
  const events=JSON.stringify({updatedAt:stamp,events:[row]});
  const state=JSON.stringify({updatedAt:stamp,eventsSHA256:hash(events),pendingReview:[],internal:'PRIVATE_FIXTURE'});
  approved.set(hash(events),hash(state));
}
const root=fileURLToPath(new URL('./output',import.meta.url));
const issued=new WeakMap();
const committed=new Set();
let latest,latestDigest;
export const current=()=>readCurrent(root,policyDigest);
export async function verify({revision,events,state,source}){
  if(revision!==base||typeof events!=='string'||typeof state!=='string')throw Error('base-or-bytes');
  const {events:doc,state:ops}=readPair(Buffer.from(events),Buffer.from(state));
  validateSnapshot(doc.events,'snapshot');
  checkQueueForGit(ops.pendingReview);
  if(ops.pendingReview.length)throw Error('review');
  if(typeof source!=='string'||source!==JSON.stringify(evidence))throw Error('source-not-reviewed');
  const rawHash=hash(events),stateHash=hash(state);
  if(approved.get(rawHash)!==stateHash)throw Error('unapproved-pair');
  const {id,star,title,date,time,timezone,location}=doc.events[0];
  const {source:origin,method,rights}=evidence;
  const record={id,artist:star,title,date:date+'T'+time+':00',timezone,venue:location,
    status:'scheduled',source:origin,method,rights};
  if(classify(record,policy).decision!=='AUTO')throw Error('writer-policy');
  const expectedPrev=(await current())?.manifest.generation??null;
  const at=Date.now();
  const receipt=Object.freeze({...evidence,revision,rawHash,stateHash,policyDigest,
    fields:'id,artist,title,date,timezone,venue,status',projection:hash(JSON.stringify(record)),
    collectedAt:stamp,issuedAt:at,expiresAt:at+60000,expectedPrev,nonce:randomUUID()});
  issued.set(receipt,{record,deadline:performance.now()+60000});
  return receipt;
}
export async function consume(receipt){
  const item=issued.get(receipt);
  if(!item)throw Error('unknown-or-used');
  issued.delete(receipt); // burn synchronously, including failed CAS
  const now=Date.now();
  if(now<receipt.issuedAt||now>=receipt.expiresAt||performance.now()>=item.deadline)throw Error('expired');
  if(committed.has(receipt.projection)){
    const head=await current();
    if(head?.manifest.generation!==receipt.expectedPrev)throw Error('CAS-mismatch');
    if(head.manifest.generation!==latest)throw Error('unexpected-head');
    if(receipt.projection!==latestDigest)throw Error('historical-replay');
  }
  const result=await publish({root,policy,records:[item.record],expectedPrev:receipt.expectedPrev,now:new Date(now).toISOString()});
  if(result.review.length||result.deny.length)throw Error('writer-rejected');
  if(result.unchanged)throw Error('duplicate-digest');
  committed.add(receipt.projection);
  latest=result.manifest.generation;
  latestDigest=receipt.projection;
  return latest;
}
