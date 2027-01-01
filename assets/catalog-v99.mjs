// 來源只能是固定同源路徑；不把可改的全域 events、訪客快照或任意事件當成發布證據。
import {publicationBlock,updatePublicCatalog,PUBLISHED_SNAPSHOT_SOURCE_ID} from '../data-layer/adapter-v99.mjs';
import {FOUNDER_DECISION,FOUNDER_LEDGER,isHoldEventId,validateFounderApproved,uiArtistIds} from './founder-approved-v99.mjs';
window.chasingCachedRowAllowed = row => !!row && !publicationBlock(row);
const owner=window.ChasingUIV2.attach('catalog',{version:1});
const url=new URL('../data/releases/v99/events.json',import.meta.url);
let previous;
export async function readPublished(attempt){
 const [snapshot,ledger]=await Promise.all([
   verifiedJSON('data/releases/v99/events.json',release.events,attempt),
   verifiedJSON(new URL('../data/founder-approved.json',import.meta.url),release.founder,attempt)
 ]);
 await check();
 const approved=validateFounderApproved(ledger);
 if(!approved)throw Error('INVALID_LEDGER');
 const ledgerIds=new Set(Object.keys(FOUNDER_LEDGER));
 const result=updatePublicCatalog(previous,{sourceId:PUBLISHED_SNAPSHOT_SOURCE_ID,data:snapshot},
  {...(approved?{internalEvents:approved,admissionLedger:[FOUNDER_DECISION.decisionId]}:{}),protectedIds:ledgerIds,isHoldEventId});
 if(!result.ok)throw Error('INVALID_ROWS');
 // 只從通過閘門與衝突隔離的 result.catalog.events 投影唯一顯示列；withheld 永不併入。
 // 離線快取存的是已驗證且去重後的可見版本，restore() 精確比對後重驗。
 const events=result.catalog.events.map(e=>e.legacy).filter(Boolean);
 if(!events.length || events.length!==result.catalog.events.length || events.some(e=>!e.id || publicationBlock(e)) ||
    new Set(events.map(e=>e.id.toLowerCase())).size!==events.length)throw Error('INVALID_ROWS');
 const data={...snapshot,events};
 const quarantinedIds=result.catalog.withheld.filter(w=>w.reason==='LEGACY_APPROVED_CONFLICT'||w.reason==='PROTECTED_ID_UNVERIFIED'||w.reason==='FOUNDER_HOLD').map(w=>w.eventId);
 const deduplicatedIds=(result.catalog.deduplicated||[]).map(d=>d.eventId);
 const diagnostics={
  snapshotCount:snapshot.events.length,
  visibleCount:events.length,
  quarantinedCount:quarantinedIds.length,
  quarantinedIds,
  deduplicatedIds,
  retainedIds:events.map(e=>e.id),
  withheld:result.catalog.withheld,
 };
 return {data,diagnostics,commit(){
  project(result.catalog);
  // 離線只恢復已驗證且成功渲染的同一版本，不信任任意本機新增列。
  try{localStorage.setItem('chasing-approved-catalog-v99',JSON.stringify(data.events))}catch{}
 }};
}
function project(source){
 const artists=source.artists.filter(a=>a.followable&&['ive','i-dle','kiiikiii','iu','aespa','nayeon'].includes(a.id)).map(a=>{
  const pack=window.CHASING_TEXT_PACK?.groups?.find(g=>g.name===a.name);
  return {...a,members:a.members.map(m=>({...m,nameZhHant:pack?.members?.find(x=>x.names?.en?.toLowerCase()===m.name.toLowerCase())?.names?.zh||''}))};
 });
 const events=source.events.map(e=>{const artistIds=uiArtistIds(e,source.artists);
  return {...e,artistIds,sessions:e.sessions.map(s=>({
  id:s.sessionId,note:s.note,startTime:s.startTime,timezone:s.timezone,label:s.label||[s.date,s.venue].filter(Boolean).join(' · ')||'子場次',
  timeLabel:[s.startTime,s.timezone].filter(Boolean).join(' '),artistIds
 }))}});
 if(!owner.publish({artists,events}))throw Error('CATALOG_UNAVAILABLE');
 previous=source;
}
