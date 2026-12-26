/* R04 presentation adapters over the pinned production application's existing data and business logic.
   This file adds views only; data verification, loading, event detail, calendar, storage and KOPIS remain in index.html. */
(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  const $$=s=>Array.from(document.querySelectorAll(s));
  const esc=window.escapeHtml,t=window.ChasingLocale.t;
  const sText=v=>typeof v==='string'?v.trim():'';
  const validDate=v=>typeof parseSafeDate==='function'&&!!parseSafeDate(v);
  const isoToday=()=>typeof shanghaiToday==='function'?shanghaiToday():(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;})();
  let timelineDate='';
  const cjk=v=>typeof displayText==='function'?displayText(v):v;
  function r04EventCard(ev){
    const location=cjk([ev.city,ev.location].filter(Boolean).join(' · ') || t('場館待官方確認'));
    const short=typeof eventShortTitle==='function'?eventShortTitle(ev):ev.title;
    const when=typeof fmtDateWeekday==='function'?fmtDateWeekday(ev.date):fmtDate(ev.date);
    const clock=typeof eventTimeLabel==='function'?eventTimeLabel(ev):(ev.time?cjk(ev.time):t('未公布'));
    const trust=typeof trustLine==='function'?`<p class="r04-trust">${esc(trustLine(ev))}</p>`:'';
    const past=validDate(ev.date)&&safeDateSep(ev.date,'-')<isoToday();
    return `<article class="r04-data-row${past?' is-past':''}" data-r04-event="${esc(ev.id)}">
      <div class="r04-data-time">${esc(when)}<br>${esc(clock)}</div>
      <div><h3><button data-open-detail="${esc(ev.id)}">${esc((short?cjk(short):t('活動名稱待官方確認')))} <span aria-hidden="true">›</span></button>${past?`<span class="ev-ended">${esc(t('已結束'))}</span>`:''}</h3><p>${esc(location)}</p>${trust}</div>
    </article>`;
  }
  function renderR04Lineup(){
    const artistHost=$('#r04LineupArtist');
    if(!artistHost||!window.ChasingDatabase)return;
    const {catalog,account}=window.ChasingUIV2.read(), q=sText($('#r04LineupSearch')?.value).toLowerCase();
    // Use approved identities from Muse. Only the baseline live IVE display can fall back to existing data.
    const artists=[...catalog.artists.values()].map(a=>({...a,connected:true}));
    const packs=window.CHASING_TEXT_PACK?.groups||[];
    if(!artists.some(a=>a.name.toUpperCase()==='IVE')&&visibleStars().some(s=>s.name==='IVE')){
      const g=packs.find(g=>g.name==='IVE'), members=Array.isArray(g?.members)?g.members:[];
      artists.unshift({id:'baseline:IVE',name:'IVE',aliases:[],members:members.map(m=>({name:m.names?.en||m.name,nameZhHant:m.names?.zh||''})).filter(m=>m.name),connected:false});
    }
    const list=artists.filter(a=>[a.name,...a.aliases,...a.members.flatMap(m=>[m.name,m.nameZhHant])].some(s=>s.toLowerCase().includes(q)));
    artistHost.innerHTML=list.map((a,i)=>{
      const followed=account.followedArtistIds.includes(a.id);
      const follow=a.connected&&account.auth==='signed-in'&&window.ChasingUIV2.hasAction('setFollow')?
        `<button class="btn btn-ghost" data-ui-action="setFollow" data-artist-id="${esc(a.id)}" data-enabled="${!followed}" aria-pressed="${followed}"${navigator.onLine===false?' disabled':''}>${t(followed?'取消關注':'關注')}</button>`:'';
      const members=a.members.length?`<ul class="ui-v2-members" aria-label="${esc(t('{artist} 成員',{artist:a.name}))}" role="list">${a.members.map(m=>`<li><span>${esc(m.name)}</span>${m.nameZhHant&&m.nameZhHant!==m.name?` <small lang="zh-Hant">${esc(m.nameZhHant)}</small>`:''}</li>`).join('')}</ul>`:'';
      return `<section class="r04-artist-index">
        <span class="num">${String(i+1).padStart(2,'0')}</span>
        <div><h2><button type="button" data-lineup-star="${esc(a.name)}">${esc(a.name)}</button></h2>
        ${members}${follow}</div></section>`;
    }).join('')||'<p class="r04-empty" data-ui-text="尚無符合條件的正式藝人資料。">尚無符合條件的正式藝人資料。</p>';
  }
  // R04-VENUE-LOGIC-START (pure; static test extracts this block and runs it in node)
  function r04PlaceExcluded(v){
    const s=typeof v==='string'?v.trim():'';
    if(!s)return true;
    if(/^(未公布|未公佈|待確認|待确认|待核|待覈實|待核实|未知|TBA\b|TBD\b)/i.test(s))return true;
    if(/^(場館官方未公開|场馆官方未公开)$/.test(s))return true;
    return /(線上|线上|\bonline\b|某所|都内某|市内某|會場未定|会场未定|未定)/i.test(s); // 東京都内某所等模糊地點不進地點索引
  }
  function r04FoldPlace(v){
    return String(v||'').trim().toLowerCase().replace(/[\s·・,，.。()（）\[\]【】\-_/]/g,'');
  }
  function r04HanFold(v){
    return r04FoldPlace(v).replace(/尔/g,'爾').replace(/东/g,'東').replace(/馆/g,'館').replace(/场/g,'場').replace(/国/g,'國').replace(/竞/g,'競');
  }
  function r04SamePlace(a,b){
    const x=r04HanFold(a), y=r04HanFold(b);
    return !!x && x===y;
  }
  function r04VenueNameMissing(name,city){
    const n=typeof name==='string'?name.trim():'';
    if(r04PlaceExcluded(n))return true;
    return !!(city && r04SamePlace(n,city));
  }
  function r04VenueGroupKey(name){
    const raw=String(name||''), fold=r04HanFold(raw);
    if(/kyocera|京セラ|京瓷/.test(raw)||/kyocera|京セラ|京瓷/.test(fold))return 'g:kyocera-dome';
    if(/tokyodome|東京ドーム|东京巨蛋|東京巨蛋/.test(fold)||/tokyo\s*dome/i.test(raw))return 'g:tokyo-dome';
    if(/mufg/.test(fold)||/国立競技場|国立竞技场|國立競技場/.test(raw))return 'g:mufg-kokuritsu';
    if(/gocheok|高尺天空/.test(fold)||/gocheok/i.test(raw))return 'g:gocheok';
    return 'n:'+fold;
  }
  function r04VenueLabel(names){
    const uniq=[];
    for(const n of names||[]){
      const s=typeof n==='string'?n.trim():'';
      if(s&&!uniq.some(x=>r04FoldPlace(x)===r04FoldPlace(s)))uniq.push(s);
    }
    if(!uniq.length)return '';
    const score=n=>{
      const han=(n.match(/[\u4e00-\u9fff]/g)||[]).length;
      const kana=/[ぁ-ヿ]/.test(n);
      return han*8+(kana?0:4)+(/[A-Za-z]/.test(n)&&han?1:0);
    };
    const ranked=[...uniq].sort((a,b)=>score(b)-score(a)||b.length-a.length);
    const primary=ranked[0];
    const extras=ranked.slice(1).filter(n=>{
      const p=primary.toLowerCase(), q=n.toLowerCase();
      return !p.includes(q)&&!q.includes(p);
    });
    return extras.length?primary+'（'+extras.join('／')+'）':primary;
  }
  function r04VenueRowsFrom(events){
    const by=new Map();const t=v=>typeof v==='string'?v.trim():'';
    for(const ev of events||[]){
      const name=t(ev.location),city=t(ev.city),country=t(ev.country);
      // 正式資料目前無 country 欄：保持空字串，不虛構、不用 scope 冒充國家。
      // 場館名為空、或與城市名相同（含簡繁），不生成場館行。
      if(r04VenueNameMissing(name,city)||r04PlaceExcluded(city))continue;
      const group=r04VenueGroupKey(name);
      const key=group.startsWith('g:')?group:group+'\u0000'+r04HanFold(city);
      if(!by.has(key))by.set(key,{name,names:[],city,country,address:t(ev.address),events:[]});
      const item=by.get(key);
      if(!item.names.includes(name))item.names.push(name);
      item.events.push(ev);
      if(!item.address&&ev.address)item.address=t(ev.address);
      if(!item.city&&city)item.city=city;
    }
    return [...by.values()].map(item=>{item.name=r04VenueLabel(item.names);return item;})
      .sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant')||a.city.localeCompare(b.city,'zh-Hant')||a.country.localeCompare(b.country,'zh-Hant'));
  }
  // R04-VENUE-LOGIC-END
  function r04VenueRows(){return r04VenueRowsFrom(ChasingDatabase.events);}
  function renderR04Spots(){
    const host=$('#r04SpotList');if(!host||!window.ChasingDatabase)return;
    const query=sText($('#r04SpotSearch')?.value).toLowerCase();
    const all=r04VenueRows();const rows=all.filter(v=>[v.name,v.city,v.country,v.address].join(' ').toLowerCase().includes(query));
    const counter=$('#r04SpotCount');if(counter)counter.textContent=t('{count} 筆',{count:rows.length});
    host.innerHTML=rows.length?rows.map((v,i)=>{
      const ev=v.events[0];
      let venue=null;
      for(const n of v.names||[v.name]){venue=window.ChasingVenueMap?.venueForLocation(n);if(venue)break;}
      if(!venue)for(const item of v.events){const hits=window.ChasingVenueMap?.venuesForEvent?.(item)||[];if(hits[0]){venue=hits[0];break;}}
      const nav=venue?window.ChasingVenueMap.navButtons(venue):(typeof venueSearch==='function'?venueSearch(ev):'');
      return `<article class="r04-spot"><span class="r04-spot-num">${String(i+1).padStart(2,'0')}</span><div><div class="r04-spot-name">${esc(cjk(v.name))}</div><div class="r04-spot-meta">${esc(cjk([v.city,v.country,v.address].filter(Boolean).join(' · ')||t('地區待官方確認')))}</div><div class="r04-row-actions">${nav}<button class="btn btn-ghost" data-open-detail="${esc(ev.id)}" data-ui-text="相關行程">相關行程</button></div></div></article>`;
    }).join(''):'<div class="r04-empty" data-ui-text="正式行程沒有符合條件的具體地點。">正式行程沒有符合條件的具體地點。</div>';
  }
  // Civil dates and wall-clock times stay in the source's zone.
  const dayMs=86400000;
  function timelineDays(dates,today){
    const sorted=[...dates,today].sort();
    const last=Date.parse(sorted.at(-1))+31*dayMs;
    const days=[];
    for(let ms=Date.parse(sorted[0])-31*dayMs;ms<=last;ms+=dayMs){
      days.push(new Date(ms).toISOString().slice(0,10));
    }
    return days;
  }
  function timelineStarts(ev){
    const sessions=Array.isArray(ev.sessions)?ev.sessions.filter(s=>s?.start_time):[];
    const raw=sText(ev.time);
    // Explicit show time wins over door time. Don't parse mixed multi-day text.
    const match=raw.match(/[開开]演\s*(\d{1,2}:\d{2})/)||raw.match(/^(\d{1,2}:\d{2})/);
    const starts=sessions.length?sessions:[{start_time:match?.[1]}];
    return starts.flatMap(s=>{
      const parts=/^(\d{1,2}):(\d{2})$/.exec(s.start_time);
      if(!parts || +parts[1]>23 || +parts[2]>59)return [];
      const zone=s.timezone||raw.match(/\b(KST|JST|HKT|ICT)\b/)?.[1]||ev.timezone||t('時區待確認');
      return [{ev,zone,minute:Number(parts[1])*60+Number(parts[2]),label:s.label}];
    });
  }
  function timelineGap(minutes){
    // A minimum row protects near-simultaneous labels. Cap long gaps.
    return Math.max(62,Math.min(138,minutes*1.8));
  }
  function timelineTrack(rows,unknown){
    const artist=ev=>eventArtistKey(ev)||t('待確認');
    const lanes=[...new Set(rows.map(r=>artist(r.ev)))];
    const minutes=[...new Set(rows.map(r=>r.minute))].sort((a,b)=>a-b);
    const sessions=rows.some(r=>r.label);
    const count=sessions?t('{count} 個子場次',{count:rows.length}):t('{count} 場',{count:new Set(rows.map(r=>r.ev.id)).size});
    const heading=unknown?t('時間待官方確認'):rows[0].zone;
    const tracks=minutes.map((minute,i)=>{
      const height=i+1<minutes.length?timelineGap(minutes[i+1]-minute):0;
      const stamp=unknown?'—':[Math.floor(minute/60),minute%60].map(n=>String(n).padStart(2,'0')).join(':');
      return `<div class="xy-tick" style="min-height:${height}px">
        <time>${stamp}</time>
        ${lanes.map(name=>`<div>${rows.filter(r=>r.minute===minute&&artist(r.ev)===name).map(({ev,label})=>{
          const title=cjk(eventShortTitle(ev));
          const note=[label?title:cjk(ev.city||''),timelineDate<isoToday()?t('已結束'):''].filter(Boolean).join(' · ');
          return `<button class="xy-node${timelineDate<isoToday()?' is-past':''}" data-open-detail="${esc(ev.id)}">
            <b>${esc(label||title)}</b>${note?`<small>${esc(note)}</small>`:''}</button>`;
        }).join('')}</div>`).join('')}
      </div>`;
    }).join('');
    return `<section class="xy-track" style="--lanes:${lanes.length}">
      <h3>${esc(heading)} <small class="${sessions?'xy-sessions':''}">${esc(count)}</small></h3>
      <div class="xy-lanes"><span></span>${lanes.map(name=>`<b>${esc(name)}</b>`).join('')}</div>
      ${tracks}</section>`;
  }
  function timelineAgenda(events){
    const zones=new Map(),unknown=[];
    for(const ev of events){
      const starts=timelineStarts(ev);
      if(!starts.length)unknown.push({ev,minute:null});
      for(const row of starts){
        if(!zones.has(row.zone))zones.set(row.zone,[]);
        zones.get(row.zone).push(row);
      }
    }
    const date=new Date(timelineDate).toLocaleDateString(document.documentElement.lang,
      {timeZone:'UTC',year:'numeric',month:'long',day:'numeric',weekday:'long'});
    return `<h2 class="xy-day">${esc(date)}<small>${esc(t('{count} 場',{count:events.length}))}</small></h2>`+
      [...zones.values()].map(rows=>timelineTrack(rows,false)).join('')+
      (unknown.length?timelineTrack(unknown,true):'')+
      (events.length?'':`<p class="edition-empty">${esc(t('這一天暫無行程'))}</p>`);
  }

  function renderR04Timeline(){
    const host=$('#r04TimelinePanel');
    if(!host?.getClientRects().length||!window.ChasingDatabase)return;
    const byDate=new Map();
    for(const ev of ChasingDatabase.events){
      if(!validDate(ev.date))continue;
      if(!byDate.has(ev.date))byDate.set(ev.date,[]);
      byDate.get(ev.date).push(ev);
    }
    const today=isoToday();
    const days=timelineDays(byDate.keys(),today);
    const weekday=new Intl.DateTimeFormat(document.documentElement.lang,{weekday:'short',timeZone:'UTC'});
    host.innerHTML=`<div class="xy-ruler">
      <div class="xy-strip" role="group" aria-label="${esc(t('日期與場次'))}">
        ${days.map(date=>{
          const count=byDate.get(date)?.length||0;
          return `<button data-date="${esc(date)}" tabindex="-1" aria-label="${esc(date)} · ${esc(t('{count} 場',{count}))}">
            <small>${esc(date===today?t('今天'):weekday.format(new Date(date)))}</small>
            <b>${date.slice(5).replace('-','.')}</b><small>${esc(t('{count} 場',{count}))}</small>
          </button>`;
        }).join('')}
      </div></div><div class="xy-agenda" aria-live="polite"></div>`;
    const strip=host.querySelector('.xy-strip');
    const agenda=host.querySelector('.xy-agenda');
    const buttons=strip.children;
    let active=-1;
    const step=()=>buttons[0].getBoundingClientRect().width;
    function select(index){
      if(index===active||!buttons[index])return;
      if(active>=0){
        buttons[active].removeAttribute('aria-current');
        buttons[active].tabIndex=-1;
      }
      active=index;
      timelineDate=days[index];
      buttons[index].setAttribute('aria-current','date');
      buttons[index].tabIndex=0;
      agenda.innerHTML=timelineAgenda(byDate.get(timelineDate)||[]);
    }
    function center(index){
      select(Math.max(0,Math.min(days.length-1,index)));
      strip.scrollLeft=active*step();
    }
    const initial=days.indexOf(timelineDate);
    center(initial<0?days.indexOf(today):initial);
    strip.onscroll=()=>{
      const width=step();
      if(width)select(Math.round(strip.scrollLeft/width));
    };
    strip.onkeydown=e=>{
      const delta={ArrowLeft:-1,ArrowRight:1,PageUp:-7,PageDown:7}[e.key];
      if(!delta)return;
      e.preventDefault();
      center(active+delta);
      buttons[active].focus({preventScroll:true});
    };
    // Native momentum on touch/trackpads. Mouse dragging works without a scrollbar.
    let origin,dragged=false;
    strip.onpointerdown=e=>{
      dragged=false;
      if(e.pointerType==='mouse'&&e.button===0)origin={x:e.clientX,left:strip.scrollLeft};
    };
    strip.onpointermove=e=>{
      if(!origin||!(e.buttons&1))return;
      const dx=e.clientX-origin.x;
      if(!dragged&&Math.abs(dx)<4)return;
      dragged=true;
      strip.setPointerCapture(e.pointerId);
      strip.classList.add('dragging');
      strip.scrollLeft=origin.left-dx;
    };
    strip.onpointerup=strip.onpointercancel=()=>{
      origin=null;
      strip.classList.remove('dragging');
    };
    strip.onclick=e=>{
      const btn=e.target.closest('[data-date]');
      if(btn&&(!dragged||!e.detail))center(days.indexOf(btn.dataset.date));
    };
  }
  // Only intercept the shared Today control while the timeline is visible.
  $('#page-calendar .edition-action')?.addEventListener('click',e=>{
    if(!$('#r04TimelinePanel')?.getClientRects().length)return;
    e.stopImmediatePropagation();
    timelineDate=isoToday();
    renderR04Timeline();
  },true);

  function renderR04Plan(){
    const host=$('#r04PlanList');if(!host||typeof saved==='undefined'||!window.ChasingDatabase)return;
    const rows=[];
    for(const [id] of saved){const current=(typeof REMOVED_EVENT_IDS!=='undefined'&&REMOVED_EVENT_IDS.has(id))?null:ChasingDatabase.events.find(e=>e.id===id)||null;rows.push({id,ev:current,current,hasSnapshot:false,snapshot:false,removed:typeof REMOVED_EVENT_IDS!=='undefined'&&REMOVED_EVENT_IDS.has(id)});}
    rows.sort((a,b)=>(a.ev&&b.ev&&typeof compareEventsForList==='function')?compareEventsForList(a.ev,b.ev,isoToday()):String(a.ev?.date||'').localeCompare(String(b.ev?.date||'')));
    const settingsCount=$('#settingsCount');
    if(settingsCount)settingsCount.textContent=t('{count} 項',{count:rows.length});
    const count=$('#r04PlanCount');if(count)count.textContent=t('{count} 筆',{count:rows.length});
    host.innerHTML=rows.length?rows.map((x,i)=>x.ev?`<article class="r04-plan-row${validDate(x.ev.date)&&safeDateSep(x.ev.date,'-')<isoToday()?' is-past':''}"><div class="meta">${esc(typeof fmtDateWeekday==='function'?fmtDateWeekday(x.ev.date):fmtDate(x.ev.date))}<br>${esc(typeof eventTimeLabel==='function'?eventTimeLabel(x.ev):(x.ev.time?cjk(x.ev.time):t('未公布')))}</div><div><h3><button data-open-detail="${esc(x.id)}"${x.hasSnapshot?' data-snapshot="1"':''}>${esc(cjk(typeof eventShortTitle==='function'?eventShortTitle(x.ev):x.ev.title))}</button>${validDate(x.ev.date)&&safeDateSep(x.ev.date,'-')<isoToday()?`<span class="ev-ended">${esc(t('已結束'))}</span>`:''}</h3><div class="event-meta">${esc(x.ev.star||'')} · ${esc(cjk([x.ev.location,x.ev.city].filter(Boolean).join(' · ')))}</div>${x.snapshot?'<span class="status" data-ui-text="收藏時的資料">收藏時的資料</span>':x.current?'<span class="status" data-ui-text="目前行程">目前行程</span>':'<span class="status" data-ui-text="原活動快照缺失">原活動快照缺失</span>'}</div><div class="actions"><button class="btn btn-ghost" data-open-detail="${esc(x.id)}"${x.hasSnapshot?' data-snapshot="1"':''} data-ui-text="詳情">詳情</button><button class="btn btn-ghost" data-save="${esc(x.id)}" data-ui-text="取消收藏">取消收藏</button></div></article>`:`<article class="r04-plan-row"><div class="meta" data-ui-text="本機收藏">本機收藏</div><div><h3>${x.removed?'已下架（來源未核實，不再顯示行程）':'無法解析的收藏項目'}</h3><span class="status">${esc(x.id)}</span></div><div class="actions"><button class="btn btn-ghost" data-remove-saved="${esc(x.id)}" data-ui-text="移除">移除</button></div></article>`).join(''):'<div class="r04-empty" data-ui-text="尚無收藏。在活動詳情點「收藏」，就能在這裡找到。">尚無收藏。在活動詳情點「收藏」，就能在這裡找到。</div>';
  }
  function renderR04All(){renderR04Lineup();renderR04Spots();renderR04Timeline();renderR04Plan();}
  // Add member packs to display-only UI. Existing load/validation remains authoritative.
  if(typeof applyTextPacks==='function'){
    const oldApplyTextPacks=window.applyTextPacks;
    if(oldApplyTextPacks)window.applyTextPacks=function(data){const ok=oldApplyTextPacks.apply(this,arguments);if(ok)window.CHASING_TEXT_PACK=data;return ok;};
  }
  if(typeof PAGE_TITLES!=='undefined')Object.assign(PAGE_TITLES,{discover:'首頁',lineup:'藝人名錄',calendar:'活動',spots:'地圖',fanhub:'FanHub',profile:'我的',settings:'設定'});
  if(typeof window.switchPage==='function'){
    const originalSwitch=window.switchPage;
    window.switchPage=function(page){const result=originalSwitch.apply(this,arguments);const tab=page==='settings'?'profile':page==='lineup'?'discover':page==='spots'?'calendar':page;$$('[data-r04-route]').forEach(b=>{const on=b.dataset.r04Route===tab;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});if(page==='lineup')renderR04Lineup();if(page==='calendar'||page==='spots'){renderR04Timeline();if((window.__chasingEventsView||'calendar')==='map'){renderR04Spots();window.ChasingVenueMap?.mountSpots();}}if(page==='profile')renderR04Plan();return result;};
  }
  if(typeof window.renderEvents==='function'){
    const originalRenderEvents=window.renderEvents;
    window.renderEvents=function(){const out=originalRenderEvents.apply(this,arguments);if(document.getElementById('page-lineup')?.classList.contains('active'))renderR04Lineup();if(document.getElementById('page-calendar')?.classList.contains('active')&&(window.__chasingEventsView||'calendar')==='map')renderR04Spots();if(document.getElementById('page-profile')?.classList.contains('active'))renderR04Plan();return out;};
  }
  if(typeof window.renderCalendar==='function'){
    const originalCalendar=window.renderCalendar;
    window.renderCalendar=function(){const out=originalCalendar.apply(this,arguments);renderR04Timeline();return out;};
  }
  if(typeof window.toggleSaved==='function'){
    const originalToggleSaved=window.toggleSaved;
    window.toggleSaved=function(id){const out=originalToggleSaved.apply(this,arguments);renderR04Plan();for(const b of $$('#detailBody [data-save]')){if(b.dataset.save!==id)continue;const now=saved.has(id);b.textContent=t(now?'取消收藏':'收藏');b.setAttribute('aria-pressed',String(now));}return out;};
  }
  document.addEventListener('input',e=>{if(e.target.id==='r04LineupSearch')renderR04Lineup();if(e.target.id==='r04SpotSearch')renderR04Spots();});
  document.addEventListener('click',e=>{
    const b=e.target.closest?.('[data-lineup-star]');
    if(!b)return;
    const name=b.getAttribute('data-lineup-star')||'';
    if(typeof selectHomeArtist==='function')selectHomeArtist(name);
  });
  document.addEventListener('click',e=>{const rem=e.target.closest('[data-remove-saved]');if(rem&&typeof saved!=='undefined'){try{const m=readSaved();m.delete(rem.dataset.removeSaved);localStorage.setItem(savedKey,JSON.stringify([...m].map(([id,item])=>item||id)));saved=m;renderR04Plan();}catch(_){toast('本機收藏資料受到保護，未能移除');}}});
  window.R04Integration={venueRows:r04VenueRows,venueRowsFrom:r04VenueRowsFrom,placeExcluded:r04PlaceExcluded,venueNameMissing:r04VenueNameMissing,renderLineup:renderR04Lineup,renderSpots:renderR04Spots,renderTimeline:renderR04Timeline,renderPlan:renderR04Plan};
  window.addEventListener('chasing-language-change',()=>{
    renderTypeFilters();
    renderChips();
    renderEvents(true);
    renderR04All();
    updateOfflineBar();
  });
  window.addEventListener('chasing-venues-ready',()=>{if(document.getElementById('page-calendar')?.classList.contains('active')&&(window.__chasingEventsView||'calendar')==='map')renderR04Spots();});
  document.addEventListener('DOMContentLoaded',()=>{setTimeout(renderR04All,0);});
})();
