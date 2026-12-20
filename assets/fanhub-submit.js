/* CHASING FanHub 發帖（2026-12-21，超話式）：郵箱登入即發，直接進 Supabase posts
   （status='published'，事後管理：自己可刪、管理員可下架）。不要審核隊列、不要十個欄位：
   選活動 → 寫一句話（必填）→ 圖／地點／時間／原帖全可選。
   SQL 未貼前 trigger 會擋 published／bucket 不存在——如實報錯，內容不丟，絕不假成功。 */
(function(){
'use strict';
// FAN-SUBMIT-LOGIC-START（純函數；測試抽出在 node 跑）
function fanPostClean(v,max){ return typeof v==='string'?v.trim().slice(0,max||300):'';}
function fanPostValidate(input,eventIds){
  const x=input||{};
  const v={eventId:fanPostClean(x.eventId,160),description:fanPostClean(x.description,2000),
    reportType:x.reportType==='seen'?'seen':'give',dealType:x.dealType==='trade'?'trade':'free',
    place:fanPostClean(x.place,160),timeText:fanPostClean(x.timeText,160),
    sourceUrl:fanPostClean(x.sourceUrl,600),nickname:fanPostClean(x.nickname,60)||'粉絲',
    conditions:fanPostClean(x.conditions,500)};
  const errors=[];
  if(!v.eventId||(Array.isArray(eventIds)&&!eventIds.includes(v.eventId)))errors.push('eventId');
  if(!v.description)errors.push('description');
  if(v.sourceUrl){ let ok=false;
    try{ const u=new URL(v.sourceUrl); ok=u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch(_){}
    if(!ok)errors.push('sourceUrl'); }
  return {ok:!errors.length,errors,value:v};
}
function fanPostTitle(v){ return (v.description.split('\n')[0]||'物料帖').slice(0,60);}
function fanPostRow(v,authorId,imageUrl,avatarUrl){
  return {author_id:authorId,kind:'free',star_id:v.eventId,title:fanPostTitle(v),
    body:JSON.stringify({v:1,eventId:v.eventId,reportType:v.reportType,description:v.description,
      conditions:v.conditions||'',sourceUrl:v.sourceUrl||null,nickname:v.nickname,
      imageUrl:imageUrl||null,avatarUrl:avatarUrl||null,seenAt:v.reportType==='seen'?(v.timeText||''):''}),
    deal_type:v.dealType,meet_where:v.place||null,meet_time:v.timeText||null,status:'published'};
}
function fanPostBlockedKind(server){
  const s=String(server||'');
  if(/必須先經過審核|只有管理員|permission denied|row-level security/i.test(s))return 'not-open';
  if(/bucket not found/i.test(s))return 'no-bucket';
  return '';
}
// FAN-SUBMIT-LOGIC-END

const esc=window.escapeHtml||(s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
const t=k=>window.ChasingLocale?.t(k)??k;
let rows=[], imageBlob=null, imageUrl='', busy=false, reportType='give';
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
    </div>
    <textarea id="fsDescription" rows="5" maxlength="2000" data-ui-placeholder="說點什麼：發什麼、怎麼領、還剩多少…" placeholder="說點什麼：發什麼、怎麼領、還剩多少…"></textarea>
    <div class="fan-compose-image">
      <label class="fan-compose-addimg"><span data-ui-text="＋ 圖片">＋ 圖片</span>
        <input id="fsImage" type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
      <span id="fsImagePreview"></span>
    </div>
    <p id="fsSeenHint" class="fanhub-form-note" ${reportType==='seen'?'':'hidden'} data-ui-text="目擊建議寫地點和時間，大家才找得到。時間已填現在，可改。">目擊建議寫地點和時間，大家才找得到。時間已填現在，可改。</p>
    <details id="fsMore" ${reportType==='seen'?'open':''}>
      <summary data-ui-text="地點、時間、連結（可選）">地點、時間、連結（可選）</summary>
      <label><span data-ui-text="地點（公開地標，留空＝當日公布）">地點（公開地標，留空＝當日公布）</span>
        <input id="fsPlace" maxlength="160" autocomplete="off" placeholder="KSPO DOME"></label>
      <label><span data-ui-text="時間">時間</span><input id="fsTime" maxlength="160" autocomplete="off"></label>
      <label><span data-ui-text="免費或交換">免費或交換</span><select id="fsDeal">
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
  host.querySelectorAll('[data-fs-type]').forEach(b=>b.addEventListener('click',()=>{
    reportType=b.dataset.fsType;
    host.querySelectorAll('[data-fs-type]').forEach(x=>x.classList.toggle('on',x===b));
    field('fsSeenHint').hidden=reportType!=='seen';
    if(reportType==='seen'){ field('fsMore').open=true; if(!field('fsTime').value)field('fsTime').value=nowText(); }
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
  if(busy)return;
  const cloud=window.ChasingCloud, session=cloud?.session?.();
  if(!session){ close(); cloud?.openAuth(()=>open(field('fsEvent')?.value||'')); return; }
  const r=fanPostValidate({eventId:field('fsEvent').value,description:field('fsDescription').value,
    reportType,dealType:field('fsDeal').value,place:field('fsPlace').value,timeText:field('fsTime').value,
    sourceUrl:field('fsSource').value,nickname:field('fsNickname').value},rows.map(x=>x.ev.id));
  if(!r.ok){
    showError(r.errors.includes('description')?t('寫一句話再發。')
      :r.errors.includes('sourceUrl')?t('原帖連結要 https:// 開頭，或留空。'):t('請先選一場活動。'));
    if(r.errors.includes('sourceUrl'))field('fsMore').open=true;
    return;
  }
  busy=true; const btn=field('fsPublish'); btn.disabled=true; btn.textContent=t('發布中…'); showError('');
  try{
    let uploaded=null;
    if(imageBlob){
      try{ uploaded=await cloud.uploadFanImage(imageBlob); }
      catch(e){
        showError(t('圖片未能上傳（管理員可能還未開通圖片空間）。內容還在：可移除圖片先發文字，或稍後再試。')
          +(e.server?'（'+e.server+'）':'')); return;
      }
    }
    try{
      await cloud.authed('/rest/v1/posts',{method:'POST',headers:{Prefer:'return=minimal'},
        body:fanPostRow(r.value,session.user.id,uploaded,window.ChasingProfileCloud?.avatarUrl?.()||null)});
    }catch(e){
      if(fanPostBlockedKind(e.server)==='not-open'||e.status===401||e.status===403)
        showError(t('還未開通直接發布：管理員需先貼一段 SQL。你的內容還在，沒有假裝發出。')
          +(e.server?'（'+e.server+'）':''));
      else showError(cloud.errorText?cloud.errorText(e):t('雲端操作未完成，請稍後再試。'));
      return;
    }
    try{ localStorage.setItem('chasing-fanhub-nickname',r.value.nickname);}catch(_){}
    imageBlob=null; close();
    window.toast?.(t('已發布。'));
    if(document.getElementById('page-fanhub')?.classList.contains('active'))await window.ChasingFanSpots?.refresh();
    else window.switchPage?.('fanhub');
  }finally{ busy=false; const b=field('fsPublish'); if(b){b.disabled=false; b.textContent=t('發布');} }
}
function open(eventId){
  if(!window.ChasingCloud?.session?.()){ window.ChasingCloud?.openAuth(()=>open(eventId)); return; }
  build();
  rows=window.ChasingFanSpots?.futureRows?.()||[];
  imageBlob=null; reportType='give';
  renderBody(eventId||'');
  if(typeof window.openModal==='function')window.openModal('fanhubSubmitModal');
  else field('fanhubSubmitModal').classList.add('show');
  setTimeout(()=>field('fsDescription')?.focus({preventScroll:true}),60);
}
document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-fanhub-submit]');
  if(b)open(b.getAttribute('data-fanhub-submit')||'');
});
window.ChasingFanSubmit={open};
})();
