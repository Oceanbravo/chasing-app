/* CHASING 真地圖（2026-12-20，創始人批准）：MapLibre GL JS + OpenFreeMap。
   設計：針用品牌色 #567ACE 唯一錨點、單焦點（選中一館其餘變暗）、控件克制（只留縮放）。
   只畫 data/venues.json 逐館核實的場館；正式活動資料無 country 欄，國家與證據
   來自 venues.json，不用 scope 冒充國家、不以城市字串全等擋已核實館（簡繁不一致）。
   MapLibre 懶加載：首頁不載，第一次開有館詳情或進場館頁才載；CDN／圖磚失敗時
   地址與導航連結（真文字）照常顯示，不白屏。座標 © OpenStreetMap contributors。 */
(function(){
  'use strict';
  // VENUE-LOGIC-START（純函數；測試抽出在 node 跑，無 DOM 依賴）
  function venueFuzzyPlace(v){
    const s=typeof v==='string'?v.trim():'';
    if(!s)return true;
    return /未公|未知|待|線上|线上|網路|网络|某所|都内某|市内某|會場未定|会场未定|未定|^TBA\b|^TBD\b/i.test(s);
  }
  function validateVenues(doc){
    if(!doc||typeof doc!=='object'||doc.version!==1||!Array.isArray(doc.venues))return [];
    const types=['permanent','time-limited','event-linked'], seen=new Set(), out=[];
    for(const v of doc.venues){
      const ok=v&&typeof v.id==='string'&&v.id&&!seen.has(v.id)&&types.includes(v.type)&&v.status==='verified'&&
        typeof v.name==='string'&&v.name&&typeof v.country==='string'&&/^[A-Z]{2}$/.test(v.country)&&
        Number.isFinite(v.lat)&&v.lat>=-90&&v.lat<=90&&Number.isFinite(v.lng)&&v.lng>=-180&&v.lng<=180&&
        typeof v.address==='string'&&v.address&&typeof v.verifiedAt==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v.verifiedAt)&&
        Array.isArray(v.sources)&&v.sources.length&&v.sources.every(u=>typeof u==='string'&&u.startsWith('https://'))&&
        Array.isArray(v.eventIds)&&v.eventIds.every(x=>typeof x==='string')&&
        Array.isArray(v.matchLocations)&&v.matchLocations.every(x=>typeof x==='string'&&x)&&
        Array.isArray(v.sessions)&&
        v.navigation&&typeof v.navigation.view==='string'&&v.navigation.view.startsWith('https://')&&
        typeof v.navigation.directions==='string'&&v.navigation.directions.startsWith('https://')&&
        guideOk(v.guide);
      if(!ok)return []; // 整份驗證：任一筆不合格整份不用，不半套上站
      seen.add(v.id); out.push(v);
    }
    return out;
  }
  function guideOk(g){
    if(g===undefined)return true; // 無 guide 的館照常畫地圖，不編交通/住宿
    const str=x=>typeof x==='string'&&x.trim().length>0;
    return !!g&&typeof g==='object'&&/^\d{4}-\d{2}-\d{2}$/.test(g.verifiedAt||'')&&
      !!g.transport&&str(g.transport.nearest)&&str(g.transport.lastTrain)&&
      Array.isArray(g.transport.sources)&&g.transport.sources.length>0&&
      g.transport.sources.every(u=>typeof u==='string'&&u.startsWith('https://'))&&
      !!g.stay&&str(g.stay.area)&&str(g.stay.why);
  }
  function venuesForEventFrom(venues,ev){
    if(!ev||typeof ev!=='object'||venueFuzzyPlace(ev.location))return [];
    // 明示連結為證據：eventIds 命中（京セラ不在 location，靠這條）或 location 原文整串全等
    return venues.filter(v=>v.eventIds.includes(ev.id)||v.matchLocations.includes(ev.location))
      .sort((a,b)=>String(a.sessions[0]?.date||'').localeCompare(String(b.sessions[0]?.date||'')));
  }
  function venueForLocationFrom(venues,name){
    if(venueFuzzyPlace(name))return null;
    return venues.find(v=>v.matchLocations.includes(name))||null;
  }
  function futureVenuesFrom(venues,events,iso){
    // 場館頁與詳情同一守衛：館別/地點未官方確認（fuzzy）不畫確定針、不給確定導航。
    // 例：館別/地點寫「待確認」的活動，venues.json 即使有建築記錄，兩處都不渲染；官方確認後才回來。
    const list=Array.isArray(events)?events:[];
    const confirmed=v=>v.matchLocations.some(m=>!venueFuzzyPlace(m));
    return venues.filter(v=>{
      if(!list.length)return confirmed(v); // 資料未到也不先畫待確認針
      const linked=v.eventIds.map(id=>list.find(e=>e.id===id)).filter(Boolean);
      if(linked.length)return linked.some(e=>String(e.date)>=iso&&!venueFuzzyPlace(e.location));
      return confirmed(v)&&v.sessions.some(s=>String(s.date)>=iso);
    });
  }
  // VENUE-LOGIC-END

  const esc=window.escapeHtml||(s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const t=(k,v)=>window.ChasingLocale?.t(k,v)??k;
  const MAPLIBRE='4.7.1'; // 釘精確版（UMD 全域 maplibregl），推前已驗 JS/CSS 200
  const STYLE='https://tiles.openfreemap.org/styles/liberty';
  const BRAND='#567ACE';
  let venues=[], venuesPromise=null, libPromise=null, detailMap=null, spotsMap=null, spotsBuilt=false;

  function load(){
    if(!venuesPromise)venuesPromise=fetch('data/venues.json',{cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(d=>{venues=validateVenues(d);
        window.dispatchEvent(new Event('chasing-venues-ready'));return venues;})
      .catch(()=>{venues=[];return venues;});
    return venuesPromise;
  }
  function loadLib(){
    if(window.maplibregl)return Promise.resolve(window.maplibregl);
    if(!libPromise)libPromise=new Promise((resolve,reject)=>{
      const css=document.createElement('link');
      css.rel='stylesheet'; css.href=`https://unpkg.com/maplibre-gl@${MAPLIBRE}/dist/maplibre-gl.css`;
      document.head.appendChild(css);
      const s=document.createElement('script');
      s.src=`https://unpkg.com/maplibre-gl@${MAPLIBRE}/dist/maplibre-gl.js`;
      const timer=setTimeout(()=>reject(new Error('maplibre timeout')),12000);
      s.onload=()=>{clearTimeout(timer);window.maplibregl?resolve(window.maplibregl):reject(new Error('no global'));};
      s.onerror=()=>{clearTimeout(timer);reject(new Error('maplibre load failed'));};
      document.head.appendChild(s);
    }).catch(e=>{libPromise=null;throw e;}); // 失敗可下次再試
    return libPromise;
  }
  const reduced=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function makeMap(gl,container,center,zoom,label){
    container.setAttribute('role','application');
    container.setAttribute('aria-label',label);
    const map=new gl.Map({container,style:STYLE,center,zoom,attributionControl:{compact:true,customAttribution:'<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'},
      cooperativeGestures:true, fadeDuration:reduced()?0:300,
      locale:{'CooperativeGesturesHandler.WindowsHelpText':t('按住 Ctrl 並捲動以縮放地圖'),
        'CooperativeGesturesHandler.MacHelpText':t('按住 ⌘ 並捲動以縮放地圖'),
        'CooperativeGesturesHandler.MobileHelpText':t('兩隻手指移動地圖')}});
    map.addControl(new gl.NavigationControl({showCompass:false,visualizePitch:false}),'top-right');
    map.keyboard?.enable?.();
    return map;
  }
  function geojson(list,focusId){
    return {type:'FeatureCollection',features:list.map(v=>({type:'Feature',
      geometry:{type:'Point',coordinates:[v.lng,v.lat]}, // MapLibre 是 [lng,lat]
      properties:{id:v.id,dim:focusId&&v.id!==focusId?1:0}}))};
  }
  function addPins(map,list,onPick){
    map.addSource('chasing-venues',{type:'geojson',data:geojson(list,null)});
    map.addLayer({id:'chasing-pins-halo',type:'circle',source:'chasing-venues',
      paint:{'circle-radius':11,'circle-color':'#F4F1EA','circle-opacity':['case',['==',['get','dim'],1],0.45,0.95],
        'circle-stroke-color':BRAND,'circle-stroke-width':1.5,'circle-stroke-opacity':['case',['==',['get','dim'],1],0.35,1]}});
    map.addLayer({id:'chasing-pins',type:'circle',source:'chasing-venues',
      paint:{'circle-radius':6,'circle-color':BRAND,'circle-opacity':['case',['==',['get','dim'],1],0.3,1]}});
    if(onPick){
      map.on('click','chasing-pins',e=>{const ids=[...new Set((e.features||[]).map(f=>f.properties?.id))];
        if(ids.length>1&&map.getZoom()<12){map.jumpTo({center:e.lngLat,zoom:Math.min(map.getZoom()+3,13)});return;} // 重疊針先放大
        const v=list.find(x=>x.id===ids[0]);if(v)onPick(v);});
      map.on('mouseenter','chasing-pins',()=>map.getCanvas().style.cursor='pointer');
      map.on('mouseleave','chasing-pins',()=>map.getCanvas().style.cursor='');
    }
  }
  function focusPins(map,list,focusId){
    map.getSource('chasing-venues')?.setData(geojson(list,focusId));
  }
  function guardStyle(map,container){
    // 圖磚／style 不可達（例如網路受限）：容器給文案，不留空白；地址連結在地圖外照常
    setTimeout(()=>{ if(container.isConnected&&!map.isStyleLoaded()&&!container.querySelector('.venue-map-fallback')){
      const d=document.createElement('div');d.className='venue-map-fallback';
      d.textContent=t('地圖需要連線，暫時無法顯示；地址與導航連結如下。');container.appendChild(d);
    }},12000);
  }
  function navButtons(v){
    // 有核實座標一律兩顆：在地圖中查看、規劃路線。Naver 的 view/directions 相同時仍顯示兩顆。
    const view=`<a class="btn btn-ghost" target="_blank" rel="noopener noreferrer" href="${esc(v.navigation.view)}">${esc(t('在地圖中查看 ↗'))}</a>`;
    const dir=`<a class="btn btn-ghost" target="_blank" rel="noopener noreferrer" href="${esc(v.navigation.directions||v.navigation.view)}" data-ui-text="規劃路線 ↗">${esc(t('規劃路線 ↗'))}</a>`;
    return view+dir;
  }
  function venueGuide(v){
    const g=v.guide; if(!g)return '';
    return `<div class="venue-guide">
      <div class="venue-guide-sec"><div class="venue-guide-head"><span>01</span>怎么去</div>
        <p>${esc(g.transport.nearest)}</p>
        <p class="venue-guide-note">散场提醒：${esc(g.transport.lastTrain)}</p></div>
      <div class="venue-guide-sec"><div class="venue-guide-head"><span>02</span>住哪里</div>
        <p><b>${esc(g.stay.area)}</b></p><p>${esc(g.stay.why)}</p>
        <p class="venue-guide-note">只建议区域，不推荐具体酒店；交通信息 ${esc(g.verifiedAt)} 核实，末班以当日运营方时刻表为准。</p></div>
    </div>`;
  }
  function venueText(v,ev){
    const dates=v.sessions.length&&ev&&v.eventIds.includes(ev.id)
      ?`<div class="venue-map-dates">${esc(v.sessions.map(s=>s.date).join(' · '))}</div>`:'';
    return `<div class="venue-map-name">${esc(v.name)}</div>${dates}
      <div class="venue-map-address"><b data-ui-text="地址">${esc(t('地址'))}</b> ${esc(v.address)}</div>
      ${venueGuide(v)}
      <div class="detail-map-foot venue-map-actions">${navButtons(v)}</div>`;
  }

  function destroyDetail(){ if(detailMap){try{detailMap.remove();}catch(_){} detailMap=null;} }
  async function mountDetail(ev,host){
    if(!host)return;
    await load();
    if(!host.isConnected)return; // 詳情已換／關閉
    const list=venuesForEventFrom(venues,ev);
    if(!list.length){
      // 無核實座標：有場館名只留「按場館名稱搜尋」；無場館不渲染該行。
      const search=typeof venueSearch==='function'?venueSearch(ev):'';
      if(search){host.classList.remove('detail-map');host.classList.add('detail-map-search');host.innerHTML=search;}
      else host.remove();
      return;
    }
    destroyDetail();
    host.classList.add('detail-map');
    host.classList.remove('detail-map-search');
    let current=list[0];
    const tabs=list.length>1?`<div class="venue-map-tabs" role="tablist" aria-label="${esc(t('場館'))}">${list.map((v,i)=>
      `<button type="button" role="tab" data-venue-tab="${esc(v.id)}" aria-selected="${i===0}">${esc(v.name)}${v.sessions.length?` <small>${esc(v.sessions.map(s=>s.date.slice(5)).join(' / '))}</small>`:''}</button>`).join('')}</div>`:'';
    host.innerHTML=`${tabs}<div data-venue-text>${venueText(current,ev)}</div><div class="venue-map-canvas" data-venue-canvas tabindex="0"></div>`; // 交通/酒店文字在地圖上方，先看到不用等圖磚
    const canvas=host.querySelector('[data-venue-canvas]'), text=host.querySelector('[data-venue-text]');
    let map=null;
    function select(v,move=true){
      current=v; text.innerHTML=venueText(v,ev);
      host.querySelectorAll('[data-venue-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.venueTab===v.id)));
      canvas.setAttribute('aria-label',`${t('已核實場館地圖')}：${v.name}`);
      if(map&&map.isStyleLoaded())focusPins(map,list,v.id);
      if(map&&move)map.jumpTo({center:[v.lng,v.lat],zoom:15}); // 不用飛行動畫，reduced-motion 安全
    }
    // 切換先接線：CDN／圖磚失敗時地址與導航仍可切館
    host.querySelectorAll('[data-venue-tab]').forEach(b=>b.addEventListener('click',()=>{
      const v=list.find(x=>x.id===b.dataset.venueTab); if(v)select(v);
    }));
    let gl;
    try{ gl=await loadLib(); }
    catch(_){ if(canvas.isConnected)canvas.innerHTML=`<div class="venue-map-fallback">${esc(t('地圖需要連線，暫時無法顯示；地址與導航連結如下。'))}</div>`; return; }
    if(!canvas.isConnected)return;
    map=makeMap(gl,canvas,[current.lng,current.lat],15,`${t('已核實場館地圖')}：${current.name}`);
    detailMap=map; guardStyle(map,canvas);
    map.on('load',()=>{ if(detailMap===map){addPins(map,list,v=>select(v,false));focusPins(map,list,current.id);} });
    host.closest('details')?.addEventListener('toggle',()=>{ if(detailMap===map)map.resize(); });
  }

  function futureVenues(){
    const today=new Date(); const iso=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    return futureVenuesFrom(venues,window.ChasingDatabase?.events||[],iso);
  }
  async function mountSpots(){
    const canvas=document.getElementById('r04VenueMap'); if(!canvas)return;
    if(spotsMap){spotsMap.resize();return;} // 單例：搜尋重跑／再進頁不重建
    if(spotsBuilt)return; spotsBuilt=true;
    await load();
    const list=futureVenues();
    if(!list.length){canvas.innerHTML=`<div class="venue-map-fallback">${esc(t('尚無已核實場館地圖。'))}</div>`;return;}
    let gl;
    try{ gl=await loadLib(); }
    catch(_){ spotsBuilt=false; canvas.innerHTML=`<div class="venue-map-fallback">${esc(t('地圖需要連線，暫時無法顯示；地址與導航連結如下。'))}</div>`; return; }
    if(spotsMap)return;
    const map=makeMap(gl,canvas,[133.5,36.5],4.2,t('已核實場館地圖'));
    spotsMap=map; guardStyle(map,canvas);
    map.on('load',()=>{
      addPins(map,list,v=>{
        focusPins(map,list,v.id); // 單焦點：其餘變暗
        const events=(window.ChasingDatabase?.events||[]).filter(e=>v.eventIds.includes(e.id)&&!venueFuzzyPlace(e.location));
        const html=`<div class="venue-map-popup"><b>${esc(v.name)}</b>
          <div>${esc(v.address)}</div>
          ${v.sessions.length?`<div>${esc(v.sessions.map(s=>s.date).join(' · '))}</div>`:''}
          <div class="venue-map-actions">${navButtons(v)}
          ${events.map(e=>`<button class="btn btn-ghost" data-open-detail="${esc(e.id)}">${esc(t('相關行程'))} ${esc(e.date)}</button>`).join('')}</div></div>`;
        new gl.Popup({offset:14,closeButton:true}).setLngLat([v.lng,v.lat]).setHTML(html)
          .on('close',()=>focusPins(map,list,null)).addTo(map);
      });
      const b=new gl.LngLatBounds(); list.forEach(v=>b.extend([v.lng,v.lat]));
      map.fitBounds(b,{padding:36,animate:false,maxZoom:6});
    });
  }

  window.ChasingVenueMap={load,cached:()=>venues,mountDetail,destroyDetail,mountSpots,futureVenues,
    venuesForEvent:ev=>venuesForEventFrom(venues,ev),
    venueForLocation:name=>venueForLocationFrom(venues,name),navButtons};
  load(); // venues.json 小檔平行載入；MapLibre 本體仍懶加載
})();
