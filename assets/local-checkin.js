/* D05-A 本機私人文字到訪（2026-12-28）：只存這台裝置，不同步雲端、不公開、
   不請求 GPS、不收照片。owner 分桶：guest 草稿桶與 user:<uid> 桶完全隔離；
   登出不顯示帳號紀錄，訪客草稿不計數、不自動並入任何帳號，A 的紀錄永不
   轉作訪客或 B 的紀錄。場館只收 data/venues.json 已核實（verified）且
   permanent 的館；日期以場館當地時區為準，不記未來到訪。
   雲同步／照片／公開分享／場館收藏／FanHub 整合不在本輪。 */
(function(){
  'use strict';
  // LOCAL-CHECKIN-LOGIC-START（純函數；測試抽出在 node 跑，storage 由呼叫端注入）
  const LC_PREFIX='chasing-local-checkins-v1:';
  // venues.json 無時區欄位；國家→IANA 為公開地理事實，未知國家不猜、拒存。
  // AU 只收悉尼館（venues.json 現況），新國家進 venues 前須先在此補對應。
  const LC_ZONE_BY_COUNTRY={KR:'Asia/Seoul',JP:'Asia/Tokyo',VN:'Asia/Ho_Chi_Minh',
    MO:'Asia/Macau',TH:'Asia/Bangkok',PH:'Asia/Manila',TW:'Asia/Taipei',
    AU:'Australia/Sydney',CN:'Asia/Shanghai',HK:'Asia/Hong_Kong',SG:'Asia/Singapore'};
  function lcBucketKey(owner){
    return LC_PREFIX+(owner==='guest'?'guest':'user:'+encodeURIComponent(String(owner)));
  }
  function lcOwnerOf(session){
    if(!session)return 'guest';
    const uid=session.user&&session.user.id;
    return (typeof uid==='string'&&uid)?uid:null; // 有 session 無 uid＝鎖定，不降級訪客
  }
  function lcZoneOf(venue){
    return (venue&&LC_ZONE_BY_COUNTRY[venue.country])||null;
  }
  function lcValidDate(s){
    if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
    const [y,m,d]=s.split('-').map(Number);
    const dt=new Date(Date.UTC(y,m-1,d));
    return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d;
  }
  function lcValidTime(s){
    return typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  }
  function lcNowParts(zone,now){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',
      month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
      .formatToParts(now||new Date());
    const g=k=>parts.find(p=>p.type===k).value;
    return {date:g('year')+'-'+g('month')+'-'+g('day'),time:g('hour')+':'+g('minute')};
  }
  function lcTodayInZone(zone,now){ return lcNowParts(zone,now).date; }
  function lcReadBucket(storage,owner){
    const raw=storage.getItem(lcBucketKey(owner));
    if(raw===null)return [];
    const rows=JSON.parse(raw); // 損壞就 throw：呼叫端顯示錯誤、不覆寫原件
    if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.visit_id!=='string'||
      typeof r.venue_id!=='string'||!lcValidDate(r.visited_local_date)))
      throw new Error('bad checkin bucket');
    return rows;
  }
  function lcWriteBucket(storage,owner,rows){
    storage.setItem(lcBucketKey(owner),JSON.stringify(rows));
  }
  function lcValidate(input,venues,now){
    const venue=(venues||[]).find(v=>v&&v.id===input.venue_id);
    if(!venue||venue.status!=='verified'||venue.type!=='permanent')
      return {error:'venue'};
    const zone=lcZoneOf(venue);
    if(!zone)return {error:'zone'};
    if(!input.date)return {error:'date_required'};
    if(!lcValidDate(input.date))return {error:'date_invalid'};
    const time=input.time?String(input.time):null;
    if(time!==null&&!lcValidTime(time))return {error:'time_invalid'};
    const nowParts=lcNowParts(zone,now);
    if(input.date>nowParts.date||(input.date===nowParts.date&&time&&time>nowParts.time))
      return {error:'future'};
    if(!input.attested)return {error:'attest'};
    return {venue,zone,time};
  }
  function lcCreate(storage,owner,input,venues,opts){
    opts=opts||{};
    const v=lcValidate(input,venues,opts.now);
    if(v.error)return v;
    const rows=lcReadBucket(storage,owner);
    const dup=rows.find(r=>r.venue_id===v.venue.id&&r.visited_local_date===input.date);
    if(dup&&!opts.allowDuplicate)return {error:'duplicate',existing:dup};
    const ts=(opts.now||new Date()).toISOString();
    const rec={visit_id:opts.id||('v-'+Date.now().toString(36)+'-'+
        Math.random().toString(36).slice(2,10)),
      venue_id:v.venue.id,
      venue_snapshot:{name:v.venue.name,city:v.venue.city||'',country:v.venue.country},
      visited_local_date:input.date,visited_local_time:v.time,
      time_precision:v.time?'minute':'date',iana_zone:v.zone,
      note:String(input.note||'').trim().slice(0,200),
      self_attested:true,visibility:'private',draft:owner==='guest',
      revision:1,created_at:ts,updated_at:ts};
    lcWriteBucket(storage,owner,[rec,...rows]); // 寫失敗 throw：不假成功、不計數
    return {record:rec};
  }
  function lcUpdate(storage,owner,visitId,input,venues,opts){
    opts=opts||{};
    const v=lcValidate(input,venues,opts.now);
    if(v.error)return v;
    const rows=lcReadBucket(storage,owner);
    const i=rows.findIndex(r=>r.visit_id===visitId);
    if(i<0)return {error:'not_found'};
    const dup=rows.find(r=>r.visit_id!==visitId&&r.venue_id===v.venue.id&&
      r.visited_local_date===input.date);
    if(dup&&!opts.allowDuplicate)return {error:'duplicate',existing:dup};
    const rec={...rows[i],venue_id:v.venue.id,
      venue_snapshot:{name:v.venue.name,city:v.venue.city||'',country:v.venue.country},
      visited_local_date:input.date,visited_local_time:v.time,
      time_precision:v.time?'minute':'date',iana_zone:v.zone,
      note:String(input.note||'').trim().slice(0,200),
      revision:(rows[i].revision||1)+1,
      updated_at:(opts.now||new Date()).toISOString()};
    rows[i]=rec;
    lcWriteBucket(storage,owner,rows);
    return {record:rec};
  }
  function lcRevoke(storage,owner,visitId){
    const rows=lcReadBucket(storage,owner);
    const i=rows.findIndex(r=>r.visit_id===visitId);
    if(i<0)return {error:'not_found'};
    const [removed]=rows.splice(i,1);
    lcWriteBucket(storage,owner,rows);
    return {removed,remaining:rows.length};
  }
  function lcRestore(storage,owner,record){
    const rows=lcReadBucket(storage,owner);
    if(rows.some(r=>r.visit_id===record.visit_id))return {error:'exists'};
    lcWriteBucket(storage,owner,[record,...rows]);
    return {record};
  }
  function lcSort(rows){
    return [...rows].sort((a,b)=>
      b.visited_local_date.localeCompare(a.visited_local_date)||
      String(b.visited_local_time||'').localeCompare(String(a.visited_local_time||''))||
      String(b.created_at||'').localeCompare(String(a.created_at||'')));
  }
  function lcSummary(storage,owner){
    if(owner==='guest')return {count:null,drafts:lcReadBucket(storage,owner).length};
    const rows=lcReadBucket(storage,owner);
    return {count:rows.length,venues:new Set(rows.map(r=>r.venue_id)).size};
  }
  // LOCAL-CHECKIN-LOGIC-END

  const t=(k,v)=>window.ChasingLocale?.t(k,v)??k;
  const esc=s=>window.escapeHtml?window.escapeHtml(String(s??''))
    :String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let venues=null,venuesState='idle',view={kind:'list'},undo=null,notice='';
  const host=()=>document.getElementById('meCheckinsList');
  const owner=()=>lcOwnerOf(window.ChasingCloud?.session?.()||null);
  const ERR={venue:'請選擇已核實場館。',date_required:'請填到訪日期。',
    date_invalid:'日期不正確，請檢查。',time_invalid:'時間不正確，請檢查。',
    future:'不能記錄未來的到訪。',attest:'請先確認曾實際到訪此場館。',
    zone:'無法確認場館時區，暫不能保存。',not_found:'找不到這筆紀錄。'};

  function loadVenues(force){
    if(venues&&!force)return Promise.resolve(venues);
    venuesState='loading';
    return fetch('data/venues.json',{cache:'no-store'})
      .then(r=>{if(!r.ok)throw new Error('venues '+r.status);return r.json();})
      .then(doc=>{
        const seen=new Set(),out=[];
        for(const v of (doc&&Array.isArray(doc.venues)?doc.venues:[])){
          if(v&&typeof v.id==='string'&&v.id&&!seen.has(v.id)&&
             v.status==='verified'&&v.type==='permanent'&&
             typeof v.name==='string'&&v.name&&/^[A-Z]{2}$/.test(v.country||'')){
            seen.add(v.id);out.push(v);
          }
        }
        if(!out.length)throw new Error('no verified venues');
        venues=out;venuesState='ready';return venues;
      })
      .catch(e=>{venuesState='error';throw e;});
  }
  function syncCount(){
    const el=document.getElementById('meCheckinsCount');
    if(!el)return false;
    const o=owner();
    if(o==='guest'||o===null){el.textContent='';return true;}
    try{el.textContent=t('{count}次',{count:lcSummary(localStorage,o).count});}
    catch(_){el.textContent='';} // 讀不到不顯示假 0
    return true;
  }
  function statusLine(o){
    return o==='guest'
      ? '<p class="ui-v2-muted">'+esc(t('未登入只能存訪客草稿，不計入打卡次數；登入後不會自動並入帳號。'))+'</p>'
      : '<p class="ui-v2-muted">'+esc(t('只存這台裝置、未同步雲端，僅自己可見。登出後不顯示，換帳號也看不到。'))+'</p>';
  }
  function rowHtml(r,o){
    const snap=r.venue_snapshot||{};
    return '<button type="button" class="lc-row" data-lc-open="'+esc(r.visit_id)+'">'
      +'<span class="lc-row-main"><strong>'+esc(snap.name||r.venue_id)+'</strong>'
      +'<small>'+esc([snap.city,snap.country].filter(Boolean).join(' · '))+'</small></span>'
      +'<span class="lc-row-meta">'+esc(r.visited_local_date)
      +(r.visited_local_time?' '+esc(r.visited_local_time):' '+esc(t('時間未填')))
      +'<small>'+esc(o==='guest'?t('訪客草稿 · 不計數'):t('本機已保存 · 未同步雲端'))+'</small></span></button>';
  }
  function render(){
    const el=host();if(!el)return;
    syncCount();
    const o=owner();
    if(o===null){
      el.innerHTML='<p class="ui-v2-muted" role="alert">'+esc(t('無法確認帳號，私人到訪已鎖定。請重新登入。'))+'</p>';
      return;
    }
    let rows;
    try{rows=lcSort(lcReadBucket(localStorage,o));}
    catch(_){
      el.innerHTML=statusLine(o)+'<p class="ui-v2-muted" role="alert">'
        +esc(t('本機紀錄無法讀取，未顯示次數，也不會覆寫原資料。'))+'</p>';
      return;
    }
    if(view.kind==='form')return renderForm(el,o,rows);
    if(view.kind==='detail'){
      const r=rows.find(x=>x.visit_id===view.id);
      if(r)return renderDetail(el,o,r);
      view={kind:'list'};
    }
    const head=o==='guest'
      ? '<p class="lc-summary">'+esc(t('訪客草稿 {count} 筆（不計入打卡次數）',{count:rows.length}))+'</p>'
      : '<p class="lc-summary">'+esc(t('本機已保存 {count} 次 · {venues} 個場館',
          {count:rows.length,venues:new Set(rows.map(r=>r.venue_id)).size}))+'</p>';
    el.innerHTML=head+statusLine(o)
      +(notice?'<p class="lc-notice" role="status">'+esc(notice)+'</p>':'')
      +(undo&&undo.owner===o
        ? '<p class="lc-undo"><button type="button" class="btn btn-ghost" data-lc-undo>'
          +esc(t('復原'))+'</button></p>':'')
      +'<p class="lc-actions"><button type="button" class="btn btn-primary" data-lc-new>'
      +esc(t(o==='guest'?'新增訪客草稿':'＋ 記錄到訪'))+'</button>'
      +(o==='guest'?'<button type="button" class="btn btn-ghost" data-lc-login>'
        +esc(t('登入'))+'</button>':'')+'</p>'
      +(rows.length?'<div class="lc-list">'+rows.map(r=>rowHtml(r,o)).join('')+'</div>'
        :'<p class="ui-v2-muted">'+esc(t(o==='guest'?'還沒有訪客草稿':'還沒有到訪紀錄'))+'</p>');
  }
  function renderDetail(el,o,r){
    const snap=r.venue_snapshot||{};
    el.innerHTML=statusLine(o)
      +'<div class="lc-detail"><h2>'+esc(snap.name||r.venue_id)+'</h2>'
      +'<p>'+esc([snap.city,snap.country].filter(Boolean).join(' · '))+' · '+esc(t('純場館到訪'))+'</p>'
      +'<p>'+esc(t('日期'))+' '+esc(r.visited_local_date)
      +(r.visited_local_time?' '+esc(r.visited_local_time):' '+esc(t('時間未填')))
      +'（'+esc(r.iana_zone||'')+'）</p>'
      +(r.note?'<p>'+esc(t('備註'))+'：'+esc(r.note)+'</p>':'')
      +'<p class="ui-v2-muted">'+esc(o==='guest'?t('訪客草稿 · 不計數'):t('本機已保存 · 未同步雲端'))+'</p>'
      +(view.confirmRevoke
        ? '<p role="alert">'+esc(t(o==='guest'?'確定刪除這筆草稿？':'確定撤銷這筆到訪？本機紀錄會刪除，收藏不受影響。'))+'</p>'
          +'<p class="lc-actions"><button type="button" class="btn btn-primary" data-lc-revoke-yes>'
          +esc(t(o==='guest'?'確定刪除':'確定撤銷'))+'</button>'
          +'<button type="button" class="btn btn-ghost" data-lc-back>'+esc(t('取消'))+'</button></p>'
        : '<p class="lc-actions"><button type="button" class="btn btn-primary" data-lc-edit>'
          +esc(t('編輯'))+'</button>'
          +'<button type="button" class="btn btn-ghost" data-lc-revoke>'
          +esc(t(o==='guest'?'刪除草稿':'撤銷到訪'))+'</button>'
          +'<button type="button" class="btn btn-ghost" data-lc-back>'+esc(t('返回列表'))+'</button></p>')
      +'</div>';
  }
  function renderForm(el,o,rows){
    if(venuesState==='loading'||venuesState==='idle'){
      el.innerHTML=statusLine(o)+'<p class="ui-v2-muted" role="status">'
        +esc(t('正在取得已核實場館…'))+'</p>';
      loadVenues().then(()=>{if(view.kind==='form')render();})
        .catch(()=>{if(view.kind==='form')render();});
      return;
    }
    if(venuesState==='error'||!venues){
      el.innerHTML=statusLine(o)+'<p class="ui-v2-muted" role="alert">'
        +esc(t('暫無法取得已核實場館，請重試。'))+'</p>'
        +'<p class="lc-actions"><button type="button" class="btn btn-primary" data-lc-retry-venues>'
        +esc(t('重試'))+'</button>'
        +'<button type="button" class="btn btn-ghost" data-lc-back>'+esc(t('取消'))+'</button></p>';
      return;
    }
    const editing=view.id?rows.find(r=>r.visit_id===view.id):null;
    const draft=view.draft||{};
    const selId=draft.venue_id||editing?.venue_id||venues[0].id;
    const venue=venues.find(v=>v.id===selId)||venues[0];
    const zone=lcZoneOf(venue);
    const today=zone?lcTodayInZone(zone):'';
    const opts=[...venues].sort((a,b)=>(a.country+a.city+a.name).localeCompare(b.country+b.city+b.name))
      .map(v=>'<option value="'+esc(v.id)+'"'+(v.id===venue.id?' selected':'')+'>'
        +esc(v.name)+'（'+esc([v.city,v.country].filter(Boolean).join(' · '))+'）</option>').join('');
    el.innerHTML=statusLine(o)
      +'<form class="lc-form" data-lc-form novalidate>'
      +'<label>'+esc(t('選擇已核實場館'))
      +'<select name="venue" data-lc-venue>'+opts+'</select></label>'
      +'<label>'+esc(t('到訪日期（場館當地）'))
      +'<input type="date" name="date" required max="'+esc(today)+'" value="'
      +esc(draft.date||editing?.visited_local_date||today)+'"></label>'
      +'<label>'+esc(t('時間（選填）'))
      +'<input type="time" name="time" value="'
      +esc(draft.time??editing?.visited_local_time??'')+'"></label>'
      +'<p class="ui-v2-muted">'+esc(t('時區'))+'：'+esc(zone||t('無法確認場館時區，暫不能保存。'))+'</p>'
      +'<label>'+esc(t('備註（選填，僅自己）'))
      +'<textarea name="note" maxlength="200" rows="2">'
      +esc(draft.note??editing?.note??'')+'</textarea></label>'
      +'<label class="lc-attest"><input type="checkbox" name="attested"'
      +(draft.attested||editing?' checked':'')+'> '+esc(t('我確認曾實際到訪此場館'))+'</label>'
      +(view.error?'<p class="lc-error" role="alert">'+esc(view.error)+'</p>':'')
      +(view.duplicateId
        ? '<p class="lc-error" role="alert">'+esc(t('同館同日已有一筆紀錄。'))+'</p>'
          +'<p class="lc-actions"><button type="button" class="btn btn-ghost" data-lc-open="'
          +esc(view.duplicateId)+'">'+esc(t('查看已有'))+'</button>'
          +'<button type="button" class="btn btn-primary" data-lc-save-again>'
          +esc(t('另一次到訪（明確確認）'))+'</button>'
          +'<button type="button" class="btn btn-ghost" data-lc-back>'+esc(t('取消'))+'</button></p>'
        : '<p class="lc-actions"><button type="submit" class="btn btn-primary">'
          +esc(t(o==='guest'?'保存草稿':'保存到訪'))+'</button>'
          +'<button type="button" class="btn btn-ghost" data-lc-back>'+esc(t('取消'))+'</button></p>')
      +'</form>';
  }
  function readForm(el){
    const f=el.querySelector('[data-lc-form]');
    if(!f)return null;
    return {venue_id:f.venue.value,date:f.date.value,time:f.time.value,
      note:f.note.value,attested:f.attested.checked};
  }
  function save(allowDuplicate){
    const el=host(),o=owner();
    if(!el||o===null)return;
    const input=readForm(el);
    if(!input)return;
    let res;
    try{
      res=view.id?lcUpdate(localStorage,o,view.id,input,venues,{allowDuplicate})
                 :lcCreate(localStorage,o,input,venues,{allowDuplicate});
    }catch(_){
      view={...view,draft:input,error:t('本機儲存失敗，未保存、未計數。請檢查儲存空間後重試。')};
      render();return;
    }
    if(res.error==='duplicate'){
      view={...view,draft:input,duplicateId:res.existing.visit_id,error:''};
      render();return;
    }
    if(res.error){
      view={...view,draft:input,error:t(ERR[res.error]||'本機儲存失敗，未保存、未計數。請檢查儲存空間後重試。')};
      render();return;
    }
    undo=null;
    notice=t(o==='guest'?'已保存訪客草稿（不計數）。':'已保存到本機。');
    view={kind:'detail',id:res.record.visit_id};
    render();
  }
  document.addEventListener('click',e=>{
    const el=host();
    if(!el||!el.contains(e.target))return;
    const o=owner();
    const open=e.target.closest('[data-lc-open]');
    if(open){notice='';view={kind:'detail',id:open.getAttribute('data-lc-open')};render();return;}
    if(e.target.closest('[data-lc-new]')){notice='';view={kind:'form'};render();return;}
    if(e.target.closest('[data-lc-login]')){window.ChasingCloud?.openAuth?.();return;}
    if(e.target.closest('[data-lc-back]')){view={kind:'list'};render();return;}
    if(e.target.closest('[data-lc-edit]')){view={kind:'form',id:view.id};render();return;}
    if(e.target.closest('[data-lc-revoke]')){view={...view,confirmRevoke:true};render();return;}
    if(e.target.closest('[data-lc-retry-venues]')){venues=null;venuesState='idle';render();return;}
    if(e.target.closest('[data-lc-save-again]')){save(true);return;}
    if(e.target.closest('[data-lc-undo]')){
      if(undo&&undo.owner===o){
        try{lcRestore(localStorage,o,undo.record);notice=t('已保存到本機。');}
        catch(_){notice=t('本機儲存失敗，未保存、未計數。請檢查儲存空間後重試。');}
      }
      undo=null;view={kind:'list'};render();return;
    }
    if(e.target.closest('[data-lc-revoke-yes]')){
      if(o===null)return;
      try{
        const res=lcRevoke(localStorage,o,view.id);
        if(!res.error){undo={owner:o,record:res.removed};
          notice=t(o==='guest'?'已刪除草稿。':'已撤銷。打卡次數已更新。');}
      }catch(_){notice=t('本機儲存失敗，未保存、未計數。請檢查儲存空間後重試。');}
      view={kind:'list'};render();
    }
  });
  document.addEventListener('submit',e=>{
    if(e.target.matches&&e.target.matches('[data-lc-form]')){
      e.preventDefault();save(false);
    }
  });
  document.addEventListener('change',e=>{
    if(e.target.matches&&e.target.matches('[data-lc-venue]')){
      const el=host();const input=readForm(el);
      view={...view,draft:{...input,date:''},error:'',duplicateId:null};
      render(); // 換館重算場館當地今天與時區，日期回到新館今天
    }
  });
  window.addEventListener('chasing-auth-change',()=>{
    view={kind:'list'};undo=null;notice='';render();
  });
  window.addEventListener('chasing-language-change',()=>render());
  window.ChasingLocalCheckin={render,syncCount,
    _test:{lcBucketKey,lcOwnerOf,lcZoneOf,lcValidDate,lcTodayInZone,lcReadBucket,
      lcCreate,lcUpdate,lcRevoke,lcRestore,lcSort,lcSummary}};
  syncCount();
})();
