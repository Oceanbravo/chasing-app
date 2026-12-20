// 來源只能是固定同源路徑；不把可改的全域 events、訪客快照或任意事件當成發布證據。
import {updatePublicCatalog,PUBLISHED_SNAPSHOT_SOURCE_ID} from '../data-layer/adapter.mjs';
const owner=window.ChasingUIV2.attach('catalog',{version:1});
const url=new URL('../data/events.json',import.meta.url);
let previous;
export async function readPublished(){
 const response=await fetch(url,{cache:'no-store',redirect:'error'});
 if(!response.ok||response.redirected||response.url!==url.href||!navigator.onLine||response.headers.has('X-Chasing-Stale'))throw Error('INVALID_SOURCE');
 const data=await response.json();
 const result=updatePublicCatalog(previous,{sourceId:PUBLISHED_SNAPSHOT_SOURCE_ID,data});
 if(!result.ok||result.catalog.events.length!==data.events.length)throw Error('INVALID_ROWS');
 return {data,commit(){
  project(result.catalog);
  // 離線只恢復已驗證且成功渲染的同一版本，不信任任意本機新增列。
  try{localStorage.setItem('chasing-approved-catalog-v3',JSON.stringify(data.events))}catch{}
 }};
}
function project(source){
 const artists=source.artists.filter(a=>a.followable&&['ive','aespa','twice'].includes(a.id)).map(a=>{
  const pack=window.CHASING_TEXT_PACK?.groups?.find(g=>g.name===a.name);
  return {...a,members:a.members.map(m=>({...m,nameZhHant:pack?.members?.find(x=>x.names?.en?.toLowerCase()===m.name.toLowerCase())?.names?.zh||''}))};
 });
 const events=source.events.map(e=>({...e,sessions:e.sessions.map(s=>({
  id:s.sessionId,note:s.note,startTime:s.startTime,timezone:s.timezone,label:s.label||[s.date,s.venue].filter(Boolean).join(' · ')||'子場次',
  timeLabel:[s.startTime,s.timezone].filter(Boolean).join(' '),artistIds:e.artistIds
 }))}));
 if(!owner.publish({artists,events}))throw Error('CATALOG_UNAVAILABLE');
 previous=source;
}
function restore(){
 try{
  const rows=window.ChasingDatabase.events;
  if(previous||JSON.stringify(rows)!==localStorage.getItem('chasing-approved-catalog-v3'))return;
  const result=updatePublicCatalog(null,{sourceId:PUBLISHED_SNAPSHOT_SOURCE_ID,data:{events:rows}});
  if(result.ok)project(result.catalog);
 }catch{/* 損毀快取不取代合法目錄 */}
}
if(document.readyState==='complete')restore();
else document.addEventListener('DOMContentLoaded',restore,{once:true});

// 訪客關注僅在本機保存；登入後不沿用訪客選擇或寫入雲端。
import {toggleFollow} from '../data-layer/multi-artist.mjs';
const guestKey='chasing-device-follow-v2';
function guestState(){
 const ids=JSON.parse(localStorage.getItem(guestKey)||'[]');
 if(!Array.isArray(ids))throw Error('INVALID_LOCAL_FOLLOWS');
 return {followedArtistIds:ids};
}
function showLocal(){
 const ui=window.ChasingUIV2.read();
 const selected=document.querySelector('[data-ui-artist][aria-expanded=true]');
 if(!selected||ui.account.auth==='signed-in'||!ui.catalog.artists.has(selected.dataset.uiArtist))return;
 const group=selected.closest('div');
 if(group.querySelector('[data-local-follow]'))return;
 const id=selected.dataset.uiArtist,b=document.createElement('button');
 b.className='btn btn-ghost';b.dataset.localFollow=id;
 function paint(){
  const on=guestState().followedArtistIds.includes(id);
  b.setAttribute('aria-pressed',String(on));b.textContent=window.ChasingLocale.t(on?'取消本機關注':'本機關注');
 }
 function failed(){b.disabled=true;b.textContent=window.ChasingLocale.t('本機關注不可用')}
 try{paint()}catch{failed()}
 b.onclick=()=>{
  if(window.ChasingUIV2.read().account.auth==='signed-in')return;
  try{
   const result=toggleFollow(guestState(),id,b.getAttribute('aria-pressed')!=='true');
   localStorage.setItem(guestKey,JSON.stringify(result.followedArtistIds));paint()
  }catch{failed()}
 };
 group.append(b);
}
new MutationObserver(showLocal).observe(document.querySelector('#r04LineupArtist'),{childList:true});
showLocal();
