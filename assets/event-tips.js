/* CHASING 用戶報料一期（2026-12-25）：登入提交文字＋來源連結（必填）。
   只寫 pending，絕不自動上站。SQL 未執行前雲端表不存在，本機隊列如實顯示待審，不假裝已上雲。
   通過列才公開，詳情標「由 @昵稱 提供線索」。service key 不進前端。 */
(function(){
  'use strict';
  const LOCAL_KEY = 'chasing-event-tips-queue-v1';
  const RATE_MAX = 5;
  const RATE_MS = 60 * 60 * 1000;
  const t = (k, v) => window.ChasingLocale?.t(k, v) ?? k;
  const esc = s => (window.escapeHtml ? window.escapeHtml(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

  function tipClean(v, max){ return typeof v === 'string' ? v.trim().slice(0, max || 2000) : ''; }
  function tipHttps(v){
    try{
      const u = new URL(v);
      return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password;
    }catch(_){ return false; }
  }
  function tipValidate(input){
    const body = tipClean(input && input.body, 2000);
    const sourceUrl = tipClean(input && input.sourceUrl, 600);
    const eventId = tipClean(input && input.eventId, 160);
    const errors = [];
    if(!body || !sourceUrl) errors.push('required');
    if(sourceUrl && !tipHttps(sourceUrl)) errors.push('sourceUrl');
    return { ok: !errors.length, errors, value: { body, sourceUrl, eventId } };
  }
  function tipRateOk(rows, now){
    const ts = now == null ? Date.now() : now;
    const recent = (Array.isArray(rows) ? rows : []).filter(r => {
      const at = Date.parse(r && r.createdAt || r && r.created_at || '');
      return Number.isFinite(at) && ts - at < RATE_MS;
    });
    return recent.length < RATE_MAX;
  }
  function tipCreditLine(nickname){
    const name = tipClean(nickname, 40).replace(/^@/, '') || '粉絲';
    return t('由 @{name} 提供線索', { name });
  }
  function readLocal(){
    try{
      const rows = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
      return Array.isArray(rows) ? rows : [];
    }catch(_){ return []; }
  }
  function writeLocal(rows){
    try{ localStorage.setItem(LOCAL_KEY, JSON.stringify(rows.slice(0, 50))); }catch(_){}
  }
  window.ChasingEventTipsLogic = { tipValidate, tipRateOk, tipCreditLine, tipHttps };

  if(typeof document === 'undefined') return;

  let currentEventId = '';
  const field = id => document.getElementById(id);
  function session(){ return window.ChasingCloud?.session?.() || null; }
  function nickname(){
    let nick = window.ChasingProfileCloud?.nickname?.() || '';
    if(!nick){
      try{ nick = localStorage.getItem('chasing-nickname') || ''; }catch(_){}
    }
    if(!nick || nick === 'No.1') nick = '粉絲';
    return nick.replace(/^@/, '').slice(0, 40);
  }
  function closeTip(){
    if(typeof window.closeModal === 'function') window.closeModal('tipModal');
    else field('tipModal')?.classList.remove('show');
  }
  function openTip(eventId){
    currentEventId = eventId || '';
    const err = field('tipFormError');
    if(err){ err.hidden = true; err.textContent = ''; }
    if(field('tipBody')) field('tipBody').value = '';
    if(field('tipSource')) field('tipSource').value = '';
    if(!session()){
      window.toast?.(t('請先登入再提交線索。'));
      window.ChasingCloud?.openAuth?.();
      return;
    }
    if(typeof window.openModal === 'function') window.openModal('tipModal');
    else field('tipModal')?.classList.add('show');
  }
  function statusLabel(status){
    if(status === 'approved') return t('已通過');
    if(status === 'rejected') return t('未通過');
    return t('待審');
  }
  function renderQueue(rows){
    const host = field('tipQueueList');
    if(!host) return;
    const list = Array.isArray(rows) ? rows : [];
    if(!session()){
      host.innerHTML = '<p class="ui-v2-muted">'+esc(t('請先登入再提交線索。'))+'</p>';
      return;
    }
    if(!list.length){
      host.innerHTML = '<p class="ui-v2-muted">'+esc(t('待審'))+' 0</p>';
      return;
    }
    host.innerHTML = list.map(r => {
      const st = r.status || 'pending';
      return '<article class="tip-queue-row" data-tip-status="'+esc(st)+'">'
        + '<b>'+esc(statusLabel(st))+'</b>'
        + '<p>'+esc(r.body || '')+'</p>'
        + '<small>'+esc(r.source_url || r.sourceUrl || '')+'</small>'
        + '</article>';
    }).join('');
  }
  async function loadOwnQueue(){
    const local = readLocal();
    const cloud = window.ChasingCloud;
    const sess = session();
    if(!sess || !cloud?.authed){ renderQueue(local); return local; }
    try{
      const rows = await cloud.authed('/rest/v1/event_tips?select=id,body,source_url,event_id,status,created_at,nickname&author_id=eq.'+encodeURIComponent(sess.user.id)+'&order=created_at.desc&limit=50');
      const merged = [...(Array.isArray(rows) ? rows : []), ...local.filter(x => x.localOnly)];
      renderQueue(merged);
      return merged;
    }catch(_){
      renderQueue(local);
      return local;
    }
  }
  async function loadApprovedCredits(eventId){
    const host = document.querySelector('[data-event-tips-credit="'+eventId+'"]');
    if(!host || !eventId) return;
    const cloud = window.ChasingCloud;
    if(!cloud?.request){ host.innerHTML = ''; return; }
    try{
      const rows = await cloud.request('/rest/v1/event_tips?select=nickname,status,event_id&event_id=eq.'+encodeURIComponent(eventId)+'&status=eq.approved&order=created_at.desc&limit=20');
      const list = Array.isArray(rows) ? rows.filter(r => r && r.status === 'approved') : [];
      host.innerHTML = list.map(r => '<p class="tip-credit">'+esc(tipCreditLine(r.nickname))+'</p>').join('');
    }catch(_){ host.innerHTML = ''; }
  }
  let tipSubmitting = false;
  async function submitTip(){
    if(tipSubmitting) return;
    tipSubmitting = true;
    const submitBtn = field('tipSubmitBtn');
    if(submitBtn){ submitBtn.disabled = true; submitBtn.setAttribute('aria-disabled', 'true'); }
    try{ await submitTipOnce(); }
    finally{
      tipSubmitting = false;
      if(submitBtn){ submitBtn.disabled = false; submitBtn.removeAttribute('aria-disabled'); }
    }
  }
  async function submitTipOnce(){
    const errEl = field('tipFormError');
    const showErr = msg => { if(errEl){ errEl.hidden = false; errEl.textContent = msg; } };
    if(!session()){ showErr(t('請先登入再提交線索。')); window.ChasingCloud?.openAuth?.(); return; }
    const checked = tipValidate({ body: field('tipBody')?.value, sourceUrl: field('tipSource')?.value, eventId: currentEventId });
    if(!checked.ok){
      showErr(checked.errors.includes('sourceUrl') ? t('來源連結須為 https。') : t('線索與來源連結都必填。'));
      return;
    }
    const own = await loadOwnQueue();
    if(!tipRateOk(own)){ showErr(t('報料過於頻繁，請稍後再試。')); return; }
    const sess = session();
    const row = {
      author_id: sess.user.id,
      nickname: nickname(),
      body: checked.value.body,
      source_url: checked.value.sourceUrl,
      event_id: checked.value.eventId || null,
      status: 'pending'
    };
    const localRow = {
      id: 'local-' + Date.now(),
      body: row.body,
      sourceUrl: row.source_url,
      source_url: row.source_url,
      eventId: row.event_id,
      status: 'pending',
      nickname: row.nickname,
      createdAt: new Date().toISOString(),
      localOnly: true
    };
    const cloud = window.ChasingCloud;
    let storedCloud = false;
    if(cloud?.authed){
      try{
        await cloud.authed('/rest/v1/event_tips', { method:'POST', headers:{ Prefer:'return=minimal' }, body: row });
        storedCloud = true;
      }catch(e){
        const msg = String(e && (e.server || e.message) || '');
        if(/過於頻繁|too many|rate/i.test(msg)){ showErr(t('報料過於頻繁，請稍後再試。')); return; }
        storedCloud = false;
      }
    }
    if(!storedCloud){
      const next = [localRow, ...readLocal()];
      writeLocal(next);
    }
    closeTip();
    window.toast?.(t('已進入審核隊列，不會自動上站。'));
    loadOwnQueue();
  }

  document.addEventListener('click', e => {
    const open = e.target && e.target.closest ? e.target.closest('[data-tip-event]') : null;
    if(open){ openTip(open.getAttribute('data-tip-event') || ''); return; }
    if(e.target && e.target.closest && e.target.closest('[data-tip-close]')){ closeTip(); return; }
    if(e.target && e.target.id === 'tipSubmitBtn'){ submitTip(); }
    if(e.target && e.target.id === 'tipModal') closeTip();
  });
  window.addEventListener('chasing-auth-change', () => { loadOwnQueue(); });
  if(typeof window.switchPage === 'function'){
    const orig = window.switchPage;
    window.switchPage = function(page){
      const out = orig.apply(this, arguments);
      if(page === 'profile') loadOwnQueue();
      return out;
    };
  }
  const origOpen = window.openDetail;
  if(typeof origOpen === 'function'){
    window.openDetail = function(id, preferSnapshot){
      const out = origOpen.apply(this, arguments);
      loadApprovedCredits(id);
      return out;
    };
  }
  window.ChasingEventTips = { loadOwnQueue };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadOwnQueue);
  else loadOwnQueue();
})();
