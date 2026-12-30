/* UI only. Codex owns account/sync actions; Muse owns approved identities and event relationships. */
(function(){
  'use strict';
  const api=window.ChasingUIV2, esc=window.escapeHtml, t=window.ChasingLocale?.t??(source=>source), $=s=>document.querySelector(s);
  const label={login:'登入',register:'註冊',recover:'找回密碼',manageAccount:'帳號管理',editProfile:'編輯個人資料',retrySync:'重試同步',
    cancelled:'活動取消',postponed:'活動延期',updated:'活動有變更'};
  let detail=null;
  const pending=new Set();
  const isOnline=()=>navigator.onLine!==false;
  function b(action,name,attrs=''){
    return api.hasAction(action)?`<button type="button" class="btn btn-ghost" data-ui-action="${action}" ${attrs}${!isOnline()?' disabled':''}>${esc(t(name||label[action]))}</button>`:'';
  }
  function summary(a){
    if(!isOnline()||a.sync==='offline')return t('離線 · 仍可查看本機收藏');
    if(a.auth==='unavailable')return t('帳號與雲端同步不可用 · 收藏僅儲存在這台裝置');
    if(a.auth==='checking')return t('正在確認登入狀態');
    if(a.auth==='signed-out')return t('尚未登入 · 本機收藏不受影響');
    if(a.sync==='syncing')return t('同步中');
    if(a.sync==='failed')return t('同步失敗 · 本機收藏仍保留');
    if(a.sync==='synced')return t('雲端同步完成')+(a.lastSyncedAt?' · '+new Date(a.lastSyncedAt).toLocaleString(window.ChasingLocale?.language??document.documentElement.lang):'');
    return t('已登入 · 尚無同步結果');
  }
  function renderAccount(){
    if(window.ChasingCloud){window.ChasingCloud.renderAccount();return;} // 2026-12-21 真雲端帳號接管此區
    const a=api.read().account;
    const state=$('#uiV2SyncLine');if(state)state.textContent=summary(a);
    const host=$('#uiV2Account');if(!host)return;
    host.hidden=false;
    const buttons=a.auth==='signed-out'?b('login')+b('register')+b('recover'):
      a.auth==='signed-in'?b('manageAccount')+b('editProfile')+(a.sync==='failed'?b('retrySync'):''):'';
    host.innerHTML=`<h2 data-ui-text="帳號與同步">帳號與同步</h2><p class="ui-v2-muted">${esc(a.auth==='unavailable'?t('帳號與雲端同步不可用 · 收藏僅儲存在這台裝置'):summary(a))}</p>${buttons?`<div class="ui-v2-action-row">${buttons}</div>`: ''}`;
  }
  function reminder(ev,sessionId,account){
    if(account.auth!=='signed-in'||!api.hasAction('setReminder'))return '';
    const set=sessionId?account.reminderSessionIds.some(x=>x.eventId===ev.id&&x.sessionId===sessionId):account.reminderEventIds.includes(ev.id);
    return b('setReminder',set?'取消變更提醒':'開啟變更提醒',
      `data-event-id="${esc(ev.id)}" ${sessionId?`data-session-id="${esc(sessionId)}" `:''}data-enabled="${!set}" aria-pressed="${set}"`);
  }
  function renderSignals(ev,current){
    const host=$('#uiV2EventSignals');
    if(!host)return;
    const kind0=ev.cancelled||ev.status==='cancelled'?'cancelled':ev.postponed||ev.status==='postponed'?'postponed':'';
    if(!current&&!kind0){host.replaceChildren();return;}
    const {account,catalog}=api.read();
    const info=current?catalog.events.get(ev.id):null;
    const names=ids=>ids.map(id=>catalog.artists.get(id)?.name).filter(Boolean).map(esc).join(' · ');
    const participants=info?.artistIds.length?names(info.artistIds):'';
    const notice=info?.change&&(!kind0||info.change.kind===kind0)?info.change:null;
    const kind=kind0||notice?.kind;
    const blocked=kind==='cancelled'||kind==='postponed';
    const top=$('#detailBody .ui-v2-official'),step=$('#detailBody .ui-v2-step');
    if(top)top.hidden=blocked;
    if(step){
      step.dataset.original ||= step.textContent;
      step.textContent=blocked?t('留意主辦方最新公告'):step.dataset.original;
    }
    const calendar=$('#detailBody .ui-v2-detail-actions [data-add-calendar]');
    if(calendar)calendar.disabled=blocked;

    const sessions=!ev.sessions?.length&&info?.sessions.length?`<details class="ui-v2-detail-fold"><summary data-ui-text="子場次詳情">子場次詳情</summary>
      ${info.sessions.map(s=>`<details class="ui-v2-session"><summary>${esc(s.label)}</summary><p>${esc(s.timeLabel||t('時間待官方確認'))}</p>${s.artistIds.length?`<p>${names(s.artistIds)}</p>`:''}${kind==='cancelled'?'':s.reminderReview?'':reminder(ev,s.id,account)}</details>`).join('')}</details>`:'';
    const review=info?.sessions.filter(s=>(s.reminderReview||s.reminderContinuityRequired) &&
      account.reminderSessionIds.some(r=>r.eventId===ev.id&&r.sessionId===s.id))||[];
    // Legacy raw sessions are already presented elsewhere in the detail,
    // but their normalized reminder actions still need a real UI entry.
    const currentRows=ev.sessions?.length&&info&&kind!=='cancelled'?info.sessions
      .filter(s=>!s.reminderReview&&!review.some(r=>r.id===s.id))
      .map(s=>`<p>${esc(s.label)} · ${esc(s.timeLabel||t('時間待官方確認'))} ${reminder(ev,s.id,account)}</p>`).join(''):'';
    const orphan=info?account.reminderSessionIds.filter(r=>r.eventId===ev.id&&!info.sessions.some(s=>s.id===r.sessionId)):[];
    const orphanWarning=orphan.map(r=>`<p>${esc(t('待重新確認'))} · ${esc(r.sessionId)} ${kind==='cancelled'?'':reminder(ev,r.sessionId,account)}</p>`).join('');
    const warning=review.map(s=>`<p>${esc(s.label)} · ${esc(t('待重新確認'))} ${kind==='cancelled'?'':reminder(ev,s.id,account)}</p>`).join('');
    host.innerHTML=`${warning}${orphanWarning}${kind?`<div class="ui-v2-change"><b>${t(label[kind])}</b>${notice?.summary?`<p>${esc(notice.summary)}</p>`:''}</div>`:''}
      ${sessions}
      ${currentRows}
      ${info&&kind!=='cancelled'?`<div class="ui-v2-action-row">${reminder(ev,null,account)}</div>`:''}`;
  }
  window.renderChasingUIV2Event=function(ev,current){
    detail={ev,current}; renderSignals(ev,current);
  };
  function refresh(){
    renderAccount();
    if($('#page-lineup.active'))window.R04Integration?.renderLineup();
    if(detail&&$('#detailModal.show,#detailModal.open,#detailModal.active'))renderSignals(detail.ev,
      detail.current&&!!window.ChasingDatabase?.events.includes(detail.ev));
  }
  document.addEventListener('click',async e=>{
    const el=e.target.closest?.('[data-ui-action]');
    if(!el||el.disabled)return;
    const n=el.dataset.uiAction, enabled=el.dataset.enabled==='true';
    const artistId=el.dataset.artistId,eventId=el.dataset.eventId,sessionId=el.dataset.sessionId;
    if(n==='setReminder'&&(!window.ChasingDatabase?.events.some(x=>x.id===eventId)||detail?.ev.id!==eventId||
      !detail.current||!window.ChasingDatabase.events.includes(detail.ev)))return;
    const key=[n,artistId||eventId||'',sessionId||''].join('/');
    if(pending.has(key))return;
    pending.add(key);el.disabled=true; el.setAttribute('aria-busy','true');
    try{await api.run(n,{artistId,eventId,sessionId,enabled});}
    catch(_){if(typeof window.toast==='function')window.toast(t('操作未完成，請稍後再試'));}
    finally{pending.delete(key);if(el.isConnected){el.disabled=!isOnline();el.removeAttribute('aria-busy');}}
  });
  api.subscribe(refresh);
  window.addEventListener('chasing-language-change',refresh);
  window.addEventListener('online',refresh);
  window.addEventListener('offline',refresh);
  document.addEventListener('DOMContentLoaded',()=>{
    document.querySelector('[data-r04-route="discover"]')?.setAttribute('aria-current','page');
    renderAccount();
  });
})();
