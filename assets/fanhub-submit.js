/* CHASING FanHub 投稿（2026-12-21）：靜態站的真渠道，不假裝有後端。
表單填好後二選一：(1) 開 GitHub Issue 預填頁（需 GitHub 帳號，在那邊按送出才算投稿）；
(2) 複製投稿文字，自己貼給編輯。審核（核對原帖）後才進 data/fan-spots.json 展示。
本站不收集、不上傳任何欄位；欄位只在本機組成連結／文字。 */
(function(){
'use strict';
// FAN-SUBMIT-LOGIC-START（純函數；測試抽出在 node 跑）
const FAN_SUBMIT_REPO='https://github.com/laicheukwan/chasing-app';
function fanSubmitClean(v,max){ return typeof v==='string'?v.trim().slice(0,max||300):'';}
function fanSubmitValidate(input,eventIds){
const x=input||{};
const v={eventId:fanSubmitClean(x.eventId,160),title:fanSubmitClean(x.title,120),
kind:x.kind==='trade'?'trade':'free',conditions:fanSubmitClean(x.conditions,500),
sourceUrl:fanSubmitClean(x.sourceUrl,600),nickname:fanSubmitClean(x.nickname,60),
placeText:fanSubmitClean(x.placeText,160),timeText:fanSubmitClean(x.timeText,160)};
const errors=[];
if(!v.eventId||(Array.isArray(eventIds)&&!eventIds.includes(v.eventId)))errors.push('eventId');
if(!v.title)errors.push('title');
if(!v.nickname)errors.push('nickname');
let urlOk=false;
try{ const u=new URL(v.sourceUrl); urlOk=u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch(_){}
if(!urlOk)errors.push('sourceUrl');
return {ok:!errors.length,errors,value:v};
}
function fanSubmitSpot(v,eventLabel,today){
// 審核者可直接取用的候選 JSON：verified 恆 false、時刻不猜（timeText 進 note 待人工換算）
const slug=v.nickname.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,24)||'fan';
return {id:v.eventId+'-'+slug+'-1',eventId:v.eventId,sessionId:null,date:null,
publisher:v.nickname,sourceUrl:v.sourceUrl,title:v.title,member:null,quantity:null,
kind:v.kind,note:v.timeText?('投稿者填的時段：'+v.timeText+'（審核時核對原帖再填 startsAt/endsAt）'):null,
conditions:v.conditions||null,status:v.placeText?'located':'announced',
placeText:v.placeText||null,startsAt:null,endsAt:null,timezone:null,
verified:false,updatedAt:today,lat:null,lng:null};
}
function fanSubmitText(v,eventLabel,today){
const lines=['[FanHub 物料投稿] '+v.title,
'活動：'+(eventLabel||v.eventId)+'（'+v.eventId+'）',
'類型：'+(v.kind==='free'?'免費派發':'交換'),
'發布者暱稱：'+v.nickname,
'原帖連結：'+v.sourceUrl,
'領取條件：'+(v.conditions||'（未填，以原帖為準）'),
'地點：'+(v.placeText||'當日公布'),
'時段：'+(v.timeText||'（未填／未公布）'),
'',
'審核提醒：請先核對原帖再上站；只收公開預告帖，地點只寫公開地標。',
'候選 JSON（verified 預設 false，核對後再改）：',
'```json',JSON.stringify(fanSubmitSpot(v,eventLabel,today),null,2),'```'];
return lines.join('\n');
}
function fanSubmitIssueUrl(v,eventLabel,today){
return FAN_SUBMIT_REPO+'/issues/new?title='+encodeURIComponent('[FanHub 投稿] '+v.title)+
'&body='+encodeURIComponent(fanSubmitText(v,eventLabel,today));
}
// FAN-SUBMIT-LOGIC-END

const esc=window.escapeHtml||(s=>String(s??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
const t=k=>window.ChasingLocale?.t(k)??k;
let rows=[];
function field(id){ return document.getElementById(id);}
function build(){
if(field('fanhubSubmitModal'))return;
const div=document.createElement('div');
div.className='overlay'; div.id='fanhubSubmitModal';
div.innerHTML=`<div class="modal" role="dialog" aria-modal="true">
<div class="modal-head"><h3 data-ui-text="投稿場外物料">投稿場外物料</h3>
<button class="modal-close" type="button" data-fanhub-close aria-label="關閉">×</button></div>
<div class="modal-body fanhub-form">
<p class="fanhub-form-note" data-ui-text="只收有公開預告帖的物料。填好後開 GitHub 投稿頁送出（需 GitHub 帳號），或複製文字貼給編輯；審核核對原帖後才會展示。本站不會上傳你填的內容。">只收有公開預告帖的物料。填好後開 GitHub 投稿頁送出（需 GitHub 帳號），或複製文字貼給編輯；審核核對原帖後才會展示。本站不會上傳你填的內容。</p>
<label><span data-ui-text="活動">活動</span> *<select id="fsEvent"></select></label>
<label><span data-ui-text="物料（發什麼）">物料（發什麼）</span> *<input id="fsTitle" maxlength="120" autocomplete="off"></label>
<label><span data-ui-text="免費或交換">免費或交換</span><select id="fsKind">
<option value="free" data-ui-text="免費派發">免費派發</option>
<option value="trade" data-ui-text="交換">交換</option></select></label>
<label><span data-ui-text="領取條件（照原帖）">領取條件（照原帖）</span><textarea id="fsConditions" rows="2" maxlength="500"></textarea></label>
<label><span data-ui-text="原帖連結（https）">原帖連結（https）</span> *<input id="fsSource" type="url" inputmode="url" maxlength="600" placeholder="https://…" autocomplete="off"></label>
<label><span data-ui-text="發布者暱稱">發布者暱稱</span> *<input id="fsNickname" maxlength="60" autocomplete="off"></label>
<label><span data-ui-text="地點（留空＝當日公布，只寫公開地標）">地點（留空＝當日公布，只寫公開地標）</span><input id="fsPlace" maxlength="160" autocomplete="off"></label>
<label><span data-ui-text="時段（可選，照原帖寫）">時段（可選，照原帖寫）</span><input id="fsTime" maxlength="160" autocomplete="off"></label>
<p id="fsError" class="fanhub-form-error" role="alert" hidden></p>
<textarea id="fsCopyFallback" rows="6" readonly hidden></textarea>
<div class="fanhub-form-actions">
<button type="button" class="btn btn-primary" id="fsGithub" data-ui-text="去 GitHub 送出投稿 ↗">去 GitHub 送出投稿 ↗</button>
<button type="button" class="btn btn-ghost" id="fsCopy" data-ui-text="複製投稿文字">複製投稿文字</button>
</div>
<p id="fsStatus" class="fanhub-form-note" role="status" aria-live="polite"></p>
</div></div>`;
document.body.appendChild(div);
div.addEventListener('click',e=>{ if(e.target===div||e.target.closest('[data-fanhub-close]'))close();});
field('fsGithub').addEventListener('click',()=>{
const r=read(); if(!r)return;
window.open(fanSubmitIssueUrl(r.value,r.label,r.today),'_blank','noopener');
field('fsStatus').textContent=t('已開 GitHub 投稿頁：在那邊登入並按送出，才算投稿完成。');
});
field('fsCopy').addEventListener('click',async()=>{
const r=read(); if(!r)return;
const text=fanSubmitText(r.value,r.label,r.today);
const fb=field('fsCopyFallback');
try{ await navigator.clipboard.writeText(text); fb.hidden=true;
field('fsStatus').textContent=t('投稿文字已複製，貼給編輯即可。'); return;}catch(_){}
fb.value=text; fb.hidden=false; fb.focus(); fb.select();
let ok=false; try{ ok=document.execCommand('copy');}catch(_){}
field('fsStatus').textContent=ok?t('投稿文字已複製，貼給編輯即可。'):t('複製失敗：請長按上方文字框全選複製。');
});
}
function read(){
const ids=rows.map(r=>r.ev.id);
const r=fanSubmitValidate({eventId:field('fsEvent').value,title:field('fsTitle').value,
kind:field('fsKind').value,conditions:field('fsConditions').value,sourceUrl:field('fsSource').value,
nickname:field('fsNickname').value,placeText:field('fsPlace').value,timeText:field('fsTime').value},ids);
const err=field('fsError');
if(!r.ok){
const names={eventId:t('活動'),title:t('物料（發什麼）'),nickname:t('發布者暱稱'),
sourceUrl:t('原帖連結（需 https:// 開頭的公開帖文）')};
err.textContent=t('還不能投稿，請補：')+r.errors.map(e=>names[e]).join('、');
err.hidden=false; return null;
}
err.hidden=true;
const row=rows.find(x=>x.ev.id===r.value.eventId);
const d=new Date();
const today=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
return {value:r.value,label:row?(row.dates[0]+' '+(row.ev.star||'')+' '+(row.ev.title||'')):'',today};
}
function close(){ if(typeof window.closeModal==='function')window.closeModal('fanhubSubmitModal');
else field('fanhubSubmitModal')?.classList.remove('show');}
function open(eventId){
build();
rows=window.ChasingFanSpots?.futureRows?.()||[];
const sel=field('fsEvent');
const disp=v=>typeof displayText==='function'?displayText(v):v;
sel.innerHTML=rows.map(r=>`<option value="${esc(r.ev.id)}">${esc(r.dates[0]+' · '+(r.ev.star||'')+' · '+disp(r.ev.title||''))}</option>`).join('');
if(eventId&&rows.some(r=>r.ev.id===eventId))sel.value=eventId;
field('fsError').hidden=true; field('fsStatus').textContent=''; field('fsCopyFallback').hidden=true;
if(typeof window.openModal==='function')window.openModal('fanhubSubmitModal');
else field('fanhubSubmitModal').classList.add('show');
}
document.addEventListener('click',e=>{
const b=e.target.closest?.('[data-fanhub-submit]');
if(b)open(b.getAttribute('data-fanhub-submit')||'');
});
window.ChasingFanSubmit={open};
})();
