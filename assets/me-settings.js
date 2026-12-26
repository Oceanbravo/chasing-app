/* CHASING 我的 / 設定 / 消息中心 / 邊緣右滑返回 / 註銷帳號（2026-12-26）
   設計基準：紙色 #F4F1EA、墨黑 #16130E、藍 #567ACE、灰階；直角無圓角卡片/膠囊/陰影/漸變
   （頭像圓形、消息紅點除外）；整頁極少線條，分組靠留白與字重。
   說明：
   - 消息中心讀取 public.notifications 表；若表尚未執行 SQL，靜默降級為空態，不報錯、不偽造數據。
   - 註銷帳號前端二次確認後呼叫 Edge Function /functions/v1/delete-account；service role 只在服務端。 */
(function(){
  'use strict';

  const t = (k, v) => window.ChasingLocale?.t?.(k, v) ?? k;
  const esc = s => (window.escapeHtml ? window.escapeHtml(String(s ?? ''))
    : String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

  const LANG_NAMES = {
    'zh-Hant': '繁體中文',
    'zh-Hans': '简体中文',
    'en': 'English',
    'ko': '한국어'
  };
  const THEME_LABELS = {
    auto: '跟隨系統',
    light: '淺色',
    dark: '深色'
  };

  let notifications = [];
  let notificationsAvailable = true;
  let seenNotifIds = new Set();
  let hasLoadedNotifsOnce = false;
  let bannerTimer = null;
  let notifOwner = null, notifRequest = 0;
  let notifPollTimer = null;
  let lastPageBeforeSettings = 'profile';
  let deleteStep = 1;
  let deleteBusy = false;

  const session = () => window.ChasingCloud?.session?.() || null;

  function currentLangLabel(){
    const code = window.ChasingLocale?.language || document.documentElement.lang || 'zh-Hant';
    return LANG_NAMES[code] || '简体中文';
  }
  function currentThemeMode(){
    try{
      const saved = localStorage.getItem('chasing-theme');
      if(saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    }catch(_){}
    return 'auto';
  }
  function unreadCount(){
    if(!session()) return 0;
    return notifications.filter(n => n && !n.read_at).length;
  }

  function notifTypeText(type){
    if(type === 'reply') return t('回覆了你的帖子');
    if(type === 'checkin') return t('打卡了你的帖子');
    return t('評論了你的帖子');
  }

  function syncLabels(){
    const langText = currentLangLabel();
    const meLang = document.getElementById('meLangLabel');
    if(meLang) meLang.textContent = langText;
    const setLang = document.getElementById('settingsLangValue');
    if(setLang) setLang.textContent = langText;

    const themeMode = currentThemeMode();
    const setTheme = document.getElementById('settingsThemeValue');
    if(setTheme) setTheme.textContent = t(THEME_LABELS[themeMode] || '跟隨系統');

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const meSwitch = document.getElementById('meThemeSwitch');
    if(meSwitch){
      meSwitch.classList.toggle('on', isDark);
      meSwitch.setAttribute('aria-checked', String(isDark));
    }

    const emailEl = document.getElementById('settingsAccountEmail');
    const sess = session();
    if(emailEl) emailEl.textContent = sess ? (sess.user?.email || t('郵箱')) : t('未登入');

    const delBtn = document.getElementById('settingsDeleteAccount');
    if(delBtn) delBtn.hidden = !sess;
  }

  function syncUnreadBadge(){
    const count = unreadCount();
    const badge = document.getElementById('meMsgBadge');
    if(badge){
      if(count > 0){
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.hidden = false;
      }else{
        badge.textContent = '';
        badge.hidden = true;
      }
    }
    const tabDot = document.getElementById('tabbarProfileDot');
    if(tabDot){
      tabDot.hidden = !(count > 0);
    }
  }

  function dismissInAppBanner(){
    if(bannerTimer){ clearTimeout(bannerTimer); bannerTimer = null; }
    const banner = document.getElementById('inAppNotifBanner');
    if(banner) banner.hidden = true;
  }

  function showInAppBanner(item){
    if(!item || !session()) return;
    const banner = document.getElementById('inAppNotifBanner');
    const titleEl = document.getElementById('inAppNotifTitle');
    const textEl = document.getElementById('inAppNotifText');
    if(!banner || !titleEl || !textEl) return;
    const actor = item.actor_name || t('用戶');
    titleEl.textContent = actor + ' ' + notifTypeText(item.type);
    textEl.textContent = item.body || item.post_title || t('點擊查看消息');
    banner.hidden = false;
    if(bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(dismissInAppBanner, 7000);
  }

  function ensureNotifPolling(){
    if(notifPollTimer){ clearInterval(notifPollTimer); notifPollTimer = null; }
    if(!session()) return;
    notifPollTimer = setInterval(() => {
      if(document.visibilityState === 'visible' && session()){
        loadNotifications();
      }
    }, 60000);
  }

  function syncCounts(){
    const tipsEl = document.getElementById('meTipsCount');
    const checkinsEl = document.getElementById('meCheckinsCount');
    const sess = session();
    if(!sess){
      if(tipsEl) tipsEl.textContent = '';
      if(checkinsEl) checkinsEl.textContent = '';
      return;
    }
    try{
      const localTips = JSON.parse(localStorage.getItem('chasing-event-tips-queue-v1') || '[]');
      const count = Array.isArray(localTips) ? localTips.length : 0;
      if(tipsEl) tipsEl.textContent = t('{count}條', { count });
    }catch(_){
      if(tipsEl) tipsEl.textContent = t('{count}條', { count: 0 });
    }
    if(checkinsEl) checkinsEl.textContent = t('{count}次', { count: 0 });
  }

  async function refreshTipCountCloud(){
    const sess = session();
    const tipsEl = document.getElementById('meTipsCount');
    if(!sess || !tipsEl || !window.ChasingCloud?.authed) return;
    try{
      const rows = await window.ChasingCloud.authed(
        '/rest/v1/event_tips?select=id&author_id=eq.' + encodeURIComponent(sess.user.id)
      );
      if(Array.isArray(rows)){
        let localOnly = 0;
        try{
          const local = JSON.parse(localStorage.getItem('chasing-event-tips-queue-v1') || '[]');
          if(Array.isArray(local)) localOnly = local.filter(x => x && x.localOnly).length;
        }catch(_){}
        tipsEl.textContent = t('{count}條', { count: rows.length + localOnly });
      }
    }catch(_){
      // 表未建或網路異常：保留本機計數，不報錯
    }
  }

  async function loadNotifications(){
    const sess = session();
    const owner = sess?.user?.id;
    const request = ++notifRequest;
    if(!owner || owner !== notifOwner || !window.ChasingCloud?.authed){
      notifOwner = owner;
      notifications = [];
      seenNotifIds = new Set();
      hasLoadedNotifsOnce = false;
      dismissInAppBanner();
      if(notifPollTimer){ clearInterval(notifPollTimer); notifPollTimer = null; }
      syncUnreadBadge();
      renderMessages();
      if(!owner || !window.ChasingCloud?.authed) return [];
    }
    try{
      const rows = await window.ChasingCloud.authed(
        '/rest/v1/notifications?select=id,actor_name,type,post_id,post_title,body,read_at,created_at'
        + '&user_id=eq.' + encodeURIComponent(sess.user.id)
        + '&order=created_at.desc&limit=50'
      );
      if(request !== notifRequest || session()?.user?.id !== owner) return [];
      const list = Array.isArray(rows) ? rows : [];
      if(hasLoadedNotifsOnce){
        const incoming = list.filter(n => n && !n.read_at && !seenNotifIds.has(String(n.id)));
        if(incoming.length) showInAppBanner(incoming[0]);
      }
      for(const n of list){
        if(n && n.id != null) seenNotifIds.add(String(n.id));
      }
      hasLoadedNotifsOnce = true;
      notifications = list;
      notificationsAvailable = true;
    }catch(_){
      if(request !== notifRequest || session()?.user?.id !== owner) return [];
      if(hasLoadedNotifsOnce){ ensureNotifPolling(); return notifications; }
      // notifications 表尚未建立（待創始人批准執行 SQL）→ 靜默降級為空態
      notifications = [];
      notificationsAvailable = false;
    }
    ensureNotifPolling();
    syncUnreadBadge();
    renderMessages();
    return notifications;
  }

  function formatNotifTime(iso){
    if(!iso) return '';
    const ts = Date.parse(iso);
    if(!Number.isFinite(ts)) return '';
    const diffMin = Math.floor((Date.now() - ts) / 60000);
    if(diffMin < 1) return t('剛剛');
    if(diffMin < 60) return diffMin + 'm';
    const diffHr = Math.floor(diffMin / 60);
    if(diffHr < 24) return diffHr + 'h';
    const d = new Date(ts);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function renderMessages(){
    const host = document.getElementById('meMessagesList');
    if(!host) return;
    if(!session()){
      host.innerHTML = `<div class="me-empty-state">
        <p>${esc(t('請先登入再查看消息。'))}</p>
        <button type="button" class="me-empty-action" data-me-open>${esc(t('登入 / 註冊'))}</button>
      </div>`;
      return;
    }
    if(!notifications.length){
      host.innerHTML = `<div class="me-empty-state">
        <p>${esc(t('暫無消息'))}</p>
        <small>${esc(t('評論、回覆與打卡通知會顯示在這裡。'))}</small>
      </div>`;
      return;
    }
    host.innerHTML = notifications.map(n => {
      const unread = !n.read_at;
      const actor = n.actor_name || t('用戶');
      return `<button type="button" class="me-msg-row${unread ? ' is-unread' : ''}" data-notif-id="${esc(n.id)}" data-notif-post="${esc(n.post_id || '')}">
        <span class="me-msg-dot" aria-hidden="true">${unread ? '' : ''}</span>
        <span class="me-msg-content">
          <span class="me-msg-head"><b>${esc(actor)}</b> <span>${esc(notifTypeText(n.type))}</span><time>${esc(formatNotifTime(n.created_at))}</time></span>
          ${n.body ? `<p>${esc(n.body)}</p>` : ''}
          ${n.post_title ? `<small>${esc(n.post_title)}</small>` : ''}
        </span>
      </button>`;
    }).join('');
  }

  async function openNotification(notifId, postId){
    const item = notifications.find(n => String(n.id) === String(notifId));
    if(item && !item.read_at && window.ChasingCloud?.authed){
      item.read_at = new Date().toISOString();
      syncUnreadBadge();
      renderMessages();
      try{
        await window.ChasingCloud.authed(
          '/rest/v1/notifications?id=eq.' + encodeURIComponent(notifId),
          { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { read_at: item.read_at } }
        );
      }catch(_){ /* 靜默失敗 */ }
    }
    if(typeof window.switchPage === 'function'){
      window.switchPage('fanhub');
      if(postId){
        setTimeout(() => {
          const el = document.querySelector('[data-post-id="' + postId.replace(/"/g, '') + '"]');
          if(el){
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const btn = el.querySelector('button');
            if(btn) btn.click();
          }
        }, 220);
      }
    }
  }

  /* ---------- 語言與外觀彈窗 ---------- */
  function openLanguagePicker(){
    const modal = document.getElementById('meLanguageModal');
    if(!modal) return;
    const current = window.ChasingLocale?.language || document.documentElement.lang || 'zh-Hant';
    modal.querySelectorAll('[data-pick-lang]').forEach(btn => {
      const on = btn.getAttribute('data-pick-lang') === current;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    if(typeof window.openModal === 'function') window.openModal('meLanguageModal');
    else modal.classList.add('show');
  }
  function pickLanguage(code){
    if(window.ChasingLocale?.setLanguage){
      window.ChasingLocale.setLanguage(code);
    }
    const sel = document.getElementById('uiV2Language');
    if(sel && sel.value !== code){
      sel.value = code;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if(typeof window.closeModal === 'function') window.closeModal('meLanguageModal');
    syncLabels();
    syncCounts();
  }

  function openThemePicker(){
    const modal = document.getElementById('meThemeModal');
    if(!modal) return;
    const current = currentThemeMode();
    modal.querySelectorAll('[data-pick-theme]').forEach(btn => {
      const on = btn.getAttribute('data-pick-theme') === current;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    if(typeof window.openModal === 'function') window.openModal('meThemeModal');
    else modal.classList.add('show');
  }
  function pickTheme(mode){
    if(typeof window.setThemeMode === 'function') window.setThemeMode(mode);
    else if(typeof window.applyTheme === 'function') window.applyTheme(mode);
    if(typeof window.closeModal === 'function') window.closeModal('meThemeModal');
    syncLabels();
  }

  /* ---------- 註銷帳號二次確認 ---------- */
  function openDeleteAccountModal(){
    if(!session()){
      window.ChasingCloud?.openAuth?.();
      return;
    }
    deleteStep = 1;
    renderDeleteStep();
    if(typeof window.openModal === 'function') window.openModal('deleteAccountModal');
    else document.getElementById('deleteAccountModal')?.classList.add('show');
  }
  function closeDeleteAccountModal(){
    if(typeof window.closeModal === 'function') window.closeModal('deleteAccountModal');
    else document.getElementById('deleteAccountModal')?.classList.remove('show');
  }
  function renderDeleteStep(){
    const step1 = document.getElementById('deleteAccountStep1');
    const step2 = document.getElementById('deleteAccountStep2');
    const err = document.getElementById('deleteAccountError');
    const input = document.getElementById('deleteAccountConfirmInput');
    if(err){ err.hidden = true; err.textContent = ''; }
    if(step1) step1.hidden = deleteStep !== 1;
    if(step2) step2.hidden = deleteStep !== 2;
    if(deleteStep === 2 && input){
      input.value = '';
      setTimeout(() => input.focus({ preventScroll: true }), 40);
    }
  }
  async function confirmDeleteAccount(){
    if(deleteBusy) return;
    const err = document.getElementById('deleteAccountError');
    const showErr = msg => { if(err){ err.textContent = msg; err.hidden = false; } };
    const input = document.getElementById('deleteAccountConfirmInput');
    if(!input || input.value.trim().toUpperCase() !== 'DELETE'){
      showErr(t('請輸入 DELETE 以確認註銷。'));
      return;
    }
    const cloud = window.ChasingCloud;
    const sess = session();
    if(!cloud || !sess?.access_token){
      showErr(t('請先登入後再操作。'));
      return;
    }
    deleteBusy = true;
    const btn = document.getElementById('deleteAccountFinalBtn');
    if(btn) btn.disabled = true;
    try{
      const res = await fetch(cloud.url + '/functions/v1/delete-account', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + sess.access_token
        },
        body: JSON.stringify({ confirm: 'DELETE' })
      });
      if(!res.ok){
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || ('http ' + res.status));
      }
      await cloud.signOut?.();
      closeDeleteAccountModal();
      window.toast?.(t('帳號已註銷。'));
      window.switchPage?.('discover');
    }catch(_){
      showErr(t('註銷服務尚未開通或暫時不可用，帳號未刪除。'));
    }finally{
      deleteBusy = false;
      if(btn) btn.disabled = false;
    }
  }

  /* ---------- 子分頁邊緣右滑返回 ---------- */
  let swipeStart = null;
  function handleSubpageBack(){
    const page = document.body.dataset.page || '';
    if(page === 'profile'){
      const home = document.getElementById('meHome');
      if(home && home.hidden && typeof window.showMeHome === 'function'){
        window.showMeHome();
        return true;
      }
      return false;
    }
    if(page === 'settings'){
      window.switchPage?.(lastPageBeforeSettings || 'profile');
      return true;
    }
    if(page === 'lineup'){
      window.switchPage?.('discover');
      return true;
    }
    return false;
  }

  document.addEventListener('touchstart', e => {
    if(!e.touches || e.touches.length !== 1) return;
    const touch = e.touches[0];
    if(touch.clientX > 28){ swipeStart = null; return; }
    swipeStart = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  }, { passive: true });

  document.addEventListener('touchend', e => {
    if(!swipeStart || !e.changedTouches || !e.changedTouches.length) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - swipeStart.x;
    const dy = touch.clientY - swipeStart.y;
    const dt = Date.now() - swipeStart.t;
    swipeStart = null;
    if(dx > 60 && dt < 700 && Math.abs(dy) < dx * 0.6){
      handleSubpageBack();
    }
  }, { passive: true });

  /* ---------- 事件委派 ---------- */
  document.addEventListener('click', e => {
    const target = e.target;
    if(!target || !target.closest) return;

    const notifBtn = target.closest('[data-notif-id]');
    if(notifBtn){
      openNotification(notifBtn.getAttribute('data-notif-id'), notifBtn.getAttribute('data-notif-post'));
      return;
    }
    const langOpt = target.closest('[data-pick-lang]');
    if(langOpt){ pickLanguage(langOpt.getAttribute('data-pick-lang')); return; }

    const themeOpt = target.closest('[data-pick-theme]');
    if(themeOpt){ pickTheme(themeOpt.getAttribute('data-pick-theme')); return; }

    if(target.closest('[data-open-lang-picker]')){ openLanguagePicker(); return; }
    if(target.closest('[data-open-theme-picker]')){ openThemePicker(); return; }
    if(target.closest('[data-open-local-data]')){
      if(typeof window.openModal === 'function') window.openModal('localDataModal');
      return;
    }
    if(target.closest('[data-open-about]')){
      if(typeof window.openModal === 'function') window.openModal('aboutChasingModal');
      return;
    }
    if(target.closest('[data-open-help]')){
      if(typeof window.openReportModal === 'function') window.openReportModal();
      return;
    }
    if(target.closest('#settingsBackBtn')){
      window.switchPage?.(lastPageBeforeSettings || 'profile');
      return;
    }
    if(target.closest('#inAppNotifClose')){ dismissInAppBanner(); return; }
    if(target.closest('#inAppNotifOpen')){
      dismissInAppBanner();
      if(typeof window.switchPage === 'function') window.switchPage('profile');
      if(typeof window.showMePanel === 'function') window.showMePanel('messages');
      return;
    }
    if(target.closest('#settingsDeleteAccount')){ openDeleteAccountModal(); return; }
    if(target.closest('#deleteAccountNextBtn')){ deleteStep = 2; renderDeleteStep(); return; }
    if(target.closest('#deleteAccountFinalBtn')){ confirmDeleteAccount(); return; }
    if(target.closest('[data-delete-close]')){ closeDeleteAccountModal(); return; }
  });

  if(typeof window.switchPage === 'function'){
    const origSwitch = window.switchPage;
    window.switchPage = function(page){
      const prev = document.body.dataset.page;
      if(page === 'settings' && prev && prev !== 'settings'){
        lastPageBeforeSettings = prev;
      }
      const out = origSwitch.apply(this, arguments);
      if(page === 'profile' || page === 'settings') refresh();
      return out;
    };
  }

  function refresh(){
    syncLabels();
    syncCounts();
    refreshTipCountCloud();
    syncUnreadBadge();
  }

  window.addEventListener('chasing-auth-change', () => { refresh(); loadNotifications(); });
  window.addEventListener('chasing-language-change', () => { syncLabels(); syncCounts(); renderMessages(); });
  document.addEventListener('DOMContentLoaded', () => {
    refresh();
    loadNotifications();
  });

  window.ChasingMeSettings = {
    refresh,
    loadNotifications,
    openNotification,
    openLanguagePicker,
    openThemePicker,
    openDeleteAccountModal,
    handleSubpageBack,
    unreadCount,
    _state: () => ({ notifications, notificationsAvailable })
  };
})();
