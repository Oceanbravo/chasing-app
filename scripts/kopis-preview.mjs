// 使用獨立的暫存網站及既有雙檔發布保護；不在產品目錄寫入資料。
import {readFile,writeFile,copyFile,cp,mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {publish} from './publish-events.mjs';
import {dedupe} from './fetch-events.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const source='출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)';
const date=s=>s.replaceAll('.','-');
const norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const text=s=>String(s||'待官方確認').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
// 已核實的 Melon 商品與主資料逐場對照，其他來源只顯示 KOPIS 原始標示。
function linked(k,e){
  return e.star==='IVE' && k.artists.includes(e.star) && e.date>=date(k.prfpdfrom) &&
    e.date<=date(k.prfpdto) && norm(e.location)==='kspodome' && norm(k.fcltynm).includes('kspodome') &&
    e.ticket_url==='https://ticket.melon.com/performance/index.htm?prodId=214368' &&
    k.links.some(l=>l.relateurl===e.ticket_url);
}
function card(k,ids){

  const links=k.links.filter(l=>/^https:\/\//.test(l.relateurl)).map(l=>'<a class="btn btn-ghost" href="'+text(l.relateurl)+'" rel="noopener noreferrer" target="_blank">'+text(l.relatenm)+' ↗</a>').join(' ');
  return '<details open class="ev" style="overflow-wrap:anywhere;padding:16px"><summary style="cursor:pointer">'+text(k.prfnm)+' · '+text(k.prfpdfrom)+' — '+text(k.prfpdto)+'</summary><p>來源 '+text(k.mt20id)+' · 更新 '+text(k.updatedate)+'</p><p>場館 '+text(k.fcltynm)+' · '+text(k.venue?.adres)+'</p><p>演出時間 '+text(k.dtguidance)+'</p><p>票價 '+text(k.pcseguidance)+'</p><p>年齡限制 '+text(k.prfage)+'</p><p>來源狀態 '+text(k.prfstate)+' · 核對 '+text(k.verifiedAt)+'</p><p>KOPIS 列出票務入口（餘票以售票方為準）</p>'+(links||'待官方確認')+
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">'+ids.map(e=>'<button class="btn btn-ghost" data-open-detail="'+text(e.id)+'">'+text(e.date)+' · '+text(e.time)+'</button>').join('')+'</div></details>';
}
export async function preview(batch,prior){
  if(!batch.records?.length) throw Error('EMPTY_NO_WRITE');
  if(batch.afterdate&&!prior) throw Error('INCREMENT_REQUIRES_PREVIOUS');
  const old=prior?await read(join(prior,'data/events.json')):null;
  const byId=new Map((old?.kopis||[]).map(x=>[x.mt20id,x]));
  for(const k of batch.records){
    if(!/^[A-Za-z0-9_-]+$/.test(k.mt20id)||!k.artists?.length||!k.prfnm||!k.verifiedAt)throw Error('INVALID');
    byId.set(k.mt20id,k);
  }
  const data=await read(join(root,'data/events.json')),base=data.events;
  const added=[],duplicates=[],review=[];
  for(const k of byId.values()){
    const ev={id:'auto-kopis-'+k.mt20id,star:k.artists[0],title:k.prfnm,date:date(k.prfpdfrom),endDate:date(k.prfpdto),time:k.dtguidance||'未公布',location:k.fcltynm,desc:source+' · '+k.mt20id+' · '+k.prfpdfrom+' — '+k.prfpdto+' · 票價 '+(k.pcseguidance||'待官方確認'),tags:['KOPIS'],kopisId:k.mt20id};
    // 同場館日期交疊先保留人工判斷，絕不把一段期間展開成每日場次。
    const same=base.filter(e=>k.artists.includes(e.star));
    const matches=same.filter(e=>e.date>=ev.date&&e.date<=ev.endDate&&norm(e.location||'')&&(norm(e.location)===norm(k.fcltynm)||linked(k,e)));
    if(matches.length || dedupe(same,[ev]).length===same.length){
      duplicates.push({source:k.mt20id,possibleIds:matches.map(e=>e.id)});continue;
    }
    if(k.artists.length!==1||!['공연예정','공연중','공연완료'].includes(k.prfstate)){review.push(k.mt20id);continue}
    added.push(ev);
  }
  const dir=await mkdtemp(join(tmpdir(),'chasing-kopis-'));
  await mkdir(join(dir,'data'));
  for(const name of ['data/events.json','data/state.json','data/groups.json','data/tickets.json','data/stage1-supplement.json','logo.png','logo-black.png','manifest.webmanifest','sw.js']) await copyFile(join(root,name),join(dir,name));
  await cp(join(root,'icons'),join(dir,'icons'),{recursive:true});
  await publish(join(dir,'data/events.json'),join(dir,'data/state.json'),async prev=>({...prev,updatedAt:new Date().toISOString(),events:[...prev.events,...added],kopis:[...byId.values()]}));
  const html=await readFile(join(root,'index.html'),'utf8');
  const marker='<div class="event-list" id="eventList">';
  if(!html.includes(marker))throw Error('VIEW_MISSING');
  const section='<section id="kopis"><h2>KOPIS · 隔離預覽</h2><p>'+source+'</p><p>演出期間不代表每天演出。含可能重複及待核實項目。</p>'+[...byId.values()].map(k=>card(k,base.filter(e=>linked(k,e)))).join('')+'</section>';
  // 只在預覽頁的現行詳情追加來源事實，不改舊收藏或主資料摘要。
  const target="  openModal('detailModal');";
  if(!html.includes(target)) throw Error('DETAIL_MISSING');
  const extra=Object.fromEntries(base.flatMap(e=>{
    const k=[...byId.values()].find(v=>linked(v,e));
    return k?[[e.id,'KOPIS · '+k.mt20id+' ｜ '+k.pcseguidance+' ｜ '+k.prfage+' ｜ '+source]]:[];
  }));
  const snippet='  if(active){const info=('+JSON.stringify(extra).replaceAll('<','\\u003c')+')[ev.id];if(typeof info==="string"){const el=document.createElement("p");el.textContent=info;document.getElementById("detailBody").append(el);}}';
  await writeFile(join(dir,'index.html'),html.replace(target,()=>snippet+target).replace(marker,()=>section+marker));
  return {dir,added:added.map(e=>e.id),duplicates,review,hits:Object.fromEntries(['IVE','aespa','TWICE'].map(a=>[a,['past','future'].map(t=>batch.records.filter(k=>k.artists.includes(a)&&k.periods.includes(t)).length)]))};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify(await preview(await read(process.argv[2]),process.argv[3])))}
  catch{console.error('KOPIS PREVIEW STOP');process.exitCode=1}
}
