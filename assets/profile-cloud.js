/* CHASING 個人資料全雲端（2026-12-21，創始人投訴「暱稱頭像只存本機，換設備要重設」）。
   遠端實測現有表夠用，不新建：profiles（暱稱/頭像路徑，公開讀——本表無郵箱等私人欄，
   信用分有觸發器守衛；設定不在這張，所以不用欄位級 RLS）、user_preferences（主題/語言/
   settings，自己讀寫）、user_follows（關注，自己讀寫）、avatars bucket（公開讀、自己資料夾）。
   規則：雲端真設定優先覆蓋本機；雲端空/預設而本機有 → 上傳本機。settings.ui 是
   「真的同步過」標記，免觸發器預設值（淺色/zh-CN）洗掉本機深色。SQL 未貼（無 settings 欄）
   如實降級：本機照用、暱稱頭像仍試雲端、設定不跨裝置並明示，絕不假成功、不擋登入收藏。
   不同步：session、活動/目錄快取、chasing-db（共享資料本機副本）、收藏快照（已走
   user_favorites）、損毀備份。 */
(function(){
  'use strict';
  // PROFILE-CLOUD-LOGIC-START（純函數；測試抽出在 node 跑）
  const PC_THEMES=['light','dark','auto'], PC_LANGS=['zh-Hant','zh-Hans','en','ko'];
  const PC_ARTISTS=[{id:'ive',name:'IVE'},{id:'aespa',name:'aespa'},{id:'twice',name:'TWICE'}];
  function pcNick(v){ return typeof v==='string'?v.trim().slice(0,20):''; }
  /* 暱稱：雲端非預設 → 雲端贏；雲端空/No.1 而本機有真暱稱 → 上傳本機；都空 → 不動 */
  function pcNicknameDecision(cloud,local){
    const c=pcNick(cloud), l=pcNick(local);
    if(c&&c!=='No.1')return {use:c,upload:false};
    if(l&&l!=='No.1')return {use:l,upload:true};
    return {use:'',upload:false}; // 都空/舊預設 No.1 → 空，不再冒充暱稱
  }
  function pcAvatarUrl(supabaseUrl,path){
    return typeof path==='string'&&/^avatars\/[0-9a-f-]{36}\/[^/]+$/i.test(path)
      ? supabaseUrl+'/storage/v1/object/public/'+path : '';
  }
  /* 只認本站 Supabase avatars 公開圖：帖子 body 是用戶可寫的，任意 URL 會變追蹤像素 */
  function pcSafeAvatarUrl(v,supabaseUrl){
    return typeof v==='string'&&v.startsWith(supabaseUrl+'/storage/v1/object/public/avatars/')
      &&/^https:\/\/[^\s"'<>]+$/.test(v)?v:'';
  }
  /* 設定：settings.ui 存在＝雲端真設定，雲端贏；不存在＝從未同步，本機上傳（SQL 未貼也走這條但標 pending） */
  function pcPrefsDecision(row,local,sqlPending){
    const ui=row&&row.settings&&typeof row.settings==='object'?row.settings.ui:null;
    if(ui&&typeof ui==='object'){
      return {source:'cloud',upload:false,
        theme:PC_THEMES.includes(ui.theme)?ui.theme:(PC_THEMES.includes(row.theme_mode)?row.theme_mode:local.theme),
        language:PC_LANGS.includes(ui.language)?ui.language:(PC_LANGS.includes(row.language)?row.language:local.language)};
    }
    return {source:sqlPending?'pending':'local',upload:true,theme:local.theme,language:local.language};
  }
  function pcPrefsBody(uid,theme,language,sqlPending){
    const body={user_id:uid,language};
    if(sqlPending){ if(theme!=='auto')body.theme_mode=theme; } // 未貼 SQL：check 只收 light/dark，auto 不硬送
    else { body.theme_mode=theme; body.settings={ui:{theme,language}}; }
    return body;
  }
  /* 關注：明確登入聯集（本機獨有上傳），session 恢復雲端為準（免別台取消的復活） */
  function pcFollowsDecision(cloud,local,mode){
    const valid=new Set(PC_ARTISTS.map(a=>a.id));
    const c=[...new Set((cloud||[]).filter(x=>valid.has(x)))];
    const l=[...new Set((local||[]).filter(x=>valid.has(x)))];
    if(mode!=='merge')return {use:c,upload:[]};
    return {use:[...new Set([...c,...l])],upload:l.filter(x=>!c.includes(x))};
  }
  // PROFILE-CLOUD-LOGIC-END

  const t=k=>window.ChasingLocale?.t(k)??k;
  const esc=s=>window.escapeHtml(String(s??''));
  const cloud=()=>window.ChasingCloud;
  const session=()=>cloud()?.session?.()||null;
  const get=(k,d='')=>{ try{ return localStorage.getItem(k)??d; }catch(_){ return d; } };
  const set=(k,v)=>{ try{ localStorage.setItem(k,v); return true; }catch(_){ return false; } };
  let sqlPending=false, applying=false, syncing=false, ready=false, lastAvatarUrl=''; // ready：首次拉雲端前絕不推，免本機舊值洗雲端
  const localTheme=()=>PC_THEMES.includes(get('chasing-theme'))?get('chasing-theme'):'auto';
  const localLang=()=>window.ChasingLocale?.language||'zh-Hant';
  const localFollows=()=>{ try{ const v=JSON.parse(get('chasing-follows-v1','[]')); return Array.isArray(v)?v:[]; }catch(_){ return []; } };
  function status(msg){ const e=document.getElementById('uiV2ProfileState'); if(e)e.textContent=msg; }
  function pendingNote(){ return t('設定還差管理員貼一段 SQL 才能跨裝置；這台裝置照常可用。'); }

  function showProfile(){
    const ni=document.getElementById('nicknameInput');
    if(ni){ const n=get('chasing-nickname'); ni.value=n==='No.1'?'':n; }
    const av=get('chasing-avatar'), pa=document.getElementById('profileAvatar');
    if(pa){
      if(av){ pa.style.backgroundImage='url("'+av.replace(/"/g,'%22')+'")'; pa.style.backgroundSize='cover';
        pa.style.backgroundPosition='center'; pa.textContent=''; }
      else { pa.style.backgroundImage=''; pa.textContent='CH'; }
    }
    renderFollows(); renderSyncNote();
  }
  function renderSyncNote(){
    const e=document.getElementById('profileCloudNote'); if(!e)return;
    e.textContent=!session()?t('未登入：先存這台裝置，登入後自動同步到雲端，換裝置也在。')
      :sqlPending?pendingNote()
      :t('已登入：暱稱、頭像、主題、語言、關注都同步雲端，換裝置登入就回來。');
  }

  /* ---------- 關注藝人（設定頁真開關；只存偏好，不藏行程） ---------- */
  function renderFollows(){
    const host=document.getElementById('profileFollows'); if(!host)return;
    const on=new Set(localFollows());
    host.innerHTML=PC_ARTISTS.map(a=>`<div class="row"><div class="lbl"><b>${esc(a.name)}</b></div>
      <button type="button" class="switch${on.has(a.id)?' on':''}" data-follow-artist="${a.id}"
       aria-pressed="${on.has(a.id)}" aria-label="${esc(a.name)}"></button></div>`).join('');
  }
  async function toggleFollow(id){
    const before=localFollows(), had=before.includes(id);
    const next=had?before.filter(x=>x!==id):[...before,id];
    set('chasing-follows-v1',JSON.stringify(next)); renderFollows();
    if(!session()){ status(t('已存這台裝置，登入後同步雲端。')); return; }
    try{
      if(had)await cloud().authed('/rest/v1/user_follows?user_id=eq.'+encodeURIComponent(session().user.id)
        +'&star_id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Prefer:'return=minimal'}});
      else await cloud().authed('/rest/v1/user_follows?on_conflict=user_id,star_id',{method:'POST',
        headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
        body:[{user_id:session().user.id,star_id:id}]});
      status(t('已同步到雲端。'));
    }catch(e){
      set('chasing-follows-v1',JSON.stringify(before)); renderFollows(); // 回滾，不假成功
      status(t('關注未能寫入雲端，已還原。')+(e.server?'（'+e.server+'）':''));
    }
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest?.('[data-follow-artist]');
    if(b)toggleFollow(b.dataset.followArtist);
  });

  /* ---------- 雲端讀寫 ---------- */
  async function patchOrInsert(table,uid,body){
    const rows=await cloud().authed('/rest/v1/'+table+'?user_id=eq.'+encodeURIComponent(uid),
      {method:'PATCH',headers:{Prefer:'return=representation'},body});
    if(Array.isArray(rows)&&rows.length)return rows[0];
    const made=await cloud().authed('/rest/v1/'+table,{method:'POST',
      headers:{Prefer:'return=representation'},body:{user_id:uid,...body}});
    if(!Array.isArray(made)||!made.length)throw new Error('empty write');
    return made[0];
  }
  async function pushPrefs(){
    if(!session()||applying)return false;
    const body=pcPrefsBody(session().user.id,localTheme(),localLang(),sqlPending);
    const {user_id:_u,...rest}=body;
    await patchOrInsert('user_preferences',session().user.id,rest);
    return true;
  }
  async function pushPrefsQuiet(){
    if(!ready||syncing)return;
    try{ if(await pushPrefs())status(sqlPending?pendingNote():t('已同步到雲端。')); }
    catch(e){ status(t('設定未能寫入雲端，這台裝置仍可用。')+(e.server?'（'+e.server+'）':'')); }
  }

  async function syncProfile(mode){
    if(!session()||syncing)return;
    syncing=true;
    const uid=session().user.id;
    try{
      // 1) 暱稱/頭像
      const rows=await cloud().authed('/rest/v1/profiles?select=user_id,nickname,avatar_path&user_id=eq.'+encodeURIComponent(uid));
      const row=Array.isArray(rows)?rows[0]:null;
      const nick=pcNicknameDecision(row?.nickname,get('chasing-nickname')||get('chasing-fanhub-nickname'));
      set('chasing-nickname',nick.use);
      const cloudAvatar=pcAvatarUrl(cloud().url,row?.avatar_path);
      let avatarPatch=null;
      if(cloudAvatar){ set('chasing-avatar',cloudAvatar); lastAvatarUrl=cloudAvatar; }
      else if(get('chasing-avatar').startsWith('data:image/')){
        try{ // 本機舊頭像（data URL）壓縮上傳一次，之後換裝置也有
          const blob=await compress(await (await fetch(get('chasing-avatar'))).blob());
          const up=await cloud().uploadAvatar(blob);
          avatarPatch=up.path; set('chasing-avatar',up.url); lastAvatarUrl=up.url;
        }catch(_){ /* 上傳失敗本機照顯示，下面狀態會明示未全同步 */ avatarPatch='FAILED'; }
      } else lastAvatarUrl=pcSafeAvatarUrl(get('chasing-avatar'),cloud().url);
      if(nick.upload||(avatarPatch&&avatarPatch!=='FAILED')||!row){
        const body={nickname:nick.use};
        if(avatarPatch&&avatarPatch!=='FAILED')body.avatar_path=avatarPatch;
        await patchOrInsert('profiles',uid,body);
      }
      // 2) 設定（settings 欄未貼 SQL → 400，降級）
      let prefs=null;
      try{
        const r=await cloud().authed('/rest/v1/user_preferences?select=theme_mode,language,settings&user_id=eq.'+encodeURIComponent(uid));
        prefs=Array.isArray(r)?r[0]:null; sqlPending=false;
      }catch(e){
        if(e.status!==400&&String(e.code)!=='42703')throw e;
        sqlPending=true;
        const r=await cloud().authed('/rest/v1/user_preferences?select=theme_mode,language&user_id=eq.'+encodeURIComponent(uid));
        prefs=Array.isArray(r)?r[0]:null;
      }
      const d=pcPrefsDecision(prefs,{theme:localTheme(),language:localLang()},sqlPending);
      if(d.source==='cloud'){
        applying=true;
        try{
          if(typeof window.applyTheme==='function')window.applyTheme(d.theme);
          window.ChasingLocale?.setLanguage?.(d.language);
        }finally{ applying=false; }
      }else await pushPrefs();
      // 3) 關注
      const fr=await cloud().authed('/rest/v1/user_follows?select=star_id&user_id=eq.'+encodeURIComponent(uid));
      const fd=pcFollowsDecision((Array.isArray(fr)?fr:[]).map(x=>x.star_id),localFollows(),mode);
      if(fd.upload.length)await cloud().authed('/rest/v1/user_follows?on_conflict=user_id,star_id',
        {method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
         body:fd.upload.map(star_id=>({user_id:uid,star_id}))});
      set('chasing-follows-v1',JSON.stringify(fd.use));
      showProfile();
      status(sqlPending?pendingNote()
        :avatarPatch==='FAILED'?t('頭像未能上傳雲端，這台裝置仍可用；其他資料已同步。')
        :t('個人資料已同步到雲端。'));
    }catch(e){
      showProfile(); // 本機照用，不擋登入收藏
      status(t('個人資料未能同步雲端，這台裝置仍可用。管理員可能還需貼一段 SQL。')
        +(e.server?'（'+e.server+'）':''));
    }finally{ syncing=false; ready=true; }
  }

  /* ---------- 頭像壓縮（avatars 上限 512KB） ---------- */
  async function compress(file){
    const bmp=await createImageBitmap(file);
    const scale=Math.min(1,512/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(bmp.width*scale)); c.height=Math.max(1,Math.round(bmp.height*scale));
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    for(const q of [0.85,0.7,0.55,0.4,0.3]){
      const b=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
      if(b&&b.size<=512*1024)return b;
    }
    throw new Error('too big');
  }

  /* ---------- 接管暱稱/頭像/主題/語言變更 ---------- */
  window.saveNickname=async function(v){
    const name=pcNick(typeof v==='string'?v:'');
    set('chasing-nickname',name); set('chasing-fanhub-nickname',name);
    showProfile();
    if(!session()){ status(t('已存這台裝置，登入後同步雲端。')); return; }
    try{ await patchOrInsert('profiles',session().user.id,{nickname:name}); status(t('暱稱已同步到雲端。')); }
    catch(e){ status(t('暱稱未能寫入雲端，這台裝置仍可用。管理員可能還需貼一段 SQL。')+(e.server?'（'+e.server+'）':'')); }
  };
  window.changeAvatar=async function(input){
    const f=input.files?.[0]; if(!f)return;
    input.value='';
    if(!/^image\/(jpeg|png|webp|gif)$/.test(f.type)||f.size<1||f.size>10*1024*1024){
      status(t('請選擇 JPG、PNG、WebP 或 GIF 圖片')); return;
    }
    let blob;
    try{ blob=await compress(f); }catch(_){ status(t('無法讀取這張圖片')); return; }
    if(!session()){
      const r=new FileReader();
      r.onload=()=>{ if(set('chasing-avatar',r.result)){ showProfile(); status(t('已存這台裝置，登入後同步雲端。')); }
        else status(t('頭像未儲存，請選擇較小的圖片')); };
      r.readAsDataURL(blob); return;
    }
    try{
      const up=await cloud().uploadAvatar(blob);
      await patchOrInsert('profiles',session().user.id,{avatar_path:up.path});
      set('chasing-avatar',up.url); lastAvatarUrl=up.url; showProfile();
      status(t('頭像已同步到雲端。'));
    }catch(e){ status(t('頭像未能上傳雲端，沒有假裝成功。管理員可能還需貼一段 SQL。')+(e.server?'（'+e.server+'）':'')); }
  };
  const origApplyTheme=window.applyTheme;
  if(typeof origApplyTheme==='function'){
    window.applyTheme=function(mode){
      const out=origApplyTheme.apply(this,arguments);
      if(session()&&!applying)pushPrefsQuiet();
      return out;
    };
  }
  window.addEventListener('chasing-language-change',()=>{ if(session()&&!applying)pushPrefsQuiet(); renderSyncNote(); });
  window.addEventListener('chasing-auth-change',e=>{
    if(e.detail?.mode==='out'){ ready=false; showProfile(); status(t('已登出。個人資料仍顯示在這台裝置；雲端資料沒有刪，重新登入就同步。')); return; }
    syncProfile(e.detail?.mode||'cloud');
  });
  window.ChasingProfileCloud={
    nickname:()=>{ const n=get('chasing-nickname'); const f=get('chasing-fanhub-nickname'); return (n&&n!=='No.1'?n:(f&&f!=='No.1'?f:'')); },
    avatarUrl:()=>pcSafeAvatarUrl(lastAvatarUrl||get('chasing-avatar'),cloud()?.url||''),
    sync:syncProfile,show:showProfile,_test:{get sqlPending(){return sqlPending;}}};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',showProfile);
  else showProfile();
})();
