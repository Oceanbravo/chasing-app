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
  let timelineStar='all';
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
  function timelineRows(events){
    const rows=events.flatMap(ev=>{
      const starts=timelineStarts(ev);
      return starts.length?starts:[{ev,minute:null}];
    }).sort((a,b)=>(a.minute??1440)-(b.minute??1440));
    // Map a civil day to one turn. Spread close neighbours without changing their times.
    let previous;
    for(const row of rows){
      // Keep the adjacent stop in reach, including starts without a published time.
      const gap=row.minute===null?32:(row.minute-previous?.minute)/4;
      row.angle=previous?previous.angle+Math.min(60,Math.max(32,gap)):(row.minute??1440)/4;
      previous=row;
      row.clock=row.minute===null?'—':[Math.floor(row.minute/60),row.minute%60]
        .map(n=>String(n).padStart(2,'0')).join(':');
    }
    return rows;
  }

  // Both axes use the same fixed 60 Hz spring, independent of display refresh.
  function timelineMotion(el,positions,start,pixels,paint){
    const clamp=x=>Math.max(positions[0],Math.min(positions.at(-1),x));
    const nearest=x=>positions.reduce((best,v,i)=>Math.abs(x-v)<Math.abs(x-positions[best])?i:best,0);
    let x=positions[start],target=x,velocity=0,frame=0,last=0,drag=null,moved=false;
    function stop(){cancelAnimationFrame(frame);frame=0;}
    function tick(now){
      if(!el.isConnected)return;
      for(let n=0;n<5&&now-last>=16.66;n++){
        velocity=(velocity+(target-x)*.13)*.74;
        x=clamp(x+velocity);
        last+=16.66;
      }
      if(Math.abs(target-x)+Math.abs(velocity)<.002){
        x=target; velocity=0; frame=0;
      }else frame=requestAnimationFrame(tick);
      paint(x,nearest(x));
    }
    function go(i,speed=0){
      stop();
      target=positions[Math.max(0,Math.min(positions.length-1,i))];
      velocity=speed;
      last=performance.now();
      if(matchMedia('(prefers-reduced-motion: reduce)').matches){
        x=target; paint(x,nearest(x));
      }else frame=requestAnimationFrame(tick);
    }
    el.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      stop(); moved=false; velocity=0;
      drag={id:e.pointerId,origin:e.clientX,prev:e.clientX,time:e.timeStamp};
    };
    el.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return;
      if(!moved&&Math.abs(e.clientX-drag.origin)<5)return;
      moved=true;
      el.setPointerCapture(e.pointerId);
      const dx=(drag.prev-e.clientX)/pixels();
      velocity=.4*velocity+.6*dx*16.66/Math.max(8,e.timeStamp-drag.time);
      x=clamp(x+dx);
      drag.prev=e.clientX;drag.time=e.timeStamp;
      paint(x,nearest(x));
    };
    el.onpointerup=el.onpointercancel=el.onpointerleave=e=>{
      if(drag?.id!==e.pointerId)return;
      const speed=moved&&e.type==='pointerup'&&e.timeStamp-drag.time<90?velocity:0;
      drag=null;
      go(nearest(x+speed*4),speed);
    };
    el.addEventListener('click',e=>{
      if(moved&&e.detail){e.stopImmediatePropagation();e.preventDefault();}
    },true);
    el.onkeydown=e=>{
      const delta={ArrowLeft:-1,ArrowRight:1,PageUp:-7,PageDown:7}[e.key];
      if(delta){e.preventDefault();go(nearest(target)+delta);}
      if(e.key==='Home'||e.key==='End'){e.preventDefault();go(e.key==='Home'?0:positions.length-1);}
    };
    paint(x,start);
    return {go,stop,refresh:()=>paint(x,nearest(x))};
  }

  // Both rails use y = depth * (2x / width)^2, mirrored about the gap.
  const rail=`<svg class="xy-rail" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
    <path d="M0 100 Q50 -100 100 100" vector-effect="non-scaling-stroke"/></svg>`;
  const depth=width=>Math.min(76,width*.105);
  const bend=(dx,width)=>width?depth(width)*(2*dx/width)**2:0;
  let disposeTimeline;
  function renderR04Timeline(){
    const host=$('#r04TimelinePanel');
    if(!host?.getClientRects().length||!window.ChasingDatabase)return;
    disposeTimeline?.();
    // Share artist naming (e.g. NAYEON) but never the home filter.
    const events=(ChasingDatabase.events||[]).filter(ev=>ev && validDate(ev.date)
      && (typeof REMOVED_EVENT_IDS==='undefined'||!REMOVED_EVENT_IDS.has(ev.id)));
    const artist=ev=>sText(window.eventArtistKey?.(ev) ?? ev.star);
    const stars=['all', ...new Set(events.map(artist).filter(Boolean))];
    if(!stars.includes(timelineStar))timelineStar='all';
    const filteredEvents=timelineStar==='all'?events:events.filter(ev=>artist(ev)===timelineStar);
    const byDate=new Map();
    for(const ev of filteredEvents){
      if(!byDate.has(ev.date))byDate.set(ev.date,[]);
      byDate.get(ev.date).push(ev);
    }
    const today=isoToday(),days=timelineDays(byDate.keys(),today);
    const month=new Intl.DateTimeFormat(document.documentElement.lang,{year:'numeric',month:'long',timeZone:'UTC'});
    const starTabs=stars.map(s=>{
      const on=s===timelineStar;
      const label=s==='all'?t('全部'):s;
      return `<button type="button" role="tab" aria-selected="${on}" class="xy-artist${on?' is-on':''}" data-timeline-star="${esc(s)}">${esc(label)}</button>`;
    }).join('');
    host.innerHTML=`<div class="xy-artists" role="tablist" aria-label="${esc(t('藝人篩選'))}">${starTabs}</div>
      <div class="xy-month"></div>
      <div class="xy-strip" role="group" tabindex="0" aria-label="${esc(t('日期與場次'))}">${rail}</div>
      <div class="xy-agenda"></div>`;
    const bar=host.querySelector('.xy-artists'), selected=bar.querySelector('.is-on');
    bar.scrollLeft=selected.getBoundingClientRect().left-bar.getBoundingClientRect().left+(selected.offsetWidth-bar.clientWidth)/2;
    host.querySelectorAll('[data-timeline-star]').forEach(btn=>{
      btn.onclick=()=>{
        const next=btn.getAttribute('data-timeline-star')||'all';
        if(next===timelineStar)return;
        timelineStar=next;
        renderR04Timeline();
      };
    });
    const strip=host.querySelector('.xy-strip'),agenda=host.querySelector('.xy-agenda');
    const cache=new Map();
    const rowsFor=date=>{
      if(!cache.has(date))cache.set(date,timelineRows(byDate.get(date)||[]));
      return cache.get(date);
    };
    let active=-1,orbit;
    function showDay(index){
      orbit?.stop();orbit=null;
      active=index;timelineDate=days[index];
      host.querySelector('.xy-month').textContent=month.format(new Date(timelineDate));
      const rows=rowsFor(timelineDate);
      const next=days.findIndex((d,i)=>i>index&&byDate.has(d));
      agenda.innerHTML=`<div class="xy-arc" tabindex="0" role="group" aria-label="${esc(t('時間軸'))}">
        ${rail}
        ${rows.map((row,i)=>`<button data-point="${i}" aria-label="${esc(row.clock+' '+(row.label||row.ev.title))}"><time>${row.clock}</time></button>`).join('')}
        <div class="xy-focus${timelineDate<today?' is-past':''}" aria-live="polite"></div></div>
        <div class="xy-next"></div>`;
      const arc=agenda.firstElementChild,focus=arc.lastElementChild,bar=agenda.lastElementChild;
      function nextBar(i){
        const same=i+1<rows.length,day=same?index:next;
        if(day<0){bar.textContent=t('暫無下一場');return;}
        const row=rowsFor(days[day])[same?i+1:0];
        bar.innerHTML=`<button><small>${esc(t('下一場'))}　${days[day]}　${row.clock}</small>
          <b>${esc(cjk(row.label||row.ev.title))}</b></button>`;
        bar.firstElementChild.onclick=()=>same?orbit.go(i+1):ruler.go(day);
      }
      if(!rows.length){
        focus.innerHTML=`<p>${esc(t('這一天暫無行程'))}</p>`+
          (next<0?'':`<button>${esc(t('下一場'))}　${days[next]} →</button>`);
        if(next>=0)focus.lastElementChild.onclick=()=>ruler.go(next);
        nextBar(-1);return;
      }
      const points=arc.querySelectorAll('[data-point]');
      let current=-1;
      const radius=()=>Math.max(125,Math.min(335,arc.clientWidth*.445));
      orbit=timelineMotion(arc,rows.map(r=>r.angle),0,()=>radius()*Math.PI/180,(angle,i)=>{
        const r=radius();
        const width=arc.clientWidth;
        const focusDepth=Math.exp(-(((rows[i].angle-angle)/12)**2));
        focus.style.transform=`translateY(${-5*focusDepth}px) scale(${.97+.115*focusDepth})`;
        points.forEach((p,j)=>{
          const a=(rows[j].angle-angle)*Math.PI/180;
          p.hidden=Math.abs(a)>1.24;
          if(!p.hidden){
            const dx=r*Math.sin(a),distance=Math.abs(a)/1.24;
            const z=1-distance*.32+.14*Math.exp(-((a/.21)**2));
            p.style.transform=`translate(-50%,-50%) translate3d(${dx}px,${bend(dx,width)}px,${-60*distance}px) rotateY(${a*37}deg) scale(${z})`;
            p.style.opacity=1-.36*distance;
            p.style.filter=distance<.01?'none':`blur(${distance*.85}px)`;
          }
          p.classList.toggle('selected',i===j);
          if(i===j)p.dataset.openDetail=rows[j].ev.id;else delete p.dataset.openDetail;
        });
        if(i===current)return;
        current=i;
        const {ev,label,zone}=rows[i];
        focus.innerHTML=`<button data-open-detail="${esc(ev.id)}">
          <small>${esc(zone||t('時間待官方確認'))}${timelineDate<today?' · '+esc(t('已結束')):''}</small>
          <strong>${esc(cjk(ev.title))}</strong>${label?`<span>${esc(cjk(label))}</span>`:''}</button>`;
        nextBar(i);
      });
      points.forEach((p,i)=>p.onclick=()=>{if(current!==i)orbit.go(i);});
    }
    const step=()=>Math.min(82,Math.max(54,strip.clientWidth/12));
    const nodes=new Map();
    const initial=days.indexOf(timelineDate);
    const ruler=timelineMotion(strip,days.map((_,i)=>i),initial<0?days.indexOf(today):initial,step,(x,index)=>{
      const width=strip.clientWidth;
      host.style.setProperty('--bend',depth(width)+'px');
      const span=Math.max(3,Math.ceil(width/step()*.64));
      for(const [i,node] of nodes){
        if(Math.abs(i-x)>span){node.remove();nodes.delete(i);}
      }
      for(let i=Math.max(0,Math.ceil(x-span));i<=Math.min(days.length-1,x+span);i++){
        let node=nodes.get(i);
        if(!node){
          node=document.createElement('button');
          const date=days[i],count=t('{count} 場',{count:byDate.get(date)?.length||0});
          node.dataset.date=date;node.tabIndex=-1;
          node.setAttribute('aria-label',date+' · '+count);
          node.innerHTML=`<b>${date.slice(-2)}</b><small>${esc(count)}</small>`;
          node.onclick=()=>ruler.go(i);
          strip.append(node);nodes.set(i,node);
        }
        const u=(i-x)/span,d=Math.abs(u),a=u*74,rad=a*Math.PI/180;
        const lift=Math.exp(-Math.pow((i-x)*1.18,2));
        const scale=.42+.58*(1-d)+.37*lift;
        const dx=span*step()*Math.sin(rad)/1.292;
        const y=-bend(dx,width)-3*lift;
        node.style.transform=`translate(-50%,-50%) translate3d(${dx}px,${y}px,${35*lift-105*d*d}px) rotateY(${a}deg) scale(${scale})`;
        node.style.filter=d<.02?"none":`blur(${2.2*d*d}px)`;
        node.style.opacity=1-d*d;
        node.lastElementChild.style.opacity=Math.max(0,1-Math.abs(i-x)*1.25);
        if(i===index)node.setAttribute('aria-current','date');else node.removeAttribute('aria-current');
      }
      if(active!==index)showDay(index);
    });
    let lastW=strip.clientWidth,resizeRaf=0;
    const resize=new ResizeObserver(()=>{
      // 回调内改 DOM 会触发 ResizeObserver loop 报错；延到下一帧且宽度没变不刷新
      if(strip.clientWidth===lastW)return;
      lastW=strip.clientWidth;
      cancelAnimationFrame(resizeRaf);
      resizeRaf=requestAnimationFrame(()=>{ruler.refresh();orbit?.refresh();});
    });
    resize.observe(strip);
    disposeTimeline=()=>{resize.disconnect();ruler.stop();orbit?.stop();};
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
    for(const [id] of saved){const hold=!!(window.ChasingHold&&window.ChasingHold.isHoldEventId(id));const current=(hold||(typeof REMOVED_EVENT_IDS!=='undefined'&&REMOVED_EVENT_IDS.has(id)))?null:ChasingDatabase.events.find(e=>e.id===id)||null;rows.push({id,ev:current,current,hasSnapshot:false,snapshot:false,hold,removed:typeof REMOVED_EVENT_IDS!=='undefined'&&REMOVED_EVENT_IDS.has(id)});}
    rows.sort((a,b)=>(a.ev&&b.ev&&typeof compareEventsForList==='function')?compareEventsForList(a.ev,b.ev,isoToday()):String(a.ev?.date||'').localeCompare(String(b.ev?.date||'')));
    const settingsCount=$('#settingsCount');
    if(settingsCount)settingsCount.textContent=t('{count} 項',{count:rows.length});
    const count=$('#r04PlanCount');if(count)count.textContent=t('{count} 筆',{count:rows.length});
    host.innerHTML=rows.length?rows.map((x,i)=>x.ev?`<article class="r04-plan-row${validDate(x.ev.date)&&safeDateSep(x.ev.date,'-')<isoToday()?' is-past':''}"><div class="meta">${esc(typeof fmtDateWeekday==='function'?fmtDateWeekday(x.ev.date):fmtDate(x.ev.date))}<br>${esc(typeof eventTimeLabel==='function'?eventTimeLabel(x.ev):(x.ev.time?cjk(x.ev.time):t('未公布')))}</div><div><h3><button data-open-detail="${esc(x.id)}"${x.hasSnapshot?' data-snapshot="1"':''}>${esc(cjk(typeof eventShortTitle==='function'?eventShortTitle(x.ev):x.ev.title))}</button>${validDate(x.ev.date)&&safeDateSep(x.ev.date,'-')<isoToday()?`<span class="ev-ended">${esc(t('已結束'))}</span>`:''}</h3><div class="event-meta">${esc(x.ev.star||'')} · ${esc(cjk([x.ev.location,x.ev.city].filter(Boolean).join(' · ')))}</div>${x.snapshot?'<span class="status" data-ui-text="收藏時的資料">收藏時的資料</span>':x.current?'<span class="status" data-ui-text="目前行程">目前行程</span>':'<span class="status" data-ui-text="原活動快照缺失">原活動快照缺失</span>'}</div><div class="actions"><button class="btn btn-ghost" data-open-detail="${esc(x.id)}"${x.hasSnapshot?' data-snapshot="1"':''} data-ui-text="詳情">詳情</button><button class="btn btn-ghost" data-save="${esc(x.id)}" data-ui-text="取消收藏">取消收藏</button></div></article>`:`<article class="r04-plan-row"><div class="meta" data-ui-text="本機收藏">本機收藏</div><div><h3>${x.hold?'暫緩公開（HOLD，不顯示行程內容）':x.removed?'已下架（來源未核實，不再顯示行程）':'無法解析的收藏項目'}</h3><span class="status">${esc(x.id)}</span></div><div class="actions"><button class="btn btn-ghost" data-remove-saved="${esc(x.id)}" data-ui-text="移除">移除</button></div></article>`).join(''):'<div class="r04-empty" data-ui-text="尚無收藏。在活動詳情點「收藏」，就能在這裡找到。">尚無收藏。在活動詳情點「收藏」，就能在這裡找到。</div>';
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
    window.switchPage=function(page){const result=originalSwitch.apply(this,arguments);const tab=page==='settings'?'profile':page==='lineup'?'discover':page==='spots'?'calendar':page;$$('[data-r04-route]').forEach(b=>{const on=b.dataset.r04Route===tab;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});if(page==='lineup')renderR04Lineup();if(page==='calendar'||page==='spots'){renderR04Timeline();if((window.__chasingEventsView||'timeline')==='map'){renderR04Spots();window.ChasingVenueMap?.mountSpots();}}if(page==='profile')renderR04Plan();return result;};
  }
  if(typeof window.renderEvents==='function'){
    const originalRenderEvents=window.renderEvents;
    window.renderEvents=function(){const out=originalRenderEvents.apply(this,arguments);if(document.getElementById('page-lineup')?.classList.contains('active'))renderR04Lineup();if(document.getElementById('page-calendar')?.classList.contains('active')&&(window.__chasingEventsView||'timeline')==='map')renderR04Spots();if(document.getElementById('page-profile')?.classList.contains('active'))renderR04Plan();return out;};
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
  window.addEventListener('chasing-venues-ready',()=>{if(document.getElementById('page-calendar')?.classList.contains('active')&&(window.__chasingEventsView||'timeline')==='map')renderR04Spots();});
  document.addEventListener('DOMContentLoaded',()=>{setTimeout(renderR04All,0);});
})();
