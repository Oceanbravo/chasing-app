/* R04 presentation adapters over the pinned production application's existing data and business logic.
   This file adds views only; data verification, loading, event detail, calendar, storage and KOPIS remain in index.html. */
(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  const $$=s=>Array.from(document.querySelectorAll(s));
  const esc=window.escapeHtml;
  const sText=v=>typeof v==='string'?v.trim():'';
  const validDate=v=>typeof parseSafeDate==='function'&&!!parseSafeDate(v);
  const isoToday=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  let timelineDate='';
  const cjk=v=>typeof displayText==='function'?displayText(v):v;
  const eventClock=ev=>{
    if(typeof parseEventStart!=='function')return null;
    const st=parseEventStart(ev); if(!st||st.ts==null)return null;
    const m=String(ev.time||'').match(/^(\d{1,2}):(\d{2})\s*(?:·\s*|[（(]\s*|\s+)(KST|JST|HKT)\s*[）)]?$/i);
    if(!m)return null;
    return {minute:Number(m[1])*60+Number(m[2]),zone:m[3].toUpperCase(),raw:ev.time};
  };
  function r04EventCard(ev,idx=0){
    const savedNow=typeof saved!=='undefined'&&saved.has(ev.id);
    const title=cjk(ev.title||'活動名稱待官方確認');
    const tags=(typeof visibleTags==='function'?visibleTags(ev):[]).slice(0,3).map(t=>`<span class="tag">${esc(eventLabel(t))}</span>`).join('');
    const location=cjk([ev.location,ev.city].filter(Boolean).join(' · ')||'場館待官方確認');
    return `<article class="r04-data-row" data-r04-event="${esc(ev.id)}">
      <div class="r04-data-time">${esc(fmtDate(ev.date))}<br>${esc(cjk(ev.time||'未公布'))}</div>
      <div><h3><button data-open-detail="${esc(ev.id)}">${esc(title)}</button></h3><p>${esc(ev.star||'') } · ${esc(location)}</p><div class="tags">${tags}</div>${ticketHtml(ev)}${eventCountdownHtml(ev)}</div>
      <div class="r04-row-actions"><button class="btn btn-primary" data-open-detail="${esc(ev.id)}">HOW TO MEET</button><button class="btn btn-ghost" data-save="${esc(ev.id)}" aria-pressed="${savedNow}">${savedNow?'取消收藏':'收藏'}</button><button class="btn btn-ghost" data-add-calendar="${esc(ev.id)}">加入日曆</button>${eventEntry(ev)}</div>
    </article>`;
  }
  function renderR04Upcoming(){
    const box=$('#r04Upcoming'); if(!box||!window.ChasingDatabase)return;
    const today=isoToday();
    const list=ChasingDatabase.events.filter(e=>validDate(e.date)&&safeDateSep(e.date,'-')>=today)
      .sort((a,b)=>safeDateSep(a.date,'-').localeCompare(safeDateSep(b.date,'-'))||String(a.time||'').localeCompare(String(b.time||''))).slice(0,5);
    box.innerHTML=`<div class="r04-upcoming-head"><h2>即將開始 / UPCOMING</h2><span>按來源日期排序 · ${list.length} 項預覽</span></div>${list.length?list.map((e,i)=>r04EventCard(e,i)).join(''):'<div class="r04-empty">目前沒有未過期日期資料。正式行程列表及日曆仍可查看完整資料。</div>'}`;
  }
  function renderR04Lineup(){
    const host=$('#r04LineupEvents'); if(!host||!window.ChasingDatabase)return;
    const stars=[...new Set(ChasingDatabase.events.map(e=>e.star).filter(Boolean))].filter(n=>visibleStars().some(s=>s.name===n));
    const q=sText($('#r04LineupSearch')?.value).toLowerCase(); const typ=$('#r04LineupType')?.value||'';
    const packs=window.CHASING_TEXT_PACK&&Array.isArray(window.CHASING_TEXT_PACK.groups)?window.CHASING_TEXT_PACK.groups:[];
    const groupMap=new Map(packs.map(g=>[g.name,g]));
    const activeEvents=ChasingDatabase.events.filter(e=>stars.includes(e.star));
    const typeSel=$('#r04LineupType');
    if(typeSel&&typeSel.dataset.ready!=='1'){
      const types=[...new Set(activeEvents.flatMap(e=>visibleTags(e)))].sort((a,b)=>a.localeCompare(b,'zh-Hant'));
      typeSel.innerHTML='<option value="">全部活動類型</option>'+types.map(t=>`<option value="${esc(t)}">${esc(eventLabel(t))}</option>`).join(''); typeSel.dataset.ready='1';
    }
    const artistHost=$('#r04LineupArtist');
    if(artistHost){
      artistHost.innerHTML=stars.map((name,i)=>{const g=groupMap.get(name);const members=Array.isArray(g?.members)?g.members:[];const count=activeEvents.filter(e=>e.star===name).length;return `<section class="r04-artist-index"><span class="num">${String(i+1).padStart(2,'0')}</span><div><h2>${esc(name)}</h2><div class="event-meta">${count} EVENTS · ${esc(cjk(g?.region||''))} · ${esc(g?.fanclub||'')}</div>${members.length?`<div class="r04-member-list">${members.map(m=>`<span class="r04-member">${esc(m.names?.en||m.name)}<small>${esc(cjk(m.names?.zh||''))}</small></span>`).join('')}</div>`:''}</div></section>`;}).join('')||'<div class="r04-empty">目前沒有出現在行程資料中的藝人。</div>';
    }
    const filtered=activeEvents.filter(e=>!typ||visibleTags(e).includes(typ)).filter(e=>!q||eventMatchesSearch(e,q)).sort((a,b)=>safeDateSep(a.date,'-').localeCompare(safeDateSep(b.date,'-')));
    const count=$('#r04LineupCount');if(count)count.textContent=`${filtered.length} / ${activeEvents.length} EVENTS`;
    host.innerHTML=filtered.length?filtered.map((e,i)=>r04EventCard(e,i)).join(''):'<div class="r04-empty">沒有符合篩選的正式活動資料。</div>';
  }
  // R04-VENUE-LOGIC-START (pure; static test extracts this block and runs it in node)
  function r04PlaceExcluded(v){
    const s=typeof v==='string'?v.trim():'';
    if(!s)return true;
    if(/^(未公布|未公佈|待確認|待确认|待核|待覈實|待核实|未知|TBA\b|TBD\b)/i.test(s))return true;
    return /(線上|线上|\bonline\b)/i.test(s);
  }
  function r04VenueRowsFrom(events){
    const by=new Map();const t=v=>typeof v==='string'?v.trim():'';
    for(const ev of events||[]){
      const name=t(ev.location),city=t(ev.city),country=t(ev.country);
      // 正式資料目前無 country 欄：保持空字串，不虛構、不用 scope 冒充國家。
      if(r04PlaceExcluded(name)||r04PlaceExcluded(city))continue;
      const key=[name,city,country].map(x=>x.toLocaleLowerCase()).join('\u0000');
      if(!by.has(key))by.set(key,{name,city,country,address:t(ev.address),events:[]});
      const item=by.get(key);item.events.push(ev);if(!item.address&&ev.address)item.address=t(ev.address);
    }
    return [...by.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant')||a.city.localeCompare(b.city,'zh-Hant')||a.country.localeCompare(b.country,'zh-Hant'));
  }
  // R04-VENUE-LOGIC-END
  function r04VenueRows(){return r04VenueRowsFrom(ChasingDatabase.events);}
  function renderR04Spots(){
    const host=$('#r04SpotList');if(!host||!window.ChasingDatabase)return;
    const query=sText($('#r04SpotSearch')?.value).toLowerCase();
    const all=r04VenueRows();const rows=all.filter(v=>[v.name,v.city,v.country,v.address].join(' ').toLowerCase().includes(query));
    const counter=$('#r04SpotCount');if(counter)counter.textContent=`${rows.length} / ${all.length} SOURCE LOCATIONS`;
    host.innerHTML=rows.length?rows.map((v,i)=>{
      const ev=v.events[0];const spot=venueEvidence.get(v.name);const geo=spot&&spot.evidence&&ev.country&&ev.country===spot.country&&isVenueCityConsistent(v.name,ev.city,spot.city)?venueGeo(v.name):null;
      const nav=geo?`<a class="btn btn-ghost" target="_blank" rel="noopener noreferrer" href="${gmLink(geo.lat,geo.lng)}">地圖 ↗</a><a class="btn btn-ghost" target="_blank" rel="noopener noreferrer" href="${gmDir(geo.lat,geo.lng)}">導航 ↗</a>`:venueSearch(ev);
      return `<article class="r04-spot"><span class="r04-spot-num">${String(i+1).padStart(2,'0')}</span><div><div class="r04-spot-name">${esc(cjk(v.name))}</div><div class="r04-spot-meta">${esc(cjk([v.city,v.country,v.address].filter(Boolean).join(' · ')||'地區待官方確認'))}</div><p>${v.events.length} 筆關聯行程 · ${esc(cjk(v.events.slice(0,2).map(e=>e.title).join(' / ')))}</p><div class="r04-row-actions">${nav||'<span class="event-meta">未有可驗證地圖入口</span>'}<button class="btn btn-ghost" data-open-detail="${esc(ev.id)}">相關行程</button></div></div></article>`;
    }).join(''):'<div class="r04-empty">正式行程沒有符合條件的具體地點。</div>';
  }
  function renderR04Timeline(){
    const host=$('#r04TimelinePanel');if(!host||!window.ChasingDatabase)return;
    const dates=[...new Set(ChasingDatabase.events.map(e=>e.date).filter(validDate))].sort();
    if(!dates.length){host.innerHTML='<div class="r04-empty">沒有可用日期資料。</div>';return;}
    const upcoming=dates.find(d=>d>=isoToday());if(!dates.includes(timelineDate))timelineDate=upcoming||dates[0];
    const selected=ChasingDatabase.events.filter(e=>e.date===timelineDate).sort((a,b)=>{
      const ta=eventClock(a),tb=eventClock(b);if(ta&&tb)return ta.minute-tb.minute;if(ta)return -1;if(tb)return 1;return String(a.title||'').localeCompare(String(b.title||''),'zh-Hant');
    });
    const timed=selected.map(ev=>({ev,clock:eventClock(ev)})).filter(x=>x.clock);
    const unknown=selected.filter(ev=>!eventClock(ev));
    const H=680;let last=-60;const cards=timed.map(({ev,clock})=>{const actual=clock.minute/1440*H;const top=Math.min(Math.max(actual,last+56),H-48);last=top;return {ev,clock,actual,top};});
    const ticks=Array.from({length:13},(_,i)=>`<span class="r04-hour" style="top:${i*8.3333}%">${String(i*2).padStart(2,'0')}:00</span>`).join('');
    host.innerHTML=`<div class="r04-timeline-tools"><label for="r04TimelineDate">SOURCE DATE / SESSION</label><select id="r04TimelineDate" class="sel">${dates.map(d=>`<option value="${esc(d)}" ${d===timelineDate?'selected':''}>${esc(fmtDate(d))} · ${ChasingDatabase.events.filter(e=>e.date===d).length} 筆</option>`).join('')}</select><span class="event-meta">${timed.length} EXACT-TIME POINTS · ${unknown.length} UNPLACED</span></div><p class="r04-timeline-note">只定位單一、明確標註 KST / JST / HKT 的來源時間。點代表時間，不代表活動時長；其他原始時間與子場次保留在待定位區，不推測時區。</p>
      ${timed.length?`<div class="r04-timeline"><div class="r04-axis" aria-hidden="true">${ticks}</div><div class="r04-track">${cards.map(({ev,clock,actual,top})=>`<span class="r04-trackpoint" style="top:${actual/H*100}%"></span><article class="r04-tracklabel" style="top:${top/H*100}%"><button data-open-detail="${esc(ev.id)}">${esc(cjk(ev.title))}</button><small>${String(Math.floor(clock.minute/60)).padStart(2,'0')}:${String(clock.minute%60).padStart(2,'0')} ${esc(clock.zone)} · POINT ONLY</small></article>`).join('')}</div></div>`:`<div class="r04-empty">這一天沒有符合精確格式的單一時間；不在時間軸上猜測位置。</div>`}
      <section class="r04-unplaced"><h3>原始文字／時區未確認／子場次 · ${unknown.length}</h3>${unknown.length?unknown.map((ev,i)=>`<article class="r04-data-row"><div class="r04-data-time">${esc(cjk(ev.time||'未公布'))}</div><div><h3>${esc(cjk(ev.title))}</h3><p>${esc(ev.star)} · ${esc(cjk(ev.location||'場館待確認'))}</p>${typeof sessionsHtml==='function'?sessionsHtml(ev):''}</div><div class="r04-row-actions"><button class="btn btn-primary" data-open-detail="${esc(ev.id)}">查看 HOW TO MEET</button><button class="btn btn-ghost" data-add-calendar="${esc(ev.id)}">加入日曆</button></div></article>`).join(''):'<div class="r04-empty">當日所有項目均有可解析的來源時間點。</div>'}</section>`;
  }
  function renderR04Plan(){
    const host=$('#r04PlanList');if(!host||typeof saved==='undefined'||!window.ChasingDatabase)return;
    const rows=[];
    for(const [id,snapshot] of saved){const current=ChasingDatabase.events.find(e=>e.id===id)||null;const ev=snapshot||current;if(ev)rows.push({id,ev,current,hasSnapshot:!!snapshot,snapshot:!!snapshot&&(!current||JSON.stringify(snapshot)!==JSON.stringify(current))});else rows.push({id,ev:null,current:null,hasSnapshot:false,snapshot:false});}
    rows.sort((a,b)=>String(a.ev?.date||'').localeCompare(String(b.ev?.date||'')));
    const count=$('#r04PlanCount');if(count)count.textContent=String(rows.length);
    host.innerHTML=rows.length?rows.map((x,i)=>x.ev?`<article class="r04-plan-row"><div class="meta">${esc(fmtDate(x.ev.date))}<br>${esc(cjk(x.ev.time||'未公布'))}</div><div><h3><button data-open-detail="${esc(x.id)}"${x.hasSnapshot?' data-snapshot="1"':''}>${esc(cjk(x.ev.title))}</button></h3><div class="event-meta">${esc(x.ev.star||'')} · ${esc(cjk([x.ev.location,x.ev.city].filter(Boolean).join(' · ')))}</div>${x.snapshot?'<span class="status">HISTORICAL SNAPSHOT · 收藏時原文</span>':x.current?'<span class="status">CURRENT JSON RECORD</span>':'<span class="status">ID ONLY · 原活動快照缺失</span>'}</div><div class="actions"><button class="btn btn-ghost" data-open-detail="${esc(x.id)}"${x.hasSnapshot?' data-snapshot="1"':''}>詳情</button><button class="btn btn-ghost" data-save="${esc(x.id)}">取消收藏</button></div></article>`:`<article class="r04-plan-row"><div class="meta">ID ONLY</div><div><h3>無法解析的收藏項目</h3><span class="status">${esc(x.id)}</span></div><div class="actions"><button class="btn btn-ghost" data-remove-saved="${esc(x.id)}">移除</button></div></article>`).join(''):'<div class="r04-empty">尚無本機收藏。從 HOME 或 LINEUP 收藏正式行程後，這裡會保存 ID 與完整快照。</div>';
  }
  function renderR04All(){renderR04Upcoming();renderR04Lineup();renderR04Spots();renderR04Timeline();renderR04Plan();}
  // Add member packs to display-only UI. Existing load/validation remains authoritative.
  if(typeof applyTextPacks==='function'){
    const oldApplyTextPacks=window.applyTextPacks;
    if(oldApplyTextPacks)window.applyTextPacks=function(data){const ok=oldApplyTextPacks.apply(this,arguments);if(ok)window.CHASING_TEXT_PACK=data;return ok;};
  }
  if(typeof PAGE_TITLES!=='undefined')Object.assign(PAGE_TITLES,{discover:'HOME',lineup:'LINEUP',calendar:'MULTITRACK',spots:'SPOTS',profile:'MY PLAN'});
  if(typeof window.switchPage==='function'){
    const originalSwitch=window.switchPage;
    window.switchPage=function(page){const result=originalSwitch.apply(this,arguments);$$('[data-r04-route]').forEach(b=>b.classList.toggle('active',b.dataset.r04Route===page));if(page==='lineup')renderR04Lineup();if(page==='spots')renderR04Spots();if(page==='calendar')renderR04Timeline();if(page==='profile')renderR04Plan();if(page==='discover')renderR04Upcoming();return result;};
  }
  if(typeof window.renderEvents==='function'){
    const originalRenderEvents=window.renderEvents;
    window.renderEvents=function(){const out=originalRenderEvents.apply(this,arguments);renderR04Upcoming();if(document.getElementById('page-lineup')?.classList.contains('active'))renderR04Lineup();if(document.getElementById('page-spots')?.classList.contains('active'))renderR04Spots();if(document.getElementById('page-profile')?.classList.contains('active'))renderR04Plan();return out;};
  }
  if(typeof window.renderCalendar==='function'){
    const originalCalendar=window.renderCalendar;
    window.renderCalendar=function(){const out=originalCalendar.apply(this,arguments);renderR04Timeline();return out;};
  }
  if(typeof window.toggleSaved==='function'){
    const originalToggleSaved=window.toggleSaved;
    window.toggleSaved=function(id){const out=originalToggleSaved.apply(this,arguments);renderR04Plan();return out;};
  }
  document.addEventListener('input',e=>{if(e.target.id==='r04LineupSearch')renderR04Lineup();if(e.target.id==='r04SpotSearch')renderR04Spots();});
  document.addEventListener('change',e=>{if(e.target.id==='r04LineupType')renderR04Lineup();if(e.target.id==='r04TimelineDate'){timelineDate=e.target.value;renderR04Timeline();}});
  document.addEventListener('submit',e=>{if(e.target.id==='r04MapSearchForm'){e.preventDefault();const q=sText($('#r04MapSearch')?.value);if(!q){toast('請輸入場館名稱');return;}window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q),'_blank','noopener,noreferrer');}});
  document.addEventListener('click',e=>{const rem=e.target.closest('[data-remove-saved]');if(rem&&typeof saved!=='undefined'){try{const m=readSaved();m.delete(rem.dataset.removeSaved);localStorage.setItem(savedKey,JSON.stringify([...m].map(([id,item])=>item||id)));saved=m;renderR04Plan();}catch(_){toast('本機收藏資料受到保護，未能移除');}}});
  window.R04Integration={venueRows:r04VenueRows,venueRowsFrom:r04VenueRowsFrom,placeExcluded:r04PlaceExcluded,renderLineup:renderR04Lineup,renderSpots:renderR04Spots,renderTimeline:renderR04Timeline,renderPlan:renderR04Plan};
  document.addEventListener('DOMContentLoaded',()=>{setTimeout(renderR04All,0);});
})();
