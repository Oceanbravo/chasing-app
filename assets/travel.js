/* CHASING 详情页机票/酒店（圆桌123第1项两段式，2026-12-28）。
   机票：同源 /api/flights（Cloudflare Worker 代理 Kiwi.com 官方免费 MCP，
   代码 worker/flights-proxy.mjs，未部署前查不到就降级静态建议，不显假价格）。
   酒店：Travelpayouts 深链接挂载点。marker 未注册留空、链接模板未填时
   只明说待开通，不显按钮、不拼假佣金链接；Kamen 注册拿到 marker 与官方
   深链接格式后，填下面两个配置位即可启用，无需改渲染逻辑。 */
(function(){
  'use strict';
  const TRAVELPAYOUTS_MARKER = ''; // 待 Kamen 注册 Travelpayouts 后填（可公开的联盟标识）
  const HOTEL_LINK_TEMPLATE = '';  // 待开通后填官方深链接模板，支持 {city} {checkin} {checkout} {marker}

  // TRAVEL-LOGIC-START（纯函數；測試抽出在 node 跑，無 DOM 依賴）
  function travelCityOk(city){
    const s=typeof city==='string'?city.trim():'';
    return !!s&&!/^(待確認|待确认|未知|未公|未定|TBA|TBD)$/i.test(s)&&s.length<=60;
  }
  function shiftIsoDate(iso,days){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(iso||''))return '';
    const d=new Date(iso+'T00:00:00Z');
    if(Number.isNaN(d.getTime()))return '';
    d.setUTCDate(d.getUTCDate()+days);
    return d.toISOString().slice(0,10);
  }
  function travelDates(eventDate){ // 前一天出发、次日返回，页面明说口径
    const depart=shiftIsoDate(eventDate,-1), back=shiftIsoDate(eventDate,1);
    return depart&&back?{depart,back}:null;
  }
  function buildFlightsUrl(from,to,dates){
    const q=new URLSearchParams({from,to,date:dates.depart,return:dates.back});
    return 'api/flights?'+q.toString(); // 相对路径：workers.dev 同源命中代理，Pages 无代理自然降级
  }
  function hotelLink(marker,template,city,dates){
    if(!marker||!template||!travelCityOk(city)||!dates)return '';
    const url=template.replaceAll('{city}',encodeURIComponent(city))
      .replaceAll('{checkin}',dates.depart).replaceAll('{checkout}',dates.back)
      .replaceAll('{marker}',encodeURIComponent(marker));
    return url.startsWith('https://')?url:'';
  }
  function parseFlightsResponse(data){
    if(!data||data.ok!==true||!Array.isArray(data.itineraries))return null;
    return data.itineraries.filter(i=>i&&Number.isFinite(i.price)&&
      typeof i.bookingUrl==='string'&&i.bookingUrl.startsWith('https://'));
  }
  function fmtDuration(sec){
    if(!Number.isFinite(sec)||sec<=0)return '';
    const h=Math.floor(sec/3600), m=Math.round(sec%3600/60);
    return h?`${h}小时${m?m+'分':''}`:`${m}分`;
  }
  function fmtLegTime(iso){
    const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso||'');
    return m?`${Number(m[2])}月${Number(m[3])}日 ${m[4]}:${m[5]}`:'';
  }
  // TRAVEL-LOGIC-END

  const esc=window.escapeHtml||(s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const ORIGIN_KEY='chasing-travel-origin';

  function legLine(label,leg){
    if(!leg)return '';
    const route=(leg.route||[]).join(' → ');
    const stops=leg.stops===0?'直飞':(Number.isFinite(leg.stops)?`经停${leg.stops}次`:'');
    const dur=fmtDuration(leg.durationSeconds);
    return `<div class="travel-leg"><span>${label}</span>${esc(route)} ${esc(fmtLegTime(leg.departureTime))} → ${esc(fmtLegTime(leg.arrivalTime))}${stops?' · '+esc(stops):''}${dur?' · '+esc(dur):''}</div>`;
  }
  function hotelHtml(city,dates){
    const link=hotelLink(TRAVELPAYOUTS_MARKER,HOTEL_LINK_TEMPLATE,city,dates);
    if(link)return `<div class="travel-hotel"><a class="btn btn-ghost" target="_blank" rel="noopener noreferrer sponsored" href="${esc(link)}">查${esc(city)}酒店（${esc(dates.depart)} 入住）↗</a>
      <p class="travel-note">酒店链接为联盟链接，通过它预订本站可能获得佣金，价格与酒店方页面为准。</p></div>`;
    return `<p class="travel-note">酒店预订待开通：联盟账号注册后这里会按城市和日期给出预订入口；开通前先看上方住宿区域建议。</p>`;
  }
  function mount(ev,host){
    if(!host||!ev)return;
    const city=typeof ev.city==='string'?ev.city.trim():'';
    const dates=travelDates(ev.date);
    const today=new Date(); const todayIso=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    if(!travelCityOk(city)||!dates||ev.date<todayIso){ host.remove(); return; } // 城市未定/已结束不查、不占位
    let origin='广州';
    try{ origin=localStorage.getItem(ORIGIN_KEY)||origin; }catch(_){}
    host.innerHTML=`<div class="travel-sec">
      <div class="travel-head"><span>03</span>机票参考</div>
      <div class="travel-form">
        <label>出发地 <input type="text" data-travel-origin value="${esc(origin)}" maxlength="60" autocomplete="off"></label>
        <span class="travel-dates">${esc(city)} · ${esc(dates.depart)} 出发 / ${esc(dates.back)} 返回（活动前一天去、次日回）</span>
        <button type="button" class="btn btn-ghost" data-travel-search>查机票</button>
      </div>
      <div data-travel-result><p class="travel-note">正在查 Kiwi.com 价格…</p></div>
      ${hotelHtml(city,dates)}
    </div>`;
    const input=host.querySelector('[data-travel-origin]');
    const result=host.querySelector('[data-travel-result]');
    let seq=0;
    async function search(){
      const from=input.value.trim()||'广州';
      try{ localStorage.setItem(ORIGIN_KEY,from); }catch(_){}
      const mine=++seq;
      result.innerHTML='<p class="travel-note">正在查 Kiwi.com 价格…</p>';
      let list=null;
      try{
        const r=await fetch(buildFlightsUrl(from,city,dates),{headers:{accept:'application/json'}});
        if(r.ok)list=parseFlightsResponse(await r.json());
      }catch(_){ list=null; }
      if(mine!==seq||!result.isConnected)return; // 详情已换/关或新查询已发
      if(!list||!list.length){
        result.innerHTML='<p class="travel-note">暂时查不到机票价格（代理未部署或上游无结果）。可先看上方交通与住宿区域建议，订票以航司/平台页面为准。</p>';
        return;
      }
      result.innerHTML='<ul class="travel-list">'+list.map(i=>`<li>
        <div class="travel-price">¥${esc(Math.round(i.price).toLocaleString('zh-CN'))}</div>
        <div class="travel-detail">${legLine('去',i.outbound)}${legLine('回',i.inbound)}</div>
        <a class="travel-book" target="_blank" rel="noopener noreferrer" href="${esc(i.bookingUrl)}">Kiwi.com 订票 ↗</a>
      </li>`).join('')+'</ul><p class="travel-note">价格为 Kiwi.com 实时参考（含其服务费口径），最终以订票页为准；本站不售票。</p>';
    }
    host.querySelector('[data-travel-search]').addEventListener('click',search);
    input.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); search(); } });
    search();
  }
  window.ChasingTravel={mount};
})();
