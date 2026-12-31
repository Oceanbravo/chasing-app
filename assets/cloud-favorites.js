/* CHASING 雲端登入＋收藏同步（2026-12-21，創始人批准）。
   取捨：直接 fetch Supabase Auth REST + PostgREST，不載 supabase-js CDN——
   大陸少一個不可達的 CDN 點、零第三方碼；代價是 refresh/錯誤映射自己寫（本檔）。
   只用 publishable key（公開鍵，設計上可放前端，安全靠 RLS：auth.uid()=user_id）；
   它只放 apikey 標頭，絕不當 Bearer。密碼不儲存、不記錄；session 存 localStorage
   （access/refresh token，SW 私人請求排除規則已擋快取）。
   後端真測形狀（2026-12-21）：user_favorites 只有 user_id/event_id/created_at/updated_at，
   PK(user_id,event_id)；INSERT 只送 {user_id,event_id}，upsert 防重；mailer_autoconfirm=false。
   本機 Auth client（g3-a02 R02）要求注入 SDK client，本輪不引 SDK 故未直接重用，
   只沿用其教訓：世代守衛擋登出後舊非同步結果、異常回應不謊稱成功、recovery 一次性。
   真帳號端到端 NOT RUN（需創始人點確認信）；Mock 攔截測試見 tests/test-cloud-favorites.mjs。 */
(function(){
  'use strict';
  const SUPABASE_URL='https://arzmicnoslhdjmhpfjqk.supabase.co';
  const PUBLISHABLE_KEY='sb_publishable_2c4bJFdhxApyIerjejRJHA_5JKnwi2-';
  const SESSION_KEY='chasing-cloud-session-v1';
  const t=(k,v)=>window.ChasingLocale?.t(k,v)??k;
  const esc=s=>window.escapeHtml(String(s??''));
  let session=null, syncState='idle', notice='', noticeKind='', recovery=false, busy=false, generation=0;
  // Bind readSaved and all local writers directly to this tab's owner.
  const legacyKey='chasing-local-favorites-v1';
  let activeOwner='guest', favQueue=Promise.resolve();
  const bucketKey=owner=>legacyKey+':'+(owner==='guest'?'guest':'user:'+owner);
  function readBucket(owner){
    const raw=localStorage.getItem(bucketKey(owner));
    if(raw===null)return null;
    const entries=JSON.parse(raw);
    if(!Array.isArray(entries))throw Error('bad bucket');
    return entries;
  }
  function switchOwner(owner){
    activeOwner=owner;
    savedKey=bucketKey(owner);
    try{ saved=readSaved(); }catch(_){ saved=new Map(); }
    rerenderFavorites();
  }
  const enqueueFav=fn=>{ const run=favQueue.then(fn,fn); favQueue=run.catch(()=>{}); return run; };

  function loadSession(){
    try{const s=JSON.parse(localStorage.getItem(SESSION_KEY)||'null');
      if(s&&typeof s.access_token==='string'&&typeof s.refresh_token==='string'&&
         typeof s.user?.id==='string'&&s.user.id)return s;}catch(_){}
    return null;
  }
  // Keep the current tab pinned. Never reinterpret a stale action as B or guest.
  const epochKey=SESSION_KEY+':epoch';
  let epoch=null, locked=false, ready=false;
  let channel,watch;
  try{
    channel=new BroadcastChannel('chasing-auth-change-v1');
    // No identity or tokens on the channel. Always check authoritative storage.
    channel.onmessage=()=>current();
  }catch(_){ /* storage and visible-tab checks remain */ }
  function watchOwner(){
    clearTimeout(watch);
    if(!locked&&session&&document.visibilityState==='visible'){
      watch=setTimeout(()=>{if(current())watchOwner();},500);
    }
  }
  function lockTab(){
    clearTimeout(watch);
    if(locked)return false;
    locked=true; generation++; session=null; recovery=false; authCallback=null;
    activeOwner=null; saved=new Map(); savedKey=null; syncState='idle';
    // Hide all open dialogs and keep late render callbacks inside the inert tree.
    document.body.inert=true;
    document.body.style.setProperty('display','none','important');
    const reload=document.createElement('button');
    reload.id='sessionReload';
    reload.textContent=t('帳號狀態已變更，請重新載入。');
    reload.onclick=()=>location.reload();
    document.documentElement.append(reload);
    return false;
  }
  function current(){
    if(locked)return false;
    if(!ready)return true;
    try{
      const disk=loadSession();
      // A pending logout marker outranks any credentials left behind on disk.
      if((disk&&epoch?.startsWith('out:'))||
         localStorage.getItem(epochKey)!==epoch||disk?.user.id!==session?.user.id)return lockTab();
      // Same owner, same epoch: follow a sibling's token rotation.
      session=disk;
      return true;
    }catch(_){return lockTab();}
  }
  function requireCurrent(gen=generation){
    if(gen!==generation||!current())throw Error('session changed');
  }
  window.addEventListener?.('storage',e=>{
    if(e.key===null||e.key===SESSION_KEY||e.key===epochKey)current();
  });
  for(const event of ['pageshow','focus'])window.addEventListener?.(event,current);
  document.addEventListener('visibilitychange',()=>{if(current())watchOwner();});
  function storeSession(s,expected){
    requireCurrent();
    if(expected&&!sameCredentials(expected))return false;
    const nonce=()=>crypto.randomUUID?.()||Date.now()+'-'+Math.random();
    try{
      if(!s){
        // Independent operations: quota/security failure on one must not skip the other.
        const marker='out:'+nonce();
        try{localStorage.setItem(epochKey,marker);epoch=marker;}catch(_){}
        try{localStorage.removeItem(SESSION_KEY);}catch(_){
          localStorage.setItem(SESSION_KEY,'null');
        }
        const residual=localStorage.getItem(SESSION_KEY);
        if(residual!==null&&residual!=='null')
          throw Error('logout storage unavailable');
      }else{
        if(s.user.id!==session?.user.id){
          epoch=nonce();
          localStorage.setItem(epochKey,epoch);
        }
        localStorage.setItem(SESSION_KEY,JSON.stringify(s));
      }
      session=s;
      watchOwner();
      return true;
    }catch(e){lockTab();throw e;}
    finally{try{channel?.postMessage('recheck');}catch(_){}}
  }
  function sameCredentials(issued){
    return session?.user.id===issued.user.id&&session.access_token===issued.access_token&&
      session.refresh_token===issued.refresh_token&&session.expires_at===issued.expires_at;
  }
  function sessionFrom(data){
    if(!data||typeof data.access_token!=='string'||typeof data.refresh_token!=='string'||!data.user?.id)return null;
    return {access_token:data.access_token,refresh_token:data.refresh_token,
      expires_at:data.expires_at||(Math.floor(Date.now()/1000)+(Number(data.expires_in)||3600)),
      user:{id:String(data.user.id),email:String(data.user.email||'')}};
  }
  const redirectTo=()=>location.origin+location.pathname;
  const googleOAuthUrl=()=>SUPABASE_URL+'/auth/v1/authorize?provider=google&redirect_to='+encodeURIComponent(redirectTo());
  function signInWithGoogle(){
    if(busy||!current())return;
    location.assign(googleOAuthUrl());
  }
  const emitAuth=mode=>window.dispatchEvent(new CustomEvent('chasing-auth-change',{detail:{mode}}));

  // Transport status and local validation are authoritative. Response body
  // codes are diagnostic only and must not impersonate a local expiry.
  class HttpFailure extends Error {}
  class LocalSessionExpiry extends Error {
    constructor(reason){ super(reason); this.code='session_expired'; }
  }
  async function request(path,{method='GET',body,bearer,headers={}}={}){
    requireCurrent();
    const ctrl=new AbortController(); const timer=setTimeout(()=>ctrl.abort(),15000);
    let res;
    try{
      res=await fetch(SUPABASE_URL+path,{method,signal:ctrl.signal,cache:'no-store',
        headers:{apikey:PUBLISHABLE_KEY,'Content-Type':'application/json',
          ...(bearer?{Authorization:'Bearer '+bearer}:{}),...headers},
        ...(body!==undefined?{body:JSON.stringify(body)}:{})});
    }catch(_){ const e=new Error('network'); e.code='network'; throw e; }
    finally{ clearTimeout(timer); }
    const text=await res.text().catch(()=> '');
    let data=null; try{ data=text?JSON.parse(text):null; }catch(_){}
    if(!res.ok){
      const e=new HttpFailure('http '+res.status);
      e.status=res.status;
      e.code=data?.error_code||data?.code||data?.error||'';
      if(e.code==='session_expired'&&res.status!==401)e.code='http_'+res.status;
      e.server=String(data?.msg||data?.message||data?.error_description||data?.hint||text||'').slice(0,200);
      throw e;
    }
    return data;
  }
  function errorText(e,includeServer=true){
    const code=String(e?.code||''), server=String(e?.server||'');
    let msg='';
    if(code==='network')msg=t('連不上雲端（網路或地區限制）：收藏仍在本機，稍後再試。');
    else if(e?.status===429||/rate.?limit/i.test(code+server))msg=t('請求太頻繁，請等一會再試。');
    else if(code==='email_not_confirmed'||/email not confirmed/i.test(server))msg=t('郵箱未確認：請先點確認信連結，再登入。');
    else if(code==='invalid_credentials'||/invalid login credentials/i.test(server))msg=t('郵箱或密碼不正確。');
    else if(code==='user_already_exists'||/already registered|already exists/i.test(server))msg=t('這個郵箱已註冊，請直接登入。');
    else if(code==='weak_password'||/password should|password is too/i.test(server))msg=t('密碼不符合伺服器要求，請改長一點再試。');
    else if(/invalid.*email|email.*invalid/i.test(code+' '+server))msg=t('郵箱格式不正確。');
    else msg=t('雲端操作未完成，請稍後再試。');
    return includeServer&&server&&code!=='network'?msg+'（'+server+'）':msg;
  }
  // Bind every authenticated attempt (including refresh) to what it actually
  // sends. Never put credentials on a public error or infer them at sync start.
  const deniedAttempts=new WeakMap();
  const refreshPath='/auth/v1/token?grant_type=refresh_token';
  async function authAttempt(gen,path,opts){
    requireCurrent(gen);
    const issued=session, refreshing=path===refreshPath;
    if(!issued)throw new LocalSessionExpiry('no session');
    try{
      if(refreshing&&!issued.refresh_token)
        throw new LocalSessionExpiry('no refresh token');
      const data=await request(path,refreshing
        ? {method:'POST',body:{refresh_token:issued.refresh_token}}
        : {...opts,bearer:issued.access_token});
      requireCurrent(gen);
      if(!refreshing)return data;
      if(!sameCredentials(issued))return session;
      const next=sessionFrom(data);
      if(!next||next.user.id!==issued.user.id)
        throw new LocalSessionExpiry('bad refresh');
      storeSession(next,issued);
      return session;
    }catch(error){
      requireCurrent(gen);
      if(refreshing&&!sameCredentials(issued))return session;
      if(error instanceof LocalSessionExpiry||(error instanceof HttpFailure&&error.status===401))
        deniedAttempts.set(error,{gen,issued});
      throw error;
    }
  }
  function refreshSession(gen=generation){
    return authAttempt(gen,refreshPath);
  }
  async function authed(path,opts={}){
    requireCurrent();
    const gen=generation;
    if(session?.expires_at&&session.expires_at<Math.floor(Date.now()/1000)+60)
      await refreshSession(gen);
    try{ return await authAttempt(gen,path,opts); }
    catch(error){
      const denied=deniedAttempts.get(error);
      if(error.status!==401||denied?.gen!==gen)throw error;
      requireCurrent(gen);
      if(sameCredentials(denied.issued))await refreshSession(gen);
      return authAttempt(gen,path,opts); // one retry, outside the first attempt's catch
    }
  }

  /* ---------- 收藏雲端（4 欄表，只送 user_id/event_id） ---------- */
  const favPath='/rest/v1/user_favorites';
  async function cloudIds(uid){
    const rows=await authed(favPath+'?select=event_id&user_id=eq.'+encodeURIComponent(uid));
    if(!Array.isArray(rows)||rows.some(r=>typeof r?.event_id!=='string'))throw new Error('bad favorites shape');
    return [...new Set(rows.map(r=>r.event_id))];
  }
  async function cloudUpsert(ids,uid){
    if(!ids.length)return;
    await authed(favPath+'?on_conflict=user_id,event_id',{method:'POST',
      headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
      body:ids.map(event_id=>({user_id:uid,event_id}))});
  }
  async function cloudDelete(id,uid){
    await authed(favPath+'?user_id=eq.'+encodeURIComponent(uid)+
      '&event_id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Prefer:'return=minimal'}});
  }
  function persistLocal(map){
    const raw=JSON.stringify([...map].map(([k,item])=>item||k));
    requireCurrent();
    localStorage.setItem(savedKey,raw);
    saved=map;
  }
  function rerenderFavorites(id){
    try{ renderEvents(true); }catch(_){}
    try{ window.R04Integration?.renderPlan(); }catch(_){}
    for(const b of document.querySelectorAll('#detailBody [data-save]')){
      if(id&&b.dataset.save!==id)continue;
      const now=saved.has(b.dataset.save);
      b.textContent=t(now?'取消收藏':'收藏'); b.setAttribute('aria-pressed',String(now));
    }
  }
  /* merge＝明確登入：僅匯入已同意的訪客收藏。
     cloud＝session 恢復（同一帳號）：雲端為準取代本機，免別台刪掉的又被復活。 */
  function syncFavorites(mode,importIds){
    const gen=generation;
    return enqueueFav(()=>current()&&gen===generation&&syncFavoritesInner(mode,importIds)); }
  async function syncFavoritesInner(mode,importIds){
    const gen=generation, uid=session?.user?.id;
    if(!uid||activeOwner!==uid)return false;
    const stale=()=>!current()||gen!==generation||session?.user?.id!==uid||activeOwner!==uid;
    syncState='syncing'; renderAll();
    try{
      let remote=await cloudIds(uid);
      if(stale())return false;
      // aespa 拆筆：雲端舊 id 遷移到 3/6 筆（先寫新再刪舊；失敗就整輪失敗、不假裝同步）
      if(typeof migrateEventId==='function'&&remote.some(id=>migrateEventId(id)!==id)){
        const olds=remote.filter(id=>migrateEventId(id)!==id);
        await cloudUpsert(olds.map(migrateEventId),uid);
        for(const id of olds){ if(stale())return false; await cloudDelete(id,uid); }
        if(stale())return false;
        remote=[...new Set(remote.map(migrateEventId))];
      }
      // 已下架 id：雲端列刪掉、不上傳、不當行程；本機保留 id 讓 MY PLAN 明示已下架。
      const removedIds=typeof REMOVED_EVENT_IDS!=='undefined'?REMOVED_EVENT_IDS:new Set();
      for(const id of remote.filter(x=>removedIds.has(x))){ if(stale())return false; await cloudDelete(id,uid); }
      if(stale())return false;
      remote=remote.filter(x=>!removedIds.has(x));
      /* D01：merge 只上傳呼叫端明確傳入且經使用者同意匯入的訪客 id，
         絕不讀當前工作副本（可能是前一帳號殘留）。 */
      const importList=mode==='merge'&&Array.isArray(importIds)?importIds:[];
      let finalIds=remote;
      if(importList.length){
        const localOnly=[...new Set(importList)].filter(id=>!remote.includes(id)&&!removedIds.has(id));
        await cloudUpsert(localOnly,uid);
        if(stale())return false;
        finalIds=[...new Set([...remote,...localOnly])];
      }
      const map=new Map();
      for(const id of finalIds)map.set(id,null); // 收藏只留 id，顯示以站上資料為準
      persistLocal(map); rerenderFavorites();
      syncState='synced'; renderAll(); return true;
    }catch(e){
      if(stale())return false;
      syncState='failed';
      notice=e.code==='session_expired'?t('登入已過期，請重新登入。'):errorText(e);
      noticeKind='error';
      const denied=deniedAttempts.get(e);
      if(denied?.gen===gen&&storeSession(null,denied.issued)){
        generation++; syncState='idle'; switchOwner('guest');
      }
      renderAll(); return false;
    }
  }

  /* ---------- 收藏切換：登入時樂觀寫本機，雲端失敗回滾 ---------- */
  const originalToggle=window.toggleSaved;
  if(typeof originalToggle==='function'){
    window.toggleSaved=function(id){
      if(!current())return;
      if(!session||recovery){ const r=originalToggle.apply(this,arguments); return r; }
      let before=null;
      try{ before=localStorage.getItem(savedKey); }catch(_){}
      const had=saved.has(id);
      originalToggle.apply(this,arguments);
      if(!current()||saved.has(id)===had)return; // 本機寫入失敗（原函數已 toast），不碰雲端
      const gen=generation, uid=session.user.id, nowHas=saved.has(id);
      if(activeOwner!==uid)return;
      syncState='syncing'; renderAll();
      enqueueFav(()=>current()&&gen===generation&&(nowHas?cloudUpsert([id],uid):cloudDelete(id,uid))).then(()=>{
        if(gen!==generation||!current()||session?.user?.id!==uid)return;
        syncState='synced'; renderAll();
      }).catch(e=>{
        if(gen!==generation||!current()||session?.user?.id!==uid||activeOwner!==uid)return;
        try{ before===null?localStorage.removeItem(savedKey):localStorage.setItem(savedKey,before);
             saved=readSaved(); }catch(_){}
        rerenderFavorites(id);
        syncState='failed'; notice=t('收藏未能寫入雲端，已還原。請檢查網路再試。')+
          (e.server?'（'+e.server+'）':''); noticeKind='error'; renderAll();
        window.toast?.(t('收藏未能寫入雲端，已還原。請檢查網路再試。'));
      });
    };
  }
  // 「無法解析的收藏項目」移除鈕原本直寫本機；登入時改走 toggleSaved 才會刪雲端。
  document.addEventListener('click',e=>{
    const rem=e.target.closest?.('[data-remove-saved]');
    if(rem&&!current()){ e.stopImmediatePropagation(); return; }
    if(rem&&session&&saved.has(rem.dataset.removeSaved)){
      e.preventDefault(); e.stopPropagation(); window.toggleSaved(rem.dataset.removeSaved);
    }
  },true);


  /* FanHub 圖片：Storage fan-spots，自己資料夾 {uid}/{uuid}.jpg。bucket 未建如實 throw。 */
  async function uploadFanImage(blob){
    requireCurrent();
    if(!session)throw Object.assign(new Error('no session'),{code:'session_expired'});
    const gen=generation;
    const check=()=>requireCurrent(gen);
    if(session.expires_at&&session.expires_at<Math.floor(Date.now()/1000)+60)await refreshSession();
    const id=(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2));
    check();
    const path=session.user.id+'/'+id+'.jpg';
    let res;
    try{ res=await fetch(SUPABASE_URL+'/storage/v1/object/fan-spots/'+path,{method:'POST',cache:'no-store',
      headers:{apikey:PUBLISHABLE_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'image/jpeg','x-upsert':'false'},body:blob}); }
    catch(_){ const e=new Error('network'); e.code='network'; throw e; }
    check();
    if(!res.ok){
      const text=await res.text().catch(()=>''); let d=null; try{d=JSON.parse(text);}catch(_){}
      const e=new Error('http '+res.status); e.status=res.status; e.code=d?.error||d?.code||'';
      e.server=String(d?.message||d?.error||text||'').slice(0,200); throw e;
    }
    return SUPABASE_URL+'/storage/v1/object/public/fan-spots/'+path;
  }
  /* 頭像：avatars bucket，自己資料夾，時間戳檔名（不靠覆寫 policy）。回路徑（profiles.avatar_path
     守衛要求 avatars/<uid>/…）＋公開 URL。 */
  async function uploadAvatar(blob){
    requireCurrent();
    if(!session)throw Object.assign(new Error('no session'),{code:'session_expired'});
    const gen=generation;
    const check=()=>requireCurrent(gen);
    if(session.expires_at&&session.expires_at<Math.floor(Date.now()/1000)+60)await refreshSession();
    check();
    const path=session.user.id+'/avatar-'+Date.now()+'.jpg';
    let res;
    try{ res=await fetch(SUPABASE_URL+'/storage/v1/object/avatars/'+path,{method:'POST',cache:'no-store',
      headers:{apikey:PUBLISHABLE_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'image/jpeg','x-upsert':'false'},body:blob}); }
    catch(_){ const e=new Error('network'); e.code='network'; throw e; }
    check();
    if(!res.ok){
      const text=await res.text().catch(()=>''); let d=null; try{d=JSON.parse(text);}catch(_){}
      const e=new Error('http '+res.status); e.status=res.status; e.code=d?.error||d?.code||'';
      e.server=String(d?.message||d?.error||text||'').slice(0,200); throw e;
    }
    return {path:'avatars/'+path,url:SUPABASE_URL+'/storage/v1/object/public/avatars/'+path};
  }

  /* ---------- Auth 動作 ---------- */
  async function signIn(email,password){
    requireCurrent();
    const gen=generation;
    const data=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
    requireCurrent(gen);
    await finishLogin(data);
  }
  async function activateSession(s){
    generation++; recovery=false; storeSession(s);
    let guestIds=[];
    try{ guestIds=(readBucket('guest')||[]).filter(x=>typeof x==='string'); }catch(_){}
    switchOwner(s.user.id);
    let importIds=[];
    if(guestIds.length&&typeof window.confirm==='function'&&
       window.confirm(t('要把此裝置上的訪客收藏匯入這個帳號嗎？取消則訪客收藏保持獨立，不會上傳。'))){
      importIds=guestIds;
    }
    const gen=generation;
    const ok=await syncFavorites('merge',importIds);
    if(gen!==generation||!current())return false;
    if(ok&&importIds.length){ try{ localStorage.setItem(bucketKey('guest'),'[]'); }catch(_){} }
    emitAuth('merge');
    return ok;
  }
  async function finishLogin(data){
    const s=sessionFrom(data);
    if(!s)throw new Error('bad session shape');
    otpEmail=''; resendAt=0;
    const ok=await activateSession(s);
    if(ok){ notice=t('登入成功，收藏已同步。'); noticeKind='ok'; renderAll(); }
  }
  let otpEmail='', resendAt=0, countdown;
  async function signInWithOtp(email){
    if(email.toLowerCase()!==otpEmail.toLowerCase() || Date.now()>=resendAt){
      await request('/auth/v1/otp',{method:'POST',body:{email,create_user:true}});
      otpEmail=email;
      resendAt=Date.now()+60000;
    }
    layerMode='verify';
    renderLayer();
    document.getElementById('cloudCode').focus();
  }
  async function verifyOtp(token){
    requireCurrent();
    const gen=generation;
    const data=await request('/auth/v1/verify',{method:'POST',body:{email:otpEmail,token,type:'email'}});
    requireCurrent(gen);
    await finishLogin(data);
  }
  function tickResend(){
    const button=document.getElementById('cloudResend');
    if(!button)return;
    const seconds=Math.max(0,Math.ceil((resendAt-Date.now())/1000));
    button.disabled=seconds>0;
    button.textContent=t('重新寄送')+(seconds?' ('+seconds+'s)':'');
    if(seconds)countdown=setTimeout(tickResend,500);
  }
  async function recover(email){
    await request('/auth/v1/recover?redirect_to='+encodeURIComponent(redirectTo()),
      {method:'POST',body:{email}});
    notice=t('重設密碼信已寄出（若郵箱有帳號）。請點信中連結設定新密碼。'); noticeKind='ok';
  }
  async function signOut(){
    if(!current())return;
    const token=session?.access_token;
    generation++; recovery=false; storeSession(null); syncState='idle';
    switchOwner('guest'); // A 的收藏留在 A 桶，畫面回到訪客收藏
    notice=t('已登出。此帳號收藏已收起，畫面回到訪客收藏；雲端收藏沒有刪。'); noticeKind='ok'; renderAll(); emitAuth('out');
    if(token){ try{ await request('/auth/v1/logout',{method:'POST',bearer:token}); }catch(_){ /* 本機已登出，遠端撤銷未確認不謊稱 */ } }
  }
  async function updatePassword(password){
    const gen=generation;
    await authed('/auth/v1/user',{method:'PUT',body:{password}});
    requireCurrent(gen);
    if(!recovery){
      notice=t('密碼已更新。'); noticeKind='ok'; return;
    }
    generation++; recovery=false; storeSession(null); syncState='idle'; switchOwner('guest');
    notice=t('密碼已更新，請用新密碼登入。'); noticeKind='ok'; emitAuth('out');
  }

  /* ---------- UI ---------- */
  function statusLine(){
    if(recovery)return t('設定新密碼');
    if(!session)return t('點頭像登入，同步收藏與暱稱');
    if(syncState==='syncing')return t('同步中');
    if(syncState==='failed')return t('雲端同步失敗：收藏仍在本機，請稍後再試。');
    if(syncState==='synced')return t('收藏已同步到雲端');
    return t('已登入');
  }
  function nicknameNow(){
    try{
      const n=localStorage.getItem('chasing-nickname')||'';
      return n&&n!=='No.1'?n:'';
    }catch(_){ return ''; }
  }
  function renderMasthead(){
    const host=document.getElementById('cloudProfileEntry'); if(!host)return;
    const nick=session?nicknameNow():'';
    const actionLabel=session?t('編輯資料'):t('登入 / 註冊');
    const displayName=session?(nick||session.user?.email?.split('@')[0]||t('暱稱')):t('未登入');
    host.innerHTML=`<div class="me-hero">
      <button type="button" class="me-avatar-btn" data-me-open aria-label="${esc(actionLabel)}">
        <span class="me-avatar" id="meAvatar" aria-hidden="true">${session?'':'<span class="e3-star">*</span>'}</span>
      </button>
      <b class="me-hero-name" id="meNickname">${esc(displayName)}</b>
      <button type="button" class="me-hero-action" data-me-open>${esc(actionLabel)}</button>
    </div>`;
    const entry=document.getElementById('settingsSaved');
    const logout=document.getElementById('settingsLogout');
    const delBtn=document.getElementById('settingsDeleteAccount');
    if(entry)entry.innerHTML='';
    if(logout){
      logout.innerHTML=session?`<button type="button" class="settings-logout-btn" data-ui-text="退出登入">${esc(t('退出登入'))}</button>`:'';
      if(session)logout.firstElementChild.onclick=()=>run('signout');
    }
    if(delBtn)delBtn.hidden=!session;
    const sEmail=document.getElementById('settingsAccountEmail');
    if(sEmail)sEmail.textContent=session?(session.user?.email||t('郵箱')):t('未登入');
    window.ChasingProfileCloud?.show?.();
    window.ChasingMeSettings?.refresh?.();
  }
  function renderAll(){
    const line=document.getElementById('uiV2SyncLine'); if(line)line.textContent=session?statusLine():t('本機收藏 · 登入可同步雲端');
    const side=document.querySelector('[data-cloud-entry] span');
    if(side)side.textContent=session?(session.user.email||t('已登入')):t('登入同步收藏');
    renderMasthead();
  }
  async function run(action){
    if(busy)return;
    notice=''; noticeKind='';
    try{
      busy=true; renderAll();
      if(action==='signout')await signOut();
      else if(action==='retry')await syncFavorites('cloud');
    }catch(e){ notice=e.plain||errorText(e); noticeKind='error'; }
    finally{ busy=false; renderAll(); }
  }

  /* 站內登入層：未登入開登入；已登入開頭像／暱稱。FanHub 未登入點發帖直接彈，登入後 callback 回來發。 */
  let authCallback=null, layerMode='login', cropFile=null, cropX=0.5, cropY=0.5, cropUrl='';
  function layerHost(){
    let div=document.getElementById('cloudAuthModal');
    if(!div){
      div=document.createElement('div'); div.className='overlay'; div.id='cloudAuthModal';
      document.body.appendChild(div);
      div.addEventListener('click',e=>{ if(e.target===div||e.target.closest('[data-cloud-close]'))closeAuth(); });
    }
    return div;
  }
  function showLayer(){
    const div=layerHost();
    if(typeof window.openModal==='function')window.openModal('cloudAuthModal'); else div.classList.add('show');
  }
  function paintCropPreview(){
    const img=document.getElementById('authCropPreview');
    if(!img||!cropUrl)return;
    img.src=cropUrl;
    img.style.objectPosition=(cropX*100)+'% '+(cropY*100)+'%';
  }
  function bindCropDrag(img){
    if(!img)return;
    let dragging=false, lastX=0, lastY=0;
    const move=e=>{
      if(!dragging)return;
      const p=e.touches?e.touches[0]:e;
      cropX=Math.min(1,Math.max(0,cropX-(p.clientX-lastX)/160));
      cropY=Math.min(1,Math.max(0,cropY-(p.clientY-lastY)/160));
      lastX=p.clientX; lastY=p.clientY; paintCropPreview();
    };
    const stop=()=>{ dragging=false; };
    img.addEventListener('pointerdown',e=>{ dragging=true; lastX=e.clientX; lastY=e.clientY; img.setPointerCapture?.(e.pointerId); });
    img.addEventListener('pointermove',move);
    img.addEventListener('pointerup',stop);
    img.addEventListener('pointercancel',stop);
  }
  function renderLayer(){
    const div=layerHost();
    clearTimeout(countdown);
    const setting=session&&(recovery||layerMode==='set');
    const title=setting?t('設定新密碼')
      :session?t('個人資料')
      :layerMode==='verify'?t('輸入驗證碼')
      :layerMode==='login'?t('登入 / 註冊')
      :layerMode==='recover'?t('忘記密碼')
      :t('登入');
    let body='';
    if(setting){
      body=`<p id="cloudModalNotice" class="cloud-notice" role="status" aria-live="polite" hidden></p>
        <form class="cloud-form cloud-modal-form" id="cloudModalForm">
          <label for="cloudNewPassword">${esc(t('新密碼'))}</label>
          <input id="cloudNewPassword" type="password" autocomplete="new-password" required>
          <label for="cloudConfirm">${esc(t('再次輸入新密碼'))}</label>
          <input id="cloudConfirm" type="password" autocomplete="new-password" required>
          <button type="submit" class="cloud-modal-main">${esc(t('儲存新密碼'))}</button>
        </form>`;
    }else if(session){
      const nick=session?nicknameNow():'';
      body=`<p id="cloudModalNotice" class="cloud-notice" role="status" aria-live="polite" hidden></p>
        <div class="auth-avatar-pick">
          <img id="authCropPreview" class="auth-crop" alt="${esc(t('正方形裁切預覽'))}" ${cropUrl?'':'hidden'}>
          <button type="button" class="auth-logout" data-auth-pick>${esc(t('選擇頭像'))}</button>
          <input type="file" id="authAvatarFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
        </div>
        <form class="cloud-form cloud-modal-form" id="cloudProfileForm">
          <label for="authNickname">${esc(t('暱稱'))}</label>
          <input id="authNickname" maxlength="20" placeholder="${esc(t('你的暱稱'))}" value="${esc(nick)}">
          <button type="submit" class="cloud-modal-main">${esc(t('儲存'))}</button>
        </form>
        <button type="button" class="auth-logout" data-cloud-action="signout">${esc(t('登出'))}</button>`;
    }else{
      const verify=layerMode==='verify', password=layerMode==='password', reset=layerMode==='recover';
      const submit=verify?'驗證並登入':password?'登入':reset?'寄重設信':'寄送驗證碼';
      body=`<p id="cloudModalNotice" class="cloud-notice" role="status" hidden></p>
        ${reset?'<p>'+esc(t('填郵箱後寄重設信。'))+'</p>':''}
        <form class="cloud-form cloud-modal-form" id="cloudModalForm">
          ${verify?`<p class="otp-address">${esc(otpEmail)}</p>
            <label for="cloudCode">${esc(t('6 位數驗證碼'))}</label>
            <input id="cloudCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6">`
          :`<label for="cloudModalEmail">${esc(t('郵箱'))}</label>
            <input id="cloudModalEmail" type="email" autocomplete="email" required>`}
          ${password?`<label for="cloudModalPassword">${esc(t('密碼'))}</label>
            <input id="cloudModalPassword" type="password" autocomplete="current-password">`:''}
          <button type="submit" class="cloud-modal-main">${esc(t(submit))}</button>
        </form>
        ${reset?'':`<button type="button" class="cloud-google-btn" id="cloudGoogleBtn">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M21.35 11.1h-9.18v2.73h5.51c-.24 1.27-.96 2.34-2.05 3.06v2.54h3.32c1.94-1.79 3.06-4.43 3.06-7.55 0-.72-.06-1.42-.16-2.08zM12.17 21c2.78 0 5.11-.92 6.81-2.49l-3.32-2.54c-.92.62-2.1.99-3.49.99-2.68 0-4.96-1.81-5.77-4.25H2.97v2.62A10.28 10.28 0 0 0 12.17 21zm-5.77-8.29a6.17 6.17 0 0 1 0-3.95V6.14H2.97a10.28 10.28 0 0 0 0 9.19l3.43-2.62zm5.77-6.15c1.51 0 2.86.52 3.93 1.54l2.95-2.95C17.27 3.49 14.94 2.5 12.17 2.5a10.28 10.28 0 0 0-9.2 5.64l3.43 2.62c.81-2.44 3.09-4.2 5.77-4.2z"/></svg>
          <span>${esc(t('使用 Google 登入'))}</span>
        </button>`}
        <div class="auth-links">
          ${verify?`<button type="button" id="cloudResend" disabled></button>`:''}
          ${layerMode==='login'?`<button type="button" data-auth-mode="password">${esc(t('使用密碼登入'))}</button>`
            :`<button type="button" data-auth-mode="login">${esc(t('返回登入'))}</button>`}
          ${reset?'':`<button type="button" data-auth-mode="recover">${esc(t('忘記密碼'))}</button>`}
        </div>`;
    }
    div.innerHTML=`<div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${esc(title)}</h3>
      <button class="modal-close" type="button" data-cloud-close aria-label="${esc(t('關閉'))}">×</button></div>
      <div class="modal-body">${body}</div></div>`;
    const form=div.querySelector('#cloudModalForm');
    if(form){
      form.noValidate=true;
      form.addEventListener('submit',e=>{
        e.preventDefault();
        modalRun(setting?'update-password':layerMode);
      });
    }
    tickResend();
    div.querySelector('#cloudGoogleBtn')?.addEventListener('click',signInWithGoogle);
    div.querySelector('#cloudResend')?.addEventListener('click',()=>modalRun('resend'));
    div.querySelector('#cloudProfileForm')?.addEventListener('submit',e=>{ e.preventDefault(); saveProfileLayer(); });
    div.querySelectorAll('[data-auth-mode]').forEach(b=>b.addEventListener('click',()=>{ if(busy)return;
      const email=div.querySelector('#cloudModalEmail')?.value??otpEmail;
      layerMode=b.dataset.authMode; renderLayer();
      div.querySelector('#cloudModalEmail').value=email; }));
    div.querySelector('[data-auth-pick]')?.addEventListener('click',()=>document.getElementById('authAvatarFile')?.click());
    div.querySelector('#authAvatarFile')?.addEventListener('change',e=>{
      const f=e.target.files?.[0]; if(!f)return;
      cropFile=f; cropX=0.5; cropY=0.5;
      if(cropUrl)URL.revokeObjectURL(cropUrl);
      cropUrl=URL.createObjectURL(f);
      const img=document.getElementById('authCropPreview');
      if(img){ img.hidden=false; paintCropPreview(); bindCropDrag(img); }
    });
    div.querySelector('[data-cloud-action="signout"]')?.addEventListener('click',async()=>{
      await signOut(); closeAuth(); renderAll();
    });
    if(cropUrl){ const img=document.getElementById('authCropPreview'); if(img){ img.hidden=false; paintCropPreview(); bindCropDrag(img); } }
    setTimeout(()=>document.getElementById(session&&!recovery?'authNickname':'cloudModalEmail')?.focus({preventScroll:true}),60);
  }
  function openAuth(onSuccess){
    authCallback=typeof onSuccess==='function'?onSuccess:null;
    if(session){ const cb=authCallback; authCallback=null; cb?.(); return; }
    layerMode='login'; renderLayer(); showLayer();
  }
  function openAccountLayer(){
    authCallback=null;
    layerMode=session?'profile':'login';
    renderLayer(); showLayer();
  }
  function closeAuth(){ if(typeof window.closeModal==='function')window.closeModal('cloudAuthModal');
    else document.getElementById('cloudAuthModal')?.classList.remove('show'); }
  function layerNotice(m,k){
    const note=document.getElementById('cloudModalNotice');
    if(note){ note.textContent=m; note.className='cloud-notice '+(k||''); note.hidden=!m; }
  }
  async function modalRun(action){
    if(busy)return;
    const email=(document.getElementById('cloudModalEmail')?.value||'').trim();
    const password=document.getElementById('cloudModalPassword')?.value||'';
    const newPassword=document.getElementById('cloudNewPassword')?.value||'';
    notice=''; noticeKind='';
    try{
      const code=document.getElementById('cloudCode')?.value.trim();
      if(['login','password','recover'].includes(action)&&(!email||!document.getElementById('cloudModalEmail').validity.valid))
        return layerNotice(t('郵箱格式不正確。'),'error');
      if(action==='password'&&!password)return layerNotice(t('請填郵箱和密碼。'),'error');
      if(action==='verify'&&!/^\d{6}$/.test(code))return layerNotice(t('請輸入 6 位數驗證碼。'),'error');
      if(action==='update-password'&&(!newPassword||newPassword!==document.getElementById('cloudConfirm').value))
        return layerNotice(t('請輸入兩次相同的新密碼。'),'error');
      busy=true; layerNotice('');
      if(action==='login'||action==='resend')return await signInWithOtp(action==='login'?email:otpEmail);
      if(action==='password')await signIn(email,password);
      else if(action==='verify')await verifyOtp(code);
      else if(action==='update-password')await updatePassword(newPassword);
      else await recover(email);
      if(session&&action!=='update-password'){
        const cb=authCallback; authCallback=null; closeAuth(); renderAll(); cb?.(); return;
      }
      layerNotice(notice,noticeKind||'ok');
      if(action==='update-password'){ layerMode=session?'profile':'login'; renderLayer(); layerNotice(notice,noticeKind||'ok'); }
    }catch(e){ layerNotice(action==='verify'&&[400,401,403,422].includes(e.status)
        ?t('驗證碼錯誤或已過期，請重新輸入或重寄。'):errorText(e,false),'error'); }
    finally{ busy=false; renderAll(); }
  }
  async function saveProfileLayer(){
    if(busy)return;
    const nick=(document.getElementById('authNickname')?.value||'').trim();
    busy=true; layerNotice('');
    try{
      if(typeof window.saveNickname==='function'){
        const nickResult=await window.saveNickname(nick);
        if(nickResult&&nickResult.ok===false)
          throw Object.assign(new Error(),{plain:nickResult.message||t('暱稱未能寫入雲端，這台裝置仍可用。管理員可能還需貼一段 SQL。')});
      }
      if(cropFile){
        const save=window.ChasingProfileCloud?.saveAvatarBlob;
        if(typeof save!=='function')throw Object.assign(new Error(),{plain:t('頭像未能上傳雲端')+'：'+t('雲端沒有確認成功')});
        const result=await save(cropFile,{x:cropX,y:cropY});
        if(!result?.ok||!result?.cloud)
          throw Object.assign(new Error(),{plain:result?.message||t('頭像未能上傳雲端')+'：'+t('雲端沒有確認成功')});
        cropFile=null;
        layerNotice(t('頭像已同步到雲端。'),'ok');
      }else{
        layerNotice(t('暱稱已同步到雲端。'),'ok');
      }
      renderAll();
    }catch(e){
      layerNotice(e.plain||e.message||t('頭像未能上傳雲端')+'：'+t('雲端沒有確認成功'),'error');
    }finally{ busy=false; }
  }
  document.addEventListener('click',e=>{
    if(e.target.closest?.('[data-me-open],[data-cloud-login]')){ openAccountLayer(); return; }
    const go=e.target.closest?.('[data-cloud-goto],[data-cloud-entry]');
    if(go){ openAccountLayer(); return; }
    const btn=e.target.closest?.('[data-cloud-action]');
    if(btn&&btn.dataset.cloudAction!=='signout')run(btn.dataset.cloudAction);
  });

  /* ---------- 確認信／重設信跳回（#access_token=…&type=signup|recovery） ---------- */
  async function consumeHash(){
    if(!location.hash.includes('access_token=')&&!location.hash.includes('error='))return false;
    const p=new URLSearchParams(location.hash.slice(1));
    history.replaceState(null,'',location.pathname+location.search); // token 不留在網址列
    if(p.get('error')){
      notice=t('確認或重設連結已失效，請重新寄一封。')+
        (p.get('error_description')?'（'+p.get('error_description').replace(/\+/g,' ').slice(0,160)+'）':'');
      noticeKind='error'; return true;
    }
    const token=p.get('access_token'); if(!token)return false;
    try{
      const gen=generation;
      const user=await request('/auth/v1/user',{bearer:token});
      requireCurrent(gen);
      if(!user?.id)throw new Error('bad user');
      const s={access_token:token,refresh_token:p.get('refresh_token')||'',
        expires_at:Number(p.get('expires_at'))||Math.floor(Date.now()/1000)+(Number(p.get('expires_in'))||3600),
        user:{id:String(user.id),email:String(user.email||'')}};
      if(p.get('type')==='recovery'){
        generation++; storeSession(s); recovery=true; switchOwner(s.user.id);
        renderAll(); openAccountLayer();
      } else {
        const fromOAuth=p.has('provider_token')||!p.get('type');
        notice=t(fromOAuth?'已登入，收藏已同步。':'郵箱已確認，已登入。');
        noticeKind='ok'; await activateSession(s);
      }
    }catch(e){ notice=errorText(e); noticeKind='error'; }
    return true;
  }
  async function init(){
    document.getElementById('settingsPassword')?.addEventListener('click',()=>{
      if(!session)return openAuth(openPassword);
      openPassword();
    });
    function openPassword(){ layerMode='set'; renderLayer(); showLayer(); }
    try{ epoch=localStorage.getItem(epochKey); }catch(_){lockTab();return;}
    session=loadSession(); ready=true;
    if(!current())return;
    watchOwner();
    // Preserve ambiguous signed-in legacy data outside all buckets.
    try{
      const raw=localStorage.getItem(legacyKey);
      if(!session&&raw!==null&&readBucket('guest')===null){
        readSaved(legacyKey); // validate before migration
        localStorage.setItem(bucketKey('guest'),raw);
      }else if(readBucket('guest')===null)localStorage.setItem(bucketKey('guest'),'[]');
    }catch(_){}

    switchOwner(session?session.user.id:'guest');
    renderAll();
    if(await consumeHash()){
      renderAll();
      if(noticeKind==='error'){ openAccountLayer(); layerNotice(t('確認或重設連結已失效，請重新寄一封。'),'error'); }
      return;
    }
    if(!session)return;
    for(let i=0;i<40&&!(window.ChasingDatabase?.events?.length);i++)
      await new Promise(r=>setTimeout(r,250)); // 等活動載入，雲端獨有收藏才有快照
    await syncFavorites('cloud'); if(session)emitAuth('cloud');
  }
  window.ChasingCloud={renderAccount:renderAll,current,session:()=>current()?session:null,authed,request,errorText,uploadFanImage,uploadAvatar,url:SUPABASE_URL,openAuth,openAccountLayer,signOut,signInWithGoogle,
    _test:{errorText,sessionFrom,googleOAuthUrl,signIn,signOut,syncFavorites,switchOwner,get activeOwner(){return activeOwner;},get session(){return session;},get syncState(){return syncState;}}};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
