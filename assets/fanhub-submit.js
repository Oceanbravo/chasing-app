/* CHASING FanHub 發帖（2026-12-21，超話式）：郵箱登入即發，直接進 Supabase posts
   （status='published'，事後管理：自己可刪、管理員可下架）。不要審核隊列、不要十個欄位：
   選活動 → 寫一句話（必填）→ 圖／地點／時間／原帖全可選。
   SQL 未貼前 trigger 會擋 published／bucket 不存在——如實報錯，內容不丟，絕不假成功。 */
(function(){
'use strict';
// FAN-SUBMIT-LOGIC-START（純函數；測試抽出在 node 跑）
function fanPostClean(v,max){ return typeof v==='string'?v.trim().slice(0,max||300):'';}
const FAN_GROUPS={IVE:['安俞真','金秋天','直井怜','張元英','Liz','李瑞'],'i-dle':['美延','Minnie','小娟','雨琦','舒華'],KiiiKiii:['Leesol','Sui','Jiyu','Haum','Kya'],IU:[],aespa:['Karina','Giselle','Winter','Ningning'],NAYEON:[]};
function fanPostValidate(input,eventIds){
  const x=input||{};
  const v={eventId:fanPostClean(x.eventId,160),description:fanPostClean(x.description,2000),
    reportType:['seen','support','checkin','comment'].includes(x.reportType)?x.reportType:'give',dealType:x.dealType==='trade'?'trade':'free',
    supportKind:['cafe','light','screen','metro','other'].includes(x.supportKind)?x.supportKind:'other',
    artist:fanPostClean(x.artist,60),group:fanPostClean(x.group,30),member:fanPostClean(x.member,30),
    parentId:fanPostClean(x.parentId,80),parentStar:fanPostClean(x.parentStar,160),replyToId:fanPostClean(x.replyToId,80),replyToNick:fanPostClean(x.replyToNick,60),city:fanPostClean(x.city,60),
    startDate:fanPostClean(x.startDate,10),endDate:fanPostClean(x.endDate,10),
    place:fanPostClean(x.place,160),timeText:fanPostClean(x.timeText,160),
    sourceUrl:fanPostClean(x.sourceUrl,600),nickname:fanPostClean(x.nickname,60)||'粉絲',
    conditions:fanPostClean(x.conditions,500)};
  const errors=[];
  const dateOk=d=>{ if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;
    const t=new Date(d+'T00:00:00'); if(Number.isNaN(t.getTime()))return false;
    return t.getFullYear()===+d.slice(0,4)&&t.getMonth()+1===+d.slice(5,7)&&t.getDate()===+d.slice(8,10); };
  if(v.reportType==='checkin'||v.reportType==='comment'){
    if(!(/^[0-9a-f-]{36}$/i.test(v.parentId)||/^static-[\w-]+$/.test(v.parentId)))errors.push('parentId');
    v.eventId=v.parentStar||('checkin:'+v.parentId);
  }else if(v.reportType==='support'){
    if(!Object.prototype.hasOwnProperty.call(FAN_GROUPS,v.group))errors.push('group');
    else if(v.member&&!FAN_GROUPS[v.group].includes(v.member))errors.push('member');
    v.artist=v.member?v.group+' · '+v.member:v.group;
    v.eventId='support:'+v.artist;
    if(!v.city)errors.push('city');
    if(!v.place)errors.push('place');
    if(!dateOk(v.startDate))errors.push('startDate');
    if(v.endDate&&(!dateOk(v.endDate)||v.endDate<v.startDate))errors.push('endDate');
    if(!v.endDate)v.endDate=v.startDate;
  }else if(!v.eventId||(Array.isArray(eventIds)&&!eventIds.includes(v.eventId)))errors.push('eventId');
  if(!v.description&&!['checkin','comment'].includes(v.reportType))errors.push('description');
  if(v.sourceUrl){ let ok=false;
    try{ const u=new URL(v.sourceUrl); ok=u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch(_){}
    if(!ok)errors.push('sourceUrl'); }
  return {ok:!errors.length,errors,value:v};
}
function fanPostTitle(v){ return (v.description.split('\n')[0]||(v.reportType==='checkin'?'打卡':'物料帖')).slice(0,60);}
function fanPostRow(v,authorId,imageUrl,avatarUrl){
  return {author_id:authorId,kind:'free',star_id:v.eventId,title:fanPostTitle(v),
    body:JSON.stringify({v:1,eventId:v.eventId,reportType:v.reportType,description:v.description,
      supportKind:v.supportKind,artist:v.artist,group:v.group,member:v.member,parentId:v.parentId,replyToId:v.replyToId,replyToNick:v.replyToNick,city:v.city,startDate:v.startDate,endDate:v.endDate,
      conditions:v.conditions||'',sourceUrl:v.sourceUrl||null,nickname:v.nickname,
      imageUrl:imageUrl||null,avatarUrl:avatarUrl||null,seenAt:v.reportType==='seen'?(v.timeText||''):''}),
    deal_type:v.dealType,
    meet_where:v.reportType==='support'?[v.city,v.place].filter(Boolean).join(' · '):(v.place||null),
    meet_time:v.reportType==='support'?(v.startDate+(v.endDate&&v.endDate!==v.startDate?' – '+v.endDate:'')):(v.timeText||null),
    status:'published'};
}
function fanPostBlockedKind(server){
  const s=String(server||'');
  if(/必須先經過審核|只有管理員|permission denied|row-level security/i.test(s))return 'not-open';
  if(/bucket not found/i.test(s))return 'no-bucket';
  return '';
}
// FAN-SUBMIT-LOGIC-END

const esc=window.escapeHtml||(s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
const t=(k,v)=>window.ChasingLocale?.t(k,v)??(v?k.replace(/\{(\w+)\}/g,(s,n)=>Object.prototype.hasOwnProperty.call(v,n)?String(v[n]):s):k);
let rows=[], imageBlob=null, imageUrl='', reportType='give', checkinParent=null;
const field=id=>document.getElementById(id);
function close(){ if(typeof window.closeModal==='function')window.closeModal('fanhubSubmitModal');
  else field('fanhubSubmitModal')?.classList.remove('show');}
function nowText(){ const d=new Date(),z=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+' '+z(d.getHours())+':'+z(d.getMinutes());}
function build(){
  if(field('fanhubSubmitModal'))return;
  const div=document.createElement('div');
  div.className='overlay'; div.id='fanhubSubmitModal';
  div.innerHTML=`<div class="modal" role="dialog" aria-modal="true">
  <div class="modal-head"><h3 data-ui-text="發帖">發帖</h3>
  <button class="modal-close" type="button" data-fanhub-close aria-label="關閉">×</button></div>
  <div class="modal-body fan-compose" id="fanComposeBody"></div></div>`;
  document.body.appendChild(div);
  div.addEventListener('click',e=>{ if(e.target===div||e.target.closest('[data-fanhub-close]'))close();});
}
function renderBody(eventId){
  const host=field('fanComposeBody');
  const disp=v=>typeof displayText==='function'?displayText(v):v;
  let nick=window.ChasingProfileCloud?.nickname?.()||'';
  if(!nick){ try{ nick=localStorage.getItem('chasing-fanhub-nickname')||localStorage.getItem('chasing-nickname')||'';}catch(_){} }
  if(nick==='No.1')nick='';
  host.innerHTML=`
    <label class="fan-compose-event"><span data-ui-text="哪一場">哪一場</span>
      <select id="fsEvent">${rows.map(r=>`<option value="${esc(r.ev.id)}">${esc(r.dates[0]+' · '+(r.ev.star||'')+' · '+disp(r.ev.title||''))}</option>`).join('')}</select></label>
    <div class="fan-compose-types" role="group">
      <button type="button" data-fs-type="give" class="${reportType==='give'?'on':''}" data-ui-text="我派發">我派發</button>
      <button type="button" data-fs-type="seen" class="${reportType==='seen'?'on':''}" data-ui-text="我看到的">我看到的</button>
      <button type="button" data-fs-type="support" class="${reportType==='support'?'on':''}" data-ui-text="應援打卡">應援打卡</button>
    </div>
    <div id="fsSupport" ${reportType==='support'?'':'hidden'}>
      <label><span data-ui-text="應援類型">應援類型</span><select id="fsSupportKind">
        <option value="cafe" data-ui-text="生咖">生咖</option>
        <option value="light" data-ui-text="燈光秀">燈光秀</option>
        <option value="screen" data-ui-text="大屏">大屏</option>
        <option value="metro" data-ui-text="地鐵／公交應援">地鐵／公交應援</option>
        <option value="other" data-ui-text="其他應援">其他應援</option></select></label>
      <label><span data-ui-text="團體">團體</span><select id="fsGroup">
        ${Object.keys(FAN_GROUPS).map(g=>`<option value="${g}">${g}</option>`).join('')}</select></label>
      <label><span data-ui-text="成員（團應援可不選）">成員（團應援可不選）</span>
        <select id="fsMember"></select></label>
      <label><span data-ui-text="城市">城市</span>
        <input id="fsCity" maxlength="60" autocomplete="off" placeholder="廣州"></label>
      <label><span data-ui-text="開始日期">開始日期</span><input id="fsStart" type="date"></label>
      <label><span data-ui-text="結束日期（同日可留空）">結束日期（同日可留空）</span><input id="fsEnd" type="date"></label>
    </div>
    <p id="fsCheckinHint" class="fanhub-form-note" hidden></p>
    <textarea id="fsDescription" rows="5" maxlength="2000" data-ui-placeholder="說點什麼：發什麼、怎麼領、還剩多少…" placeholder="說點什麼：發什麼、怎麼領、還剩多少…"></textarea>
    <div class="fan-compose-image">
      <label class="fan-compose-addimg"><span id="fsImageLabel" data-ui-text="＋ 圖片">＋ 圖片</span>
        <input id="fsImage" type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
      <span id="fsImagePreview"></span>
    </div>
    <p id="fsSeenHint" class="fanhub-form-note" ${reportType==='seen'?'':'hidden'} data-ui-text="目擊建議寫地點和時間，大家才找得到。時間已填現在，可改。">目擊建議寫地點和時間，大家才找得到。時間已填現在，可改。</p>
    <details id="fsMore" ${reportType==='seen'||reportType==='support'?'open':''}>
      <summary data-ui-text="地點、時間、連結（可選）">地點、時間、連結（可選）</summary>
      <label><span id="fsPlaceLabel" data-ui-text="地點（公開地標，留空＝當日公布）">地點（公開地標，留空＝當日公布）</span>
        <input id="fsPlace" maxlength="160" autocomplete="off" placeholder="KSPO DOME"></label>
      <label id="fsTimeLabel"><span data-ui-text="時間">時間</span><input id="fsTime" maxlength="160" autocomplete="off"></label>
      <label id="fsDealLabel"><span data-ui-text="免費或交換">免費或交換</span><select id="fsDeal">
        <option value="free" data-ui-text="免費派發">免費派發</option>
        <option value="trade" data-ui-text="交換">交換</option></select></label>
      <label><span data-ui-text="原帖連結（可選，https）">原帖連結（可選，https）</span>
        <input id="fsSource" type="url" inputmode="url" maxlength="600" placeholder="https://…" autocomplete="off"></label>
      <label><span data-ui-text="暱稱">暱稱</span><input id="fsNickname" maxlength="60" autocomplete="off" value="${esc(nick)}"></label>
    </details>
    <p id="fsError" class="fanhub-form-error" role="alert" hidden></p>
    <button type="button" class="btn btn-primary fan-compose-publish" id="fsPublish" data-ui-text="發布">發布</button>
    <p class="fanhub-form-note" data-ui-text="發了立刻展示，自己隨時可刪。只寫公開地標，不要發私人聯絡方式或任何人的即時行蹤。">發了立刻展示，自己隨時可刪。只寫公開地標，不要發私人聯絡方式或任何人的即時行蹤。</p>`;
  if(eventId&&rows.some(r=>r.ev.id===eventId))field('fsEvent').value=eventId;
  if(reportType==='seen'&&!field('fsTime').value)field('fsTime').value=nowText();
  const applyType=()=>{
    field('fsSupport').hidden=reportType!=='support';
    host.querySelector('.fan-compose-event').hidden=reportType==='support';
    field('fsTimeLabel').hidden=reportType==='support';
    field('fsDealLabel').hidden=reportType==='support';
    field('fsPlaceLabel').textContent=reportType==='support'?t('地點（公開地標，必填）'):t('地點（公開地標，留空＝當日公布）');
    field('fsSeenHint').hidden=reportType!=='seen';
    const isCheckin=reportType==='checkin';
    host.querySelector('.fan-compose-types').hidden=isCheckin;
    field('fsMore').hidden=isCheckin;
    field('fsCheckinHint').hidden=!isCheckin;
    if(isCheckin)field('fsCheckinHint').textContent=checkinParent?.replyToNick
      ?t('回覆 @{nick}：發照片算打卡，寫字算評論。',{nick:checkinParent.replyToNick})
      :checkinParent?.isSupport?t('「{title}」：發照片算打卡計數，純寫字算評論。',{title:checkinParent?.title||''}):t('評論「{title}」',{title:checkinParent?.title||''});
    field('fsImageLabel').textContent=reportType==='support'?t('＋ 效果圖（可選）'):isCheckin?t('＋ 打卡照片'):t('＋ 圖片');
    field('fsDescription').placeholder=isCheckin?t('寫評論，或只發照片打卡'):t('說點什麼：發什麼、怎麼領、還剩多少…');
  };
  const fillMembers=()=>{ const g=field('fsGroup').value;
    field('fsMember').innerHTML=`<option value="">${esc(t('全團應援（不選成員）'))}</option>`
      +(FAN_GROUPS[g]||[]).map(m=>`<option value="${esc(m)}">${esc(m)}</option>`).join(''); };
  field('fsGroup').addEventListener('change',fillMembers); fillMembers();
  applyType();
  host.querySelectorAll('[data-fs-type]').forEach(b=>b.addEventListener('click',()=>{
    reportType=b.dataset.fsType;
    host.querySelectorAll('[data-fs-type]').forEach(x=>x.classList.toggle('on',x===b));
    applyType();
    if(reportType==='seen'){ field('fsMore').open=true; if(!field('fsTime').value)field('fsTime').value=nowText(); }
    if(reportType==='support')field('fsMore').open=true;
  }));
  field('fsImage').addEventListener('change',onImage);
  field('fsPublish').addEventListener('click',publish);
}
function showError(msg){ const e=field('fsError'); if(e){e.textContent=msg; e.hidden=!msg;} }
async function onImage(){
  const file=field('fsImage').files?.[0]; if(!file)return;
  showError('');
  try{
    const bmp=await createImageBitmap(file);
    const scale=Math.min(1,1600/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(bmp.width*scale)); c.height=Math.max(1,Math.round(bmp.height*scale));
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    let blob=null;
    for(const q of [0.85,0.7,0.55,0.4]){
      blob=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
      if(blob&&blob.size<=3*1024*1024)break;
    }
    if(!blob||blob.size>3*1024*1024){ showError(t('圖片壓縮後仍太大，請換一張小一點的。')); return; }
    imageBlob=blob;
    if(imageUrl)URL.revokeObjectURL(imageUrl);
    imageUrl=URL.createObjectURL(blob);
    field('fsImagePreview').innerHTML=`<img src="${imageUrl}" alt="">
      <button type="button" id="fsImageRemove" data-ui-text="移除圖片">移除圖片</button>`;
    field('fsImageRemove').addEventListener('click',()=>{ imageBlob=null; field('fsImage').value='';
      field('fsImagePreview').innerHTML=''; showError(''); });
  }catch(_){ showError(t('無法讀取這張圖片')); }
}
async function publish(){
  // Each render creates a new button. A late response belongs to the old form.
  const btn=field('fsPublish');
  if(!btn||btn.disabled)return;
  const current=()=>field('fsPublish')===btn;
  const cloud=window.ChasingCloud, session=cloud?.session?.();
  if(!session){ close(); const cp=checkinParent; cloud?.openAuth(()=>cp?open('',cp):open(field('fsEvent')?.value||'')); return; }
  const finalType=reportType==='checkin'?(imageBlob&&checkinParent?.isSupport?'checkin':'comment'):reportType;
  const r=fanPostValidate({eventId:field('fsEvent').value,description:field('fsDescription').value,
    reportType:finalType,dealType:field('fsDeal').value,place:field('fsPlace').value,timeText:field('fsTime').value,
    sourceUrl:field('fsSource').value,nickname:field('fsNickname').value,
    supportKind:field('fsSupportKind')?.value,group:field('fsGroup')?.value,member:field('fsMember')?.value,
    parentId:checkinParent?.id||'',parentStar:checkinParent?.star||'',replyToId:checkinParent?.replyToId||'',replyToNick:checkinParent?.replyToNick||'',city:field('fsCity')?.value,
    startDate:field('fsStart')?.value,endDate:field('fsEnd')?.value},rows.map(x=>x.ev.id));
  if(reportType==='checkin'&&!field('fsDescription').value.trim()&&!imageBlob){
    showError(t('發照片算打卡，寫一句算評論，至少一樣。')); return; }
  if(!r.ok){
    showError(r.errors.includes('description')?t('寫一句話再發。')
      :r.errors.includes('sourceUrl')?t('原帖連結要 https:// 開頭，或留空。')
      :r.errors.includes('city')?t('應援打卡要寫城市。')
      :r.errors.includes('place')?t('應援打卡要寫地點（公開地標）。')
      :r.errors.includes('startDate')?t('應援打卡要選開始日期。')
      :r.errors.includes('endDate')?t('結束日期不能早於開始日期。')
      :r.errors.includes('group')?t('請選團體。')
      :r.errors.includes('member')?t('成員與團體對不上，請重新選。'):t('請先選一場活動。'));
    if(r.errors.some(e=>['sourceUrl','place','city','startDate','endDate'].includes(e)))field('fsMore').open=true;
    return;
  }
  btn.disabled=true; btn.textContent=t('發布中…'); showError('');
  try{
    let uploaded=null;
    if(imageBlob){
      try{ uploaded=await cloud.uploadFanImage(imageBlob); }
      catch(e){
        if(!current())return;
        showError(t('圖片未能上傳（管理員可能還未開通圖片空間）。內容還在：可移除圖片先發文字，或稍後再試。')
          +(e.server?'（'+e.server+'）':'')); return;
      }
    }
    try{
      const inserted=await cloud.authed('/rest/v1/posts',{method:'POST',headers:{Prefer:'return=representation'},
        body:fanPostRow(r.value,session.user.id,uploaded,window.ChasingProfileCloud?.avatarUrl?.()||null)});
      // 不假成功：回讀不到已發布的列就不報「已發布」（曾有帖子發了卻不在接口、無從追查）。
      if(!Array.isArray(inserted)||!inserted[0]?.id||inserted[0].status!=='published')
        throw Object.assign(new Error('insert-not-visible'),{server:'insert-not-visible'});
    }catch(e){
      if(!current())return;
      if(fanPostBlockedKind(e.server)==='not-open'||e.status===401||e.status===403)
        showError(t('還未開通直接發布：管理員需先貼一段 SQL。你的內容還在，沒有假裝發出。')
          +(e.server?'（'+e.server+'）':''));
      else showError(cloud.errorText?cloud.errorText(e):t('雲端操作未完成，請稍後再試。'));
      return;
    }
    if(!current())return;
    try{ localStorage.setItem('chasing-fanhub-nickname',r.value.nickname);}catch(_){}
    imageBlob=null; close();
    window.toast?.(t('已發布。'));
    if(document.getElementById('page-fanhub')?.classList.contains('active'))await window.ChasingFanSpots?.refresh();
    else window.switchPage?.('fanhub');
  }finally{ btn.disabled=false; btn.textContent=t('發布'); }
}
function open(eventId,checkin){
  if(!window.ChasingCloud?.session?.()){ window.ChasingCloud?.openAuth(()=>open(eventId,checkin)); return; }
  build();
  rows=window.ChasingFanSpots?.futureRows?.()||[];
  imageBlob=null; checkinParent=checkin||null; reportType=checkin?'checkin':'give';
  renderBody(eventId||'');
  if(typeof window.openModal==='function')window.openModal('fanhubSubmitModal');
  else field('fanhubSubmitModal').classList.add('show');
  setTimeout(()=>field('fsDescription')?.focus({preventScroll:true}),60);
}
document.addEventListener('click',e=>{
  const rp=e.target.closest?.('[data-fan-reply]');
  if(rp){ open('',{id:rp.getAttribute('data-fan-reply'),star:rp.getAttribute('data-fan-reply-star')||'',
    title:rp.getAttribute('data-fan-reply-title')||'',isSupport:rp.getAttribute('data-fan-reply-support')==='1',
    replyToId:rp.getAttribute('data-fan-reply-to')||'',
    replyToNick:rp.getAttribute('data-fan-reply-nick')||''}); return; }
  const c=e.target.closest?.('[data-fan-checkin]');
  if(c){ open('',{id:c.getAttribute('data-fan-checkin'),star:c.getAttribute('data-fan-checkin-star')||'',
    isSupport:c.getAttribute('data-fan-checkin-support')==='1',
    title:c.getAttribute('data-fan-checkin-title')||''}); return; }
  const b=e.target.closest?.('[data-fanhub-submit]');
  if(b)open(b.getAttribute('data-fanhub-submit')||'');
});
window.ChasingFanSubmit={open};
})();
