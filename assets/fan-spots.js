/* CHASING 場外粉絲物料點（2026-12-20，兩段式）：粉絲提前預告品項／條件，地點當日公布。
   data/fan-spots.json 由編輯人工策展（公開帖文、審核後才上），無即時個人定位，
   地點只寫公開地標文字。本輪不畫物料針（lat/lng 欄位預留，僅核實過才可填），文字為主。
   2026-12-21 改超話帖子流：登入即發（雲端 posts）＋編輯整理靜態帖，目擊也可發；只寫公開地標。 */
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
      // 未知 eventId 只丟該筆、不用整份陪葬：events 管線更新（節奏不保證）／founder 檔抓取失敗時，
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
  /* ---- 超話帖子流（2026-12-21）：雲端 posts + 編輯整理靜態，統一成帖子 ---- */
  function fanPostHttpsOrNull(v){ return fanSpotHttps(v)?v:null; }
  function fanPostAvatarOrNull(v){ // 只認本站 avatars，任意 URL 不渲染（追蹤像素）
    return typeof v==='string'&&/^https:\/\/arzmicnoslhdjmhpfjqk\.supabase\.co\/storage\/v1\/object\/public\/avatars\/[^\s"'<>]+$/.test(v)?v:null; }
  function fanPostParseCloud(row){
    if(!row||typeof row!=='object'||typeof row.id!=='string'||typeof row.star_id!=='string'||!row.star_id)return null;
    let b={}; try{ b=JSON.parse(row.body||'{}')||{}; }catch(_){ b={description:String(row.body||'')}; }
    if(b.v!==1&&!b.description)b={description:String(row.body||row.title||'')};
    const description=String(['checkin','comment'].includes(b.reportType)?(b.description||''):(b.description||row.title||'')).trim();
    if(!description&&!(['checkin','comment'].includes(b.reportType)&&fanPostHttpsOrNull(b.imageUrl)))return null;
    return {id:row.id,source:'cloud',eventId:String(b.eventId||row.star_id),eventIds:null,
      title:String(row.title||description.split('\n')[0]||'物料帖').slice(0,80),
      nickname:String(b.nickname||'粉絲').slice(0,60),description:description.slice(0,2000),
      reportType:['seen','support','checkin','comment'].includes(b.reportType)?b.reportType:'give',
      supportKind:['cafe','light','screen','metro','other'].includes(b.supportKind)?b.supportKind:'other',
      artist:String(b.artist||'').slice(0,60),group:String(b.group||'').slice(0,30),
      member:String(b.member||'').slice(0,30),parentId:String(b.parentId||'').slice(0,80),replyToId:String(b.replyToId||'').slice(0,80),replyToNick:String(b.replyToNick||'').slice(0,60),
      city:String(b.city||'').slice(0,60),
      startDate:/^\d{4}-\d{2}-\d{2}$/.test(b.startDate||'')?b.startDate:'',
      endDate:/^\d{4}-\d{2}-\d{2}$/.test(b.endDate||'')?b.endDate:'',
      dealType:row.deal_type==='trade'?'trade':'free',
      conditions:String(b.conditions||'').slice(0,500),
      place:String(row.meet_where||'').slice(0,160),timeText:String(row.meet_time||'').slice(0,160),
      seenAt:String(b.seenAt||'').slice(0,160),
      sourceUrl:fanPostHttpsOrNull(b.sourceUrl),imageUrl:fanPostHttpsOrNull(b.imageUrl),avatarUrl:fanPostAvatarOrNull(b.avatarUrl),
      createdAt:String(row.created_at||''),authorId:String(row.author_id||''),status:row.status||'published',editorial:false};
  }
  function fanPostFromStatic(s){
    const bits=[s.title,s.note,s.conditions].filter(Boolean);
    return {id:'static-'+s.id,source:'static',eventId:s.eventId,eventIds:s.eventIds||null,
      title:String(s.title||'').slice(0,80),
      nickname:s.publisher,description:bits.join('\n'),reportType:'give',dealType:s.kind,
      conditions:'',place:s.placeText||'',timeText:s.dateTbd?'':fanSpotTimeText(s),
      dateTbd:!!s.dateTbd,spotStatus:s.status,verified:s.verified,seenAt:'',sourceUrl:s.sourceUrl,imageUrl:null,
      createdAt:String(s.updatedAt||''),authorId:'',status:'published',editorial:true};
  }
  function fanPostRelative(iso,now,t){
    const s=String(iso||''); if(!s)return '';
    if(s.length===10)return s;
    const ms=(now instanceof Date?now:new Date(now)).getTime()-Date.parse(s);
    if(!Number.isFinite(ms))return s.slice(0,10);
    if(ms<60000)return t('剛剛');
    if(ms<3600000)return t('{count} 分鐘前',{count:Math.floor(ms/60000)});
    if(ms<86400000)return t('{count} 小時前',{count:Math.floor(ms/3600000)});
    if(ms<7*86400000)return t('{count} 天前',{count:Math.floor(ms/86400000)});
    return s.slice(0,10);
  }
  function fanPostCardHtml(p,esc,t,opts){
    const o=opts||{};
    const title=String(p.title|| (p.description||'').split('\n')[0] || t('物料帖')).slice(0,80);
    const supportKindLabel={cafe:'生咖',light:'燈光秀',screen:'大屏',metro:'地鐵／公交應援',other:'應援'}[p.supportKind]||'應援';
    const nowD=o.now instanceof Date?o.now:new Date();
    const todayStr=nowD.getFullYear()+'-'+String(nowD.getMonth()+1).padStart(2,'0')+'-'+String(nowD.getDate()).padStart(2,'0');
    const supportExpired=p.reportType==='support'&&p.endDate&&p.endDate<todayStr;
    const placeLine=p.reportType==='support'
      ?[supportKindLabel,p.artist,p.place&&p.city&&p.place.startsWith(p.city)?p.place:[p.city,p.place].filter(Boolean).join(' · '),
        p.startDate?(p.startDate+(p.endDate&&p.endDate!==p.startDate?' – '+p.endDate:'')):'',
        supportExpired?t('已結束'):'',t('粉絲提供 · 非官方，以原帖為準')].filter(Boolean).join(' · ')
      :[p.place,
      p.dateTbd?t('日期待站子公告'):'',
      !p.place&&p.source==='static'&&p.spotStatus==='announced'?t('地點當日公布，請留意原帖更新。'):'',
      p.reportType==='seen'&&(p.seenAt||p.timeText)?t('目擊時間 {time}',{time:p.seenAt||p.timeText}):p.timeText
    ].filter(Boolean).join(' · ');
    return `<article class="fan-post fan-post-row${p.spotStatus==='soldout'||p.spotStatus==='cancelled'||supportExpired?' fan-post-dim':''}" data-fan-post="${esc(p.id)}">
      <button type="button" class="fan-post-title" data-fan-open="${esc(p.id)}">${esc(title)}</button>
      <span class="fan-post-go" aria-hidden="true">›</span>
      <div class="fan-post-detail" hidden>
        ${o.eventLabel?`<button type="button" class="fan-post-event" data-open-detail="${esc(p.eventId)}">${esc(o.eventLabel)}</button>`:''}
        <div class="fan-post-text">${esc(p.description)}</div>
        ${p.conditions?`<div class="fan-post-conditions">${esc(p.conditions)}</div>`:''}
        ${p.imageUrl?`<img class="fan-post-img" loading="lazy" alt="" src="${esc(p.imageUrl)}">`:''}
        ${placeLine?`<div class="fan-post-place">${esc(placeLine)}</div>`:''}
        <div class="fan-checkins">
          <div class="fan-checkins-head">${esc(p.reportType==='support'
            ?t('打卡 {a} · 評論 {b}',{a:p.checkinCount??(p.checkins||[]).length,b:(p.comments||[]).filter(c=>!c.imageUrl).length})
            :t('評論 {b}',{b:(p.comments||[]).length}))}</div>
          ${(()=>{ const all=p.comments||[]; const byId=new Map(all.map(c=>[c.id,c]));
            const rootOf=c=>{ let cur=c; const seen=new Set([cur.id]); while(cur.replyToId&&byId.has(cur.replyToId)&&!seen.has(cur.replyToId)){cur=byId.get(cur.replyToId);seen.add(cur.id);} return cur.id; };
            const roots=all.filter(c=>rootOf(c)===c.id);
            const repliesOf=id=>all.filter(c=>c.id!==id&&rootOf(c)===id);
            const commentHtml=(c,isReply)=>`<div class="fan-checkin${isReply?' fan-checkin-reply-row':''}">
              ${c.avatarUrl?`<img class="fan-checkin-avatar" loading="lazy" alt="" src="${esc(c.avatarUrl)}">`:`<span class="fan-checkin-avatar fan-checkin-avatar-fallback" aria-hidden="true">${esc(String(c.nickname||'粉').slice(0,1))}</span>`}
              <div class="fan-checkin-main">
                <div class="fan-checkin-nick">${esc(c.nickname)}${p.reportType==='support'&&c.imageUrl?` <span class="fan-checkin-badge">${esc(t('打卡'))}</span>`:''}${p.authorId&&c.authorId===p.authorId?` <span class="fan-checkin-badge">${esc(t('帖主'))}</span>`:''}${c.replyToNick?` <span class="fan-checkin-reply">${esc(t('回覆'))} @${esc(c.replyToNick)}</span>`:''}</div>
                ${c.description?`<div class="fan-checkin-text">${esc(c.description)}</div>`:''}
                ${c.imageUrl?`<a class="fan-checkin-imglink" target="_blank" rel="noopener noreferrer" href="${esc(c.imageUrl)}"><img class="fan-checkin-img" loading="lazy" alt="" src="${esc(c.imageUrl)}"></a>`:''}
                <div class="fan-checkin-meta"><span class="fan-checkin-time">${esc(fanPostRelative(c.createdAt,nowD,t))}</span><span class="fan-checkin-meta-actions">
                  <button type="button" class="fan-checkin-act" data-fan-reply="${esc(p.id)}" data-fan-reply-support="${p.reportType==='support'?'1':''}" data-fan-reply-star="${esc(p.eventId)}" data-fan-reply-title="${esc(title)}" data-fan-reply-to="${esc(c.id)}" data-fan-reply-nick="${esc(c.nickname)}">${esc(t('回覆'))}</button>
                  ${o.uid&&c.authorId===o.uid?`<button type="button" class="fan-checkin-act" data-fan-delete="${esc(c.id)}">${esc(t('刪除'))}</button>`:''}
                </span></div>
              </div>
            </div>`;
            return roots.map(c=>{ const reps=repliesOf(c.id);
              return commentHtml(c,false)+(reps.length?`<button type="button" class="fan-replies-toggle" data-fan-replies-toggle aria-expanded="false" data-count="${reps.length}">${esc(t('共 {count} 條回復',{count:reps.length}))} &gt;</button><div class="fan-replies" hidden>${reps.map(r=>commentHtml(r,true)).join('')}</div>`:'');
            }).join(''); })()}
          <span class="fan-checkin-actions">
            ${p.reportType==='support'?`<button type="button" class="btn btn-ghost fan-checkin-btn" data-fan-checkin="${esc(p.id)}" data-fan-checkin-star="${esc(p.eventId)}" data-fan-checkin-support="1" data-fan-checkin-title="${esc(title)}">${esc(t('我打卡了（發照片）'))}</button>`:''}
            <button type="button" class="btn btn-ghost fan-checkin-btn" data-fan-checkin="${esc(p.id)}" data-fan-checkin-star="${esc(p.eventId)}" data-fan-checkin-support="${p.reportType==='support'?'1':''}" data-fan-checkin-title="${esc(title)}">${esc(t('寫評論'))}</button>
          </span>
        </div>
        <div class="fan-post-foot">
          ${p.sourceUrl?`<a target="_blank" rel="noopener noreferrer" href="${esc(p.sourceUrl)}" data-ui-text="查看原帖 ↗">${esc(t('查看原帖 ↗'))}</a>`:''}
          ${o.own?`<button type="button" class="fan-post-delete" data-fan-delete="${esc(p.id)}" data-ui-text="刪除我的帖子">${esc(t('刪除我的帖子'))}</button>`:''}
        </div>
      </div></article>`;
  }
  function fanFeedPosts(staticSpots,cloudRows,events,now,filterEventId){
    const rows=fanHubRows(staticSpots||[],events,now);
    const future=new Map(rows.map(r=>[r.ev.id,r]));
    const posts=[];
    for(const r of rows)for(const s of r.spots){
      // 活動級靜態帖（餐車三場）在全部流只出現一次；篩某場時該場要看得到
      if(filterEventId?r.ev.id!==filterEventId:(Array.isArray(s.eventIds)&&s.eventId!==r.ev.id))continue;
      if(!posts.some(p=>p.id==='static-'+s.id))posts.push(fanPostFromStatic(s));
    }
    const checkins=[];
    for(const row of (cloudRows||[])){
      const p=fanPostParseCloud(row);
      if(!p||p.status!=='published')continue;
      if(p.reportType==='checkin'||p.reportType==='comment'){ checkins.push(p); continue; }
      if(p.reportType!=='support'&&!future.has(p.eventId))continue;
      if(filterEventId&&p.eventId!==filterEventId)continue;
      posts.push(p);
    }
    for(const post of posts){
      post.comments=checkins.filter(c=>c.parentId===post.id)
        .sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
      post.checkins=post.reportType==='support'?post.comments.filter(c=>c.imageUrl):[];
      post.checkinCount=new Set(post.checkins.map(c=>c.authorId||c.id)).size;
    }
    const key=p=>{ const v=String(p.createdAt||'');
      // 編輯整理只有日期：按當日 00:00（+08）排，同日雲端新帖自然在前
      return Date.parse(v.length===10?v+'T00:00:00+08:00':v)||0; };
    return posts.sort((a,b)=>key(b)-key(a));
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
  let cloudCache=null, feedFilter='', feedType='', feedGroup='', feedMember='';
  const FAN_GROUP_MEMBERS={IVE:['安俞真','金秋天','直井怜','張元英','Liz','李瑞'],aespa:['Karina','Giselle','Winter','Ningning'],TWICE:['娜璉','定延','Momo','Sana','志效','Mina','多賢','彩瑛','子瑜'],NAYEON:[]};
  async function loadCloud(force){
    if(cloudCache&&!force)return cloudCache;
    const cloud=window.ChasingCloud;
    if(!cloud?.request)return {rows:[],failed:true};
    try{
      const rows=await cloud.request('/rest/v1/posts?select=id,author_id,kind,star_id,title,body,status,deal_type,meet_where,meet_time,created_at&kind=eq.free&status=eq.published&order=created_at.desc&limit=200');
      cloudCache={rows:Array.isArray(rows)?rows:[],failed:false};
    }catch(_){ cloudCache={rows:[],failed:true}; }
    return cloudCache;
  }
  const disp=v=>typeof displayText==='function'?displayText(v):v;
  function eventLabel(ev){ if(!ev)return ''; const d=fanSpotEventDates(ev); return (d[0]?d[0].slice(5)+' ':'')+(ev.star?ev.star+' · ':'')+disp((typeof eventShortTitle==='function'?eventShortTitle(ev):ev.title)||''); }
  function cardFor(post,events,showEvent){
    const uid=window.ChasingCloud?.session?.()?.user?.id||'';
    return fanPostCardHtml(post,esc,t,{now:new Date(),uid,own:!!uid&&post.authorId===uid,
      eventLabel:showEvent&&post.reportType!=='support'?eventLabel(events.find(e=>e.id===post.eventId)):''});
  }
  async function mountDetail(ev,host){
    if(!host||!ev)return;
    const [spots,cloud]=await Promise.all([load(),loadCloud()]);
    if(!host.isConnected)return;
    const events=window.ChasingDatabase?.events||[];
    const known=new Set(events.map(e=>e.id));
    const state=spots===null?{kind:'hidden',spots:[],eventId:ev.id}:fanSpotsBlockState(spots,ev,new Date(),known);
    const cloudPosts=fanFeedPosts(spots||[],cloud.rows,events,new Date(),ev.id);
    if(state.kind==='hidden'&&!cloudPosts.length){host.innerHTML='';return;}
    const cards=cloudPosts.map(x=>cardFor(x,events,false)).join('');
    host.innerHTML=`<section class="fan-spots" data-fan-spots="${cards?'cards':'empty'}">
      <h5 data-ui-text="場外粉絲物料">${esc(t('場外粉絲物料'))}</h5>
      ${cards||`<div class="fan-spots-empty"><span data-ui-text="這場還沒有場外物料預告。">${esc(t('這場還沒有場外物料預告。'))}</span>
        <span data-ui-text="登入就能發帖：你派發的，或你現場看到的。">${esc(t('登入就能發帖：你派發的，或你現場看到的。'))}</span></div>`}
      <button type="button" class="btn btn-ghost fanhub-submit-btn" data-fanhub-submit="${esc(ev.id)}" data-ui-text="發這場的物料帖">發這場的物料帖</button>
      <p class="fan-spots-note" data-ui-text="只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。">${esc(t('只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。'))}</p>
    </section>`;
  }
  async function mountHub(force){
    const host=document.getElementById('fanhubList');
    if(!host)return;
    const events=window.ChasingDatabase?.events||[];
    if(!events.length){host.innerHTML=`<div class="fanhub-empty" data-ui-text="活動載入中…">${esc(t('活動載入中…'))}</div>`;return;}
    const [spots,cloud]=await Promise.all([load(),loadCloud(force)]);
    if(!host.isConnected)return;
    const rows=fanHubRows(spots||[],events,new Date());
    if(feedFilter&&!rows.some(r=>r.ev.id===feedFilter))feedFilter='';
    const chips=`<div class="fan-feed-chips" role="tablist">
      <button type="button" class="fan-feed-chip${feedFilter?'':' on'}" data-fan-filter="" data-ui-text="全部">${esc(t('全部'))}</button>
      ${rows.map(r=>`<button type="button" class="fan-feed-chip${feedFilter===r.ev.id?' on':''}" data-fan-filter="${esc(r.ev.id)}">${esc(r.dates[0].slice(5)+' '+(r.ev.star||''))}</button>`).join('')}
    </div>`;
    const typeChips=`<div class="fan-feed-chips" role="tablist">
      <button type="button" class="fan-feed-chip${feedType?'':' on'}" data-fan-type="" data-ui-text="全部帖子">${esc(t('全部帖子'))}</button>
      <button type="button" class="fan-feed-chip${feedType==='material'?' on':''}" data-fan-type="material" data-ui-text="場外物料">${esc(t('場外物料'))}</button>
      <button type="button" class="fan-feed-chip${feedType==='support'?' on':''}" data-fan-type="support" data-ui-text="應援打卡">${esc(t('應援打卡'))}</button>
    </div>`;
    let posts=fanFeedPosts(spots||[],cloud.rows,events,new Date(),feedType==='support'?'':feedFilter);
    const groupChips=feedType!=='support'?'':`<div class="fan-feed-chips" role="tablist">
      <button type="button" class="fan-feed-chip${feedGroup?'':' on'}" data-fan-group="">${esc(t('全部團體'))}</button>
      ${Object.keys(FAN_GROUP_MEMBERS).map(g=>`<button type="button" class="fan-feed-chip${feedGroup===g?' on':''}" data-fan-group="${g}">${g}</button>`).join('')}
    </div>`+(feedGroup&&FAN_GROUP_MEMBERS[feedGroup].length?`<div class="fan-feed-chips" role="tablist">
      <button type="button" class="fan-feed-chip${feedMember?'':' on'}" data-fan-member="">${esc(t('全部（含團應援）'))}</button>
      <button type="button" class="fan-feed-chip${feedMember==='__group'?' on':''}" data-fan-member="__group">${esc(t('只看團應援'))}</button>
      ${FAN_GROUP_MEMBERS[feedGroup].map(m=>`<button type="button" class="fan-feed-chip${feedMember===m?' on':''}" data-fan-member="${esc(m)}">${esc(m)}</button>`).join('')}
    </div>`:'');
    if(feedType==='support'){ const today=new Date(); const ts=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
      posts=posts.filter(x=>x.reportType==='support'
        &&(!feedGroup||x.group===feedGroup||(!x.group&&String(x.artist||'').startsWith(feedGroup)))
        &&(!feedMember||(feedMember==='__group'?!x.member:x.member===feedMember))).sort((a,b)=>{
        const ea=a.endDate&&a.endDate<ts, eb=b.endDate&&b.endDate<ts;
        if(ea!==eb)return ea?1:-1;
        return ea?String(b.endDate).localeCompare(String(a.endDate))
          :String(a.endDate||a.startDate).localeCompare(String(b.endDate||b.startDate)); }); }
    else if(feedType==='material')posts=posts.filter(x=>x.reportType!=='support');
    const body=posts.length?posts.map(x=>cardFor(x,events,!feedFilter)).join('')
      :`<div class="fanhub-empty fan-feed-empty"><p>${esc(t(feedType==='support'?'還沒有應援打卡點。知道生咖、大屏或燈光秀，發第一帖讓大家去打卡。':'還沒有帖子。你會派物料，或現場看到了，都可以發第一帖。'))}</p>
        <button type="button" class="btn btn-primary fanhub-submit-main" data-fanhub-submit="${esc(feedFilter)}" data-ui-text="＋ 發帖">＋ 發帖</button></div>`;
    host.innerHTML=typeChips+(feedType==='support'?groupChips:chips)
      +(cloud.failed?`<p class="fan-spots-note" data-ui-text="雲端帖子暫時載入不了，先顯示編輯整理的。">${esc(t('雲端帖子暫時載入不了，先顯示編輯整理的。'))}</p>`:'')
      +(spots===null?`<p class="fan-spots-note" data-ui-text="編輯整理的物料暫時載入不了。">${esc(t('編輯整理的物料暫時載入不了。'))}</p>`:'')
      +`<div class="fan-feed">${body}</div>
      <p class="fan-spots-note" data-ui-text="只寫公開地標，不要發任何人的即時行蹤或私人聯絡方式。">${esc(t('只寫公開地標，不要發任何人的即時行蹤或私人聯絡方式。'))}</p>`;
  }
  document.addEventListener('click',async e=>{
    const tog=e.target.closest?.('[data-fan-replies-toggle]');
    if(tog){ const box=tog.nextElementSibling;
      if(box){ box.hidden=!box.hidden;
        tog.setAttribute('aria-expanded',String(!box.hidden)); tog.innerHTML=box.hidden?esc(t('共 {count} 條回復',{count:tog.dataset.count}))+' &gt;':esc(t('收起回復')); }
      return; }
    const open=e.target.closest?.('[data-fan-open]');
    if(open){
      const row=open.closest('.fan-post');
      const detail=row&&row.querySelector('.fan-post-detail');
      if(detail) detail.hidden=!detail.hidden;
      return;
    }
    const groupChip=e.target.closest?.('[data-fan-group]');
    if(groupChip){ feedGroup=groupChip.getAttribute('data-fan-group')||''; feedMember=''; mountHub(); return; }
    const memberChip=e.target.closest?.('[data-fan-member]');
    if(memberChip){ feedMember=memberChip.getAttribute('data-fan-member')||''; mountHub(); return; }
    const typeChip=e.target.closest?.('[data-fan-type]');
    if(typeChip){ feedType=typeChip.getAttribute('data-fan-type')||''; mountHub(); return; }
    const chip=e.target.closest?.('[data-fan-filter]');
    if(chip){ feedFilter=chip.getAttribute('data-fan-filter')||''; mountHub(); return; }
    const del=e.target.closest?.('[data-fan-delete]');
    if(!del)return;
    if(!confirm(t('刪除這帖？刪了就不再展示。')))return;
    del.disabled=true;
    try{
      const uid=window.ChasingCloud.session().user.id;
      await window.ChasingCloud.authed('/rest/v1/posts?id=eq.'+encodeURIComponent(del.dataset.fanDelete)+'&author_id=eq.'+encodeURIComponent(uid),
        {method:'PATCH',headers:{Prefer:'return=minimal'},body:{status:'closed',deleted_at:new Date().toISOString()}});
      cloudCache=null; window.toast?.(t('帖子已刪除。'));
      if(document.getElementById('page-fanhub')?.classList.contains('active'))mountHub(true);
      else del.closest('.fan-post')?.remove();
    }catch(err){ del.disabled=false; window.toast?.(t('刪除未完成，請稍後再試。')+(err.server?'（'+err.server+'）':'')); }
  });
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
  window.ChasingFanSpots={load,mountDetail,mountHub,refresh:()=>{cloudCache=null;return mountHub(true);},futureRows:()=>fanHubRows([],window.ChasingDatabase?.events||[],new Date())};
  load(); // 小檔平行載入，開詳情時通常已到
})();
