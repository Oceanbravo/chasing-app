/* CHASING 場外粉絲物料點（2026-12-20，兩段式）：粉絲提前預告品項／條件，地點當日公布。
   data/fan-spots.json 由編輯人工策展（公開帖文、審核後才上），無即時個人定位，
   地點只寫公開地標文字。本輪不畫物料針（lat/lng 欄位預留，僅核實過才可填），文字為主。
   隨緣派（無預告帖）不收；一切以原帖為準。 */
(function(){
  'use strict';
  // FAN-SPOTS-LOGIC-START（純函數；測試抽出在 node 跑，無 DOM 依賴）
  function fanSpotDateOk(v){ return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z')); }
  function fanSpotInstantOk(v){
    // 時刻必須自帶時區（Z 或 ±HH:MM），不猜時區；timezone 欄只是顯示標籤
    return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&!Number.isNaN(Date.parse(v));
  }
  function fanSpotHttps(v){
    if(typeof v!=='string')return false;
    try{ return new URL(v).protocol==='https:'; }catch(_){ return false; }
  }
  function validateFanSpots(doc){
    if(!doc||typeof doc!=='object'||doc.version!==1||!Array.isArray(doc.spots))return null;
    const kinds=['free','trade'], statuses=['announced','located','soldout','cancelled'], seen=new Set(), out=[];
    const optStr=v=>v==null||typeof v==='string';
    for(const s of doc.spots){
      const ok=s&&typeof s==='object'&&
        typeof s.id==='string'&&s.id.trim()&&!seen.has(s.id)&&
        typeof s.eventId==='string'&&s.eventId.trim()&&
        // 活動級（日期未定，如安可三場哪一天未公布）：eventIds 須含 eventId、≥2 且唯一；
        // dateTbd=true 時 date/startsAt/endsAt 必須為空（絕不編日期），並須給 expiresAt 下架時刻。
        (s.eventIds==null||(Array.isArray(s.eventIds)&&s.eventIds.length>=2&&
          s.eventIds.every(x=>typeof x==='string'&&x.trim())&&new Set(s.eventIds).size===s.eventIds.length&&
          s.eventIds.includes(s.eventId)))&&
        (s.dateTbd==null||typeof s.dateTbd==='boolean')&&
        (s.dateTbd!==true||(Array.isArray(s.eventIds)&&s.date==null&&s.startsAt==null&&s.endsAt==null&&fanSpotInstantOk(s.expiresAt)))&&
        (s.expiresAt==null||fanSpotInstantOk(s.expiresAt))&&optStr(s.note)&&
        optStr(s.sessionId)&&(s.date==null||fanSpotDateOk(s.date))&&
        typeof s.publisher==='string'&&s.publisher.trim()&&
        fanSpotHttps(s.sourceUrl)&&
        typeof s.title==='string'&&s.title.trim()&&
        optStr(s.member)&&
        (s.quantity==null||(Number.isInteger(s.quantity)&&s.quantity>0))&&
        kinds.includes(s.kind)&&optStr(s.conditions)&&statuses.includes(s.status)&&
        optStr(s.placeText)&&(s.status!=='located'||(typeof s.placeText==='string'&&s.placeText.trim()))&&
        (s.startsAt==null||fanSpotInstantOk(s.startsAt))&&(s.endsAt==null||fanSpotInstantOk(s.endsAt))&&
        !(s.startsAt&&s.endsAt&&Date.parse(s.endsAt)<Date.parse(s.startsAt))&&
        optStr(s.timezone)&&typeof s.verified==='boolean'&&
        (fanSpotDateOk(s.updatedAt)||fanSpotInstantOk(s.updatedAt))&&
        ((s.lat==null&&s.lng==null)||(s.verified===true&&Number.isFinite(s.lat)&&s.lat>=-90&&s.lat<=90&&
          Number.isFinite(s.lng)&&s.lng>=-180&&s.lng<=180));
      if(!ok)return null; // 整份驗證 fail-closed：任一筆不合格整份不用，不半套上站
      seen.add(s.id); out.push(s);
    }
    return out;
  }
  function fanSpotEventDates(ev){
    // 前端 legacy 形狀：ev.date ＋ sessions[].date（aespa 四場靠這條；legacy session 無 sessionId）
    const dates=[ev&&ev.date,...((ev&&Array.isArray(ev.sessions))?ev.sessions.map(s=>s&&s.date):[])]
      .filter(fanSpotDateOk);
    return [...new Set(dates)].sort();
  }
  function fanSpotFuzzyPlace(v){
    const s=typeof v==='string'?v.trim():'';
    if(!s)return true;
    return /未公|未知|待|線上|线上|網路|网络|某所|都内某|市内某|會場未定|会场未定|未定|^TBA\b|^TBD\b/i.test(s);
  }
  function fanSpotLocalToday(now){
    const d=now instanceof Date?now:new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function fanSpotExpired(s,ev,now){
    if(s.expiresAt)return (now instanceof Date?now:new Date(now)).getTime()>Date.parse(s.expiresAt);
    if(s.endsAt)return (now instanceof Date?now:new Date(now)).getTime()>Date.parse(s.endsAt);
    // 無 endsAt：物料所屬場次日（date）優先；多日活動未填 date 用最後一場；單日用活動日。
    // 顯示到該日當天為止，翌日（活動日+1）自動下架。
    const dates=fanSpotEventDates(ev);
    const target=s.date||dates[dates.length-1];
    return !target||fanSpotLocalToday(now)>target;
  }
  function fanSpotsForEventFrom(spots,ev,now,knownEventIds){
    if(!Array.isArray(spots)||!ev)return [];
    const dates=fanSpotEventDates(ev);
    const rank={located:0,announced:1,soldout:2,cancelled:3};
    return spots.filter(s=>
      // 未知 eventId 只丟該筆、不用整份陪葬：events 管線每小時更新／founder 檔抓取失敗時，
      // 不該讓其他場的物料一起消失。策展錯字由 tests/test-fan-spots.mjs 對真檔嚴查。
      (!knownEventIds||knownEventIds.has(ev.id))&&
      (s.eventId===ev.id||(Array.isArray(s.eventIds)&&s.eventIds.includes(ev.id)))&&
      (!s.date||dates.includes(s.date))&& // 場次日對不上活動＝該筆不顯示
      !fanSpotExpired(s,ev,now))
      .sort((a,b)=>rank[a.status]-rank[b.status]||
        String(a.date||a.startsAt||'').localeCompare(String(b.date||b.startsAt||''))||
        a.title.localeCompare(b.title));
  }
  function fanSpotsBlockState(spots,ev,now,knownEventIds){
    // 'cards'｜'empty'｜'hidden'。過去活動一律 hidden（155 筆舊行程不掛空殼）；
    // 空態只給未來且地點具體的活動（線上／待確認／某所不掛）；已有策展物料則照顯示。
    const dates=fanSpotEventDates(ev);
    if(!dates.length||fanSpotLocalToday(now)>dates[dates.length-1])return {kind:'hidden',spots:[],eventId:ev&&ev.id};
    const list=fanSpotsForEventFrom(spots,ev,now,knownEventIds);
    if(list.length)return {kind:'cards',spots:list,eventId:ev.id};
    return fanSpotFuzzyPlace(ev.location)?{kind:'hidden',spots:[],eventId:ev.id}:{kind:'empty',spots:[],eventId:ev.id};
  }
  function fanSpotTimeText(s){
    // 按原文顯示當地時刻（自帶偏移），不換算時區
    const part=v=>v.slice(0,10)+' '+v.slice(11,16);
    let out='';
    if(s.startsAt&&s.endsAt)out=s.startsAt.slice(0,10)===s.endsAt.slice(0,10)
      ?part(s.startsAt)+'–'+s.endsAt.slice(11,16):part(s.startsAt)+' – '+part(s.endsAt);
    else if(s.startsAt)out=part(s.startsAt);
    else if(s.endsAt)out='– '+part(s.endsAt);
    else if(s.date)out=s.date;
    return out&&s.timezone?out+' ('+s.timezone+')':out;
  }
  function fanSpotCardHtml(s,esc,t){
    const badge={announced:'預告中',located:'地點已公布',soldout:'已發完',cancelled:'已取消'}[s.status];
    const dim=s.status==='soldout'||s.status==='cancelled';
    const when=s.dateTbd?t('日期待站子公告'):fanSpotTimeText(s);
    const place=s.status==='announced'
      ?`<div class="fan-spot-place" data-ui-text="地點當日公布，請留意原帖更新。">${esc(t('地點當日公布，請留意原帖更新。'))}</div>`
      :(s.placeText?`<div class="fan-spot-place">${esc(s.placeText)}</div>`:'');
    const meta=[s.member,s.quantity?t('{count} 份',{count:s.quantity}):'',when].filter(Boolean);
    return `<article class="fan-spot${dim?' fan-spot-dim':''}" data-fan-spot="${esc(s.id)}" data-fan-spot-status="${esc(s.status)}">
      <div class="fan-spot-head"><b>${esc(s.title)}</b>
        <span class="fan-spot-badge" data-ui-text="${esc(badge)}">${esc(t(badge))}</span>
        <span class="fan-spot-badge fan-spot-badge-soft" data-ui-text="${s.kind==='free'?'免費派發':'交換'}">${esc(t(s.kind==='free'?'免費派發':'交換'))}</span>
        ${s.verified?'':`<span class="fan-spot-badge fan-spot-badge-warn" data-ui-text="未核實">${esc(t('未核實'))}</span>`}</div>
      <div class="fan-spot-publisher">${esc(s.publisher)}</div>
      ${meta.length?`<div class="fan-spot-meta">${meta.map(x=>esc(x)).join(' · ')}</div>`:''}
      ${s.note?`<div class="fan-spot-note">${esc(s.note)}</div>`:''}
      ${s.conditions?`<div class="fan-spot-conditions"><b data-ui-text="領取條件">${esc(t('領取條件'))}</b> ${esc(s.conditions)}</div>`:''}
      ${place}
      <div class="fan-spot-foot"><a class="btn btn-ghost" target="_blank" rel="noopener noreferrer" href="${esc(s.sourceUrl)}" data-ui-text="查看原帖 ↗">${esc(t('查看原帖 ↗'))}</a>
        <small>${esc(t('更新於 {date}',{date:String(s.updatedAt).slice(0,10)}))}</small></div>
    </article>`;
  }
  function fanSpotsHtml(state,esc,t){
    if(!state||state.kind==='hidden')return '';
    const body=state.kind==='cards'?state.spots.map(s=>fanSpotCardHtml(s,esc,t)).join('')
      :`<div class="fan-spots-empty"><span data-ui-text="這場還沒有場外物料預告。">${esc(t('這場還沒有場外物料預告。'))}</span>
         <span data-ui-text="看到公開預告帖？歡迎投稿，審核後展示。">${esc(t('看到公開預告帖？歡迎投稿，審核後展示。'))}</span></div>`;
    return `<section class="fan-spots" data-fan-spots="${esc(state.kind)}">
      <h5 data-ui-text="場外粉絲物料">${esc(t('場外粉絲物料'))}</h5>
      ${body}
      ${state.eventId?`<button type="button" class="btn btn-ghost fanhub-submit-btn" data-fanhub-submit="${esc(state.eventId)}" data-ui-text="投稿這場的物料">投稿這場的物料</button>`:''}
      <p class="fan-spots-note" data-ui-text="只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。">${esc(t('只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。'))}</p>
    </section>`;
  }

  function fanHubRows(spots,events,now){
    // FanHub 彙總：所有未結束活動（按日期），每場帶物料卡或誠實空態。
    // 與詳情區塊不同：線上／待確認也列出（彙總頁要看得全），但零假資料、無卡就明說沒有。
    const list=Array.isArray(events)?events:[];
    const known=new Set(list.map(e=>e&&e.id));
    return list.map(ev=>{
      const dates=fanSpotEventDates(ev);
      if(!dates.length||fanSpotLocalToday(now)>dates[dates.length-1])return null;
      return {ev,dates,spots:fanSpotsForEventFrom(spots,ev,now,known)};
    }).filter(Boolean).sort((a,b)=>a.dates[0].localeCompare(b.dates[0])||String(a.ev.id).localeCompare(String(b.ev.id)));
  }
  function fanHubHtml(rows,esc,t,display){
    const d=typeof display==='function'?display:(v=>v);
    if(!rows.length)return `<div class="fanhub-empty" data-ui-text="目前沒有未來活動。">${esc(t('目前沒有未來活動。'))}</div>`;
    return rows.map(({ev,dates,spots})=>{
      const when=dates.length>1?dates[0]+' – '+dates[dates.length-1]:dates[0];
      const meta=[ev.star,d(ev.location||''),d(ev.city||'')].filter(Boolean).join(' · ');
      const body=spots.length
        ? `<div class="fanhub-count">${esc(t('{count} 筆物料',{count:spots.length}))}</div>`+spots.map(x=>fanSpotCardHtml(x,esc,t)).join('')
        : `<div class="fanhub-empty"><span data-ui-text="這場還沒有物料點。">${esc(t('這場還沒有物料點。'))}</span></div>`;
      return `<article class="fanhub-event" data-fanhub-event="${esc(ev.id)}">
        <div class="fanhub-event-head"><div class="fanhub-date">${esc(when)}</div>
        <div><h3><button data-open-detail="${esc(ev.id)}">${esc(d(ev.title||''))} <span aria-hidden="true">›</span></button></h3>
        <div class="fanhub-meta">${esc(meta)}</div></div></div>
        ${body}
        <button type="button" class="btn btn-ghost fanhub-submit-btn" data-fanhub-submit="${esc(ev.id)}" data-ui-text="投稿這場的物料">投稿這場的物料</button></article>`;
    }).join('')
      + `<p class="fan-spots-note" data-ui-text="只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。">${esc(t('只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。'))}</p>`;
  }
  // FAN-SPOTS-LOGIC-END

  const esc=window.escapeHtml||(s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const t=(k,v)=>window.ChasingLocale?.t(k,v)??k;
  let spotsPromise=null;
  function load(){
    // 整份不合格／抓不到 → null：不顯示區塊（不拿空態冒充「沒有物料」），永不擋詳情其他部分
    if(!spotsPromise)spotsPromise=fetch('data/fan-spots.json',{cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(d=>validateFanSpots(d)).catch(()=>null);
    return spotsPromise;
  }
  async function mountDetail(ev,host){
    if(!host||!ev)return;
    const spots=await load();
    if(!host.isConnected||spots===null)return;
    const known=new Set((window.ChasingDatabase?.events||[]).map(e=>e.id));
    host.innerHTML=fanSpotsHtml(fanSpotsBlockState(spots,ev,new Date(),known),esc,t);
  }

  async function mountHub(){
    const host=document.getElementById('fanhubList');
    if(!host)return;
    const spots=await load();
    if(!host.isConnected)return;
    if(spots===null){host.innerHTML=`<div class="fanhub-empty" data-ui-text="物料資料暫時無法載入，請稍後重新整理。">${esc(t('物料資料暫時無法載入，請稍後重新整理。'))}</div>`;return;}
    const events=window.ChasingDatabase?.events||[];
    if(!events.length){host.innerHTML=`<div class="fanhub-empty" data-ui-text="活動載入中…">${esc(t('活動載入中…'))}</div>`;return;}
    host.innerHTML=fanHubHtml(fanHubRows(spots,events,new Date()),esc,t,typeof displayText==='function'?displayText:undefined);
  }
  // 進 FanHub 才渲染；活動資料晚到（renderEvents）或換語言時，若正停在 FanHub 就重渲染
  if(typeof window.switchPage==='function'){
    const origSwitch=window.switchPage;
    window.switchPage=function(page){const out=origSwitch.apply(this,arguments);if(page==='fanhub')mountHub();return out;};
  }
  if(typeof window.renderEvents==='function'){
    const origRender=window.renderEvents;
    window.renderEvents=function(){const out=origRender.apply(this,arguments);
      if(document.getElementById('page-fanhub')?.classList.contains('active'))mountHub();return out;};
  }
  window.addEventListener('chasing-language-change',()=>{
    if(document.getElementById('page-fanhub')?.classList.contains('active'))mountHub();});
  window.ChasingFanSpots={load,mountDetail,mountHub,futureRows:()=>fanHubRows([],window.ChasingDatabase?.events||[],new Date())};
  load(); // 小檔平行載入，開詳情時通常已到
})();
