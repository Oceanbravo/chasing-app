// D01 共享設備跨帳號收藏污染：行為測試（Mock fetch/localStorage/DOM，真帳號 NOT RUN）。
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../assets/cloud-favorites.js',import.meta.url),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;if(!c){f++;console.log('FAIL',name,x);}};
const tick=()=>new Promise(r=>setTimeout(r,20));

function makeEnv({confirmAnswer=false,cloud={},preset={}}={}){
  const store=new Map(Object.entries(preset));
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,
    setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  const calls=[];
  const fetch=async(url,opts={})=>{
    calls.push({url,method:opts.method||'GET',body:opts.body?JSON.parse(opts.body):null});
    const json=(data,status=200)=>({ok:status<300,status,text:async()=>JSON.stringify(data)});
    if(url.includes('grant_type=password')){
      const email=JSON.parse(opts.body).email, uid=email.split('@')[0];
      return json({access_token:'tok-'+uid,refresh_token:'ref-'+uid,expires_in:3600,user:{id:uid,email}});
    }
    if(url.includes('/auth/v1/logout'))return json({});
    if(url.includes('/rest/v1/user_favorites')){
      const uid=decodeURIComponent(url.match(/user_id=eq\.([^&]+)/)?.[1]||'');
      if((opts.method||'GET')==='GET')return json((cloud[uid]||[]).map(event_id=>({event_id})));
      if(opts.method==='POST'){ for(const r of JSON.parse(opts.body))
        cloud[r.user_id]=[...new Set([...(cloud[r.user_id]||[]),r.event_id])]; return json(null,201); }
      if(opts.method==='DELETE'){ const id=decodeURIComponent(url.match(/event_id=eq\.([^&]+)/)[1]);
        cloud[uid]=(cloud[uid]||[]).filter(x=>x!==id); return json(null,204); }
    }
    return json({},404);
  };
  const sandbox={console,setTimeout,clearTimeout,AbortController,URLSearchParams,
    CustomEvent:class{constructor(ty,o){this.type=ty;this.detail=o?.detail;}},
    localStorage,fetch,location:{origin:'https://x.test',pathname:'/',hash:'',search:'',assign(){}},
    history:{replaceState(){}},crypto:{randomUUID:()=>'u1'},
    document:{readyState:'complete',addEventListener(){},getElementById:()=>null,
      querySelector:()=>null,querySelectorAll:()=>[],
      createElement:()=>({addEventListener(){},classList:{add(){},remove(){}}})},
    savedKey:'chasing-local-favorites-v1:guest',saved:new Map(),
    readSaved(key=sandbox.savedKey){ const e=JSON.parse(localStorage.getItem(key)||'[]');
      return new Map(e.map(x=>[typeof x==='string'?x:x.id,null])); },
    renderEvents(){},escapeHtml:s=>s,toast(){},ChasingDatabase:{events:[{id:'e1'}]},
    toggleSaved(id){ const m=sandbox.readSaved(); m.has(id)?m.delete(id):m.set(id,null);
      localStorage.setItem(sandbox.savedKey,JSON.stringify([...m.keys()])); sandbox.saved=m; }};
  sandbox.window=sandbox; sandbox.window.confirm=()=>confirmAnswer;
  sandbox.window.dispatchEvent=()=>true; sandbox.window.ChasingLocale={t:k=>k};
  sandbox.document.body={style:{setProperty(){}}};
  sandbox.document.documentElement={append(){}};
  vm.createContext(sandbox); vm.runInContext(src,sandbox);
  return {sandbox,store,calls,cloud,api:sandbox.window.ChasingCloud._test,
    savedIds:()=>JSON.parse(store.get(sandbox.savedKey)||'[]'),
    bucket:o=>JSON.parse(store.get('chasing-local-favorites-v1:'+o)||'null')};
}

// 1 原 D01：A 登入收藏登出 → B 登入不得讀/傳 A（confirm=false）
{
  const env=makeEnv({cloud:{A:[],B:['b-cloud']}}); await tick();
  await env.api.signIn('A@x.test','pw');
  env.sandbox.window.toggleSaved('a-secret'); await tick();
  t('A cloud has a-secret', env.cloud.A.includes('a-secret'));
  await env.api.signOut(); await tick();
  t('after A signout screen=guest(empty)', env.savedIds().length===0, env.savedIds());
  t('A bucket retained', JSON.stringify(env.bucket('user:A'))===JSON.stringify(['a-secret']));
  await env.api.signIn('B@x.test','pw'); await tick();
  t('B screen only b-cloud', JSON.stringify(env.savedIds())===JSON.stringify(['b-cloud']), env.savedIds());
  t('B cloud not polluted', !env.cloud.B.includes('a-secret'), env.cloud.B);
  const bPosts=env.calls.filter(c=>c.method==='POST'&&Array.isArray(c.body)&&c.body.some(r=>r.user_id==='B'));
  t('no POST uploading a-secret to B', !bPosts.some(c=>c.body.some(r=>r.event_id==='a-secret')));
}
// 2 訪客獨立暫存 + 拒絕匯入不上传、訪客桶保留
{
  const env=makeEnv({cloud:{B:[]}}); await tick();
  env.sandbox.window.toggleSaved('g1'); await tick();
  t('guest bucket has g1', JSON.stringify(env.bucket('guest'))===JSON.stringify(['g1']));
  await env.api.signIn('B@x.test','pw'); await tick();
  t('declined import: B cloud empty', env.cloud.B.length===0);
  t('declined import: guest bucket kept', JSON.stringify(env.bucket('guest'))===JSON.stringify(['g1']));
  await env.api.signOut(); await tick();
  t('signout back to guest g1', JSON.stringify(env.savedIds())===JSON.stringify(['g1']));
}
// 3 同意匯入才上傳且清訪客桶
{
  const env=makeEnv({confirmAnswer:true,cloud:{B:['b1']}}); await tick();
  env.sandbox.window.toggleSaved('g1'); await tick();
  await env.api.signIn('B@x.test','pw'); await tick();
  t('consented import uploaded', env.cloud.B.includes('g1')&&env.cloud.B.includes('b1'));
  t('guest bucket cleared after import', JSON.stringify(env.bucket('guest'))===JSON.stringify([]));
}
// 4 session 恢復（刷新）：只載入該帳號桶，雲端為準
{
  const preset={'chasing-local-favorites-v1:guest':JSON.stringify(['g1']),
    'chasing-local-favorites-v1:user:A':JSON.stringify(['a-old']),
    'chasing-local-favorites-v1':JSON.stringify(['g1']),
    'chasing-cloud-session-v1':JSON.stringify({access_token:'tok-A',refresh_token:'ref-A',
      expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'A',email:'A@x.test'}})};
  const env=makeEnv({cloud:{A:['a-cloud']},preset}); await tick(); await tick();
  t('restore shows A cloud only', JSON.stringify(env.savedIds())===JSON.stringify(['a-cloud']),env.savedIds());
  t('restore does not upload guest', !env.cloud.A.includes('g1'));
}
// 5 逆序：A 同步中登出→B 登入，舊同步不得寫回
{
  const env=makeEnv({cloud:{A:['a1'],B:['b1']}}); await tick();
  await env.api.signIn('A@x.test','pw');
  const p=env.api.syncFavorites('cloud');
  await env.api.signOut();
  await env.api.signIn('B@x.test','pw'); await p; await tick();
  t('reverse order ends on B', JSON.stringify(env.savedIds())===JSON.stringify(['b1']),env.savedIds());
  t('reverse order B cloud clean', JSON.stringify(env.cloud.B)===JSON.stringify(['b1']));
}
// 6 並行 toggle：串行佇列，兩筆都落雲端且歸 A
{
  const env=makeEnv({cloud:{A:[]}}); await tick();
  await env.api.signIn('A@x.test','pw');
  env.sandbox.window.toggleSaved('x1'); env.sandbox.window.toggleSaved('x2'); await tick(); await tick();
  t('parallel toggles both in A cloud', env.cloud.A.includes('x1')&&env.cloud.A.includes('x2'),env.cloud.A);
}
// Reload with A's working copy must never replace the guest bucket.
{
  const a=makeEnv({cloud:{A:['private']}});
  await tick();
  a.sandbox.toggleSaved('guest-only');
  await a.api.signIn('A@x.test','pw');
  const b=makeEnv({preset:Object.fromEntries(a.store),cloud:a.cloud});
  await tick();
  await b.api.signOut();
  t('reload then logout preserves guest', JSON.stringify(b.savedIds())==='["guest-only"]',b.savedIds());
}
{
  const e=makeEnv({cloud:{A:[],B:[]}});
  await tick();
  await e.api.signIn('A@x.test','pw');
  const p=e.api.syncFavorites('merge',['guest-consent-A']);
  await e.api.signOut();
  await e.api.signIn('B@x.test','pw');
  await p;
  t('expired queued import cancelled', !e.cloud.A.length&&!e.cloud.B.length);
}
// Synthetic sibling writes shared storage before this tab receives any event.
const sessionKey='chasing-cloud-session-v1';
function sibling(e,uid){
  const s={access_token:'tok-'+uid,refresh_token:'ref-'+uid,user:{id:uid}};
  e.store.set(sessionKey,JSON.stringify(s));
}
function mockLock(e){
  const doc=e.sandbox.document;
  doc.body={style:{setProperty(){}}};
  doc.documentElement={append(el){doc.reload=el;}};
}
{
  const e=makeEnv({cloud:{A:['a1'],B:['b1']}});
  mockLock(e); await tick(); await e.api.signIn('A@x.test','pw');
  const pending=e.api.syncFavorites('merge',['queued']);
  sibling(e,'B');
  const before=[...e.store],count=e.calls.length;
  e.sandbox.toggleSaved('late');
  await pending;
  await e.api.signOut();
  t('stale tab locks before storage event',!e.api.session&&!e.sandbox.saved.size&&e.sandbox.document.body.inert);
  t('stale toggle, queued upload and logout do not change B or any bucket',JSON.stringify(before)===JSON.stringify([...e.store])&&count===e.calls.length);
}
{
  const e=makeEnv({cloud:{A:[]}});
  mockLock(e);await tick();
  const pending=e.api.signIn('A@x.test','pw').catch(()=>false);
  await e.api.signOut();await pending;
  t('logout wins against delayed local login',!e.api.session&&!e.store.has(sessionKey));
  await e.api.signIn('A@x.test','pw');
  e.store.set(sessionKey,JSON.stringify({...e.api.session,access_token:'rotated'}));
  e.sandbox.toggleSaved('ok');await tick();
  t('same uid token rotation stays usable',e.api.session?.access_token==='rotated'&&e.cloud.A.includes('ok'));
  e.store.set(sessionKey+':epoch','another-login');
  e.sandbox.toggleSaved('blocked');await tick();
  t('missed logout and relogin to same uid invalidates old epoch',!e.api.session&&!e.cloud.A.includes('blocked'));
}
// Logout must tolerate a failed marker or deletion independently.
for(const fault of ['epoch','remove','bothSessionOps']){
  const a=makeEnv({cloud:{A:['private']}});mockLock(a);await tick();
  await a.api.signIn('A@x.test','pw');
  const storage=a.sandbox.localStorage, write=storage.setItem;
  storage.setItem=(key,value)=>{
    if((fault==='epoch'&&key===sessionKey+':epoch')||
       (fault==='bothSessionOps'&&key===sessionKey))throw Error('blocked');
    write(key,value);
  };
  if(fault!=='epoch')storage.removeItem=()=>{throw Error('blocked');};
  await a.api.signOut().catch(()=>{});
  const b=makeEnv({preset:Object.fromEntries(a.store),cloud:a.cloud});
  await tick();
  t(fault+' cannot restore on reload',!b.api.session&&!b.sandbox.saved.has('private')&&!b.calls.length);
  if(fault==='bothSessionOps'){
    t('marker blocks residual credentials',a.store.has(sessionKey)&&b.sandbox.document.body.inert);
  }else{
    t(fault+' still attempts logout',a.calls.some(c=>c.url.endsWith('/logout')));
  }
}
{
  const a=makeEnv({cloud:{A:['private']}});await tick();
  await a.api.signIn('A@x.test','pw');
  const original=a.sandbox.fetch;
  let resume;
  a.sandbox.fetch=async(url,opts)=>{
    const denied={ok:false,status:401,text:async()=>'{}'};
    if(url.includes('grant_type=refresh_token'))return new Promise(resolve=>{resume=()=>resolve(denied);});
    if(opts.headers.Authorization==='Bearer tok-A')return denied;
    return original(url,opts);
  };
  const pending=a.api.syncFavorites('cloud');await tick();
  a.store.set(sessionKey,JSON.stringify({...a.api.session,access_token:'rotated',refresh_token:'next'}));
  resume();await pending;
  a.sandbox.toggleSaved('after');await tick();
  t('old refresh failure preserves rotated session and owner',
    a.api.session?.access_token==='rotated'&&a.cloud.A.includes('after')&&!a.bucket('guest').length);
}
// A retry can use a newer token than the sync that started it.
for(const rotateAgain of [false,true]){
  const a=makeEnv({cloud:{A:['private']}});await tick();
  await a.api.signIn('A@x.test','pw');
  const sent=[];
  let resume;
  a.sandbox.fetch=async(url,opts)=>{
    const denied={ok:false,status:401,text:async()=>'{}'};
    if(url.includes('grant_type=refresh_token'))return {ok:true,status:200,text:async()=>
      JSON.stringify({user:{id:'A'},access_token:'second',refresh_token:'next',expires_in:3600})};
    sent.push(opts.headers.Authorization);
    if(sent.length===1)return denied;
    return new Promise(resolve=>{resume=()=>resolve(denied);});
  };
  const pending=a.api.syncFavorites('cloud');await tick();
  if(rotateAgain)a.store.set(sessionKey,JSON.stringify({...a.api.session,access_token:'third',refresh_token:'newest'}));
  resume();
  const ok=await pending;
  t('one retry uses refreshed bearer',!ok&&sent.join(',')==='Bearer tok-A,Bearer second');
  if(rotateAgain)t('delayed retry 401 cannot clear third credentials',
    a.api.session?.access_token==='third'&&a.sandbox.saved.has('private')&&a.api.activeOwner==='A');
  else t('current retry 401 clears session and masks private favorites',
    !a.api.session&&!a.store.has(sessionKey)&&a.api.activeOwner==='guest'&&!a.sandbox.saved.size);
  t('failed retry preserves both buckets',!a.bucket('guest').length&&a.bucket('user:A')[0]==='private');
}
// The sequence is the contract: R = refresh, G = favorites GET, digit = version.
// The initial session is close to expiry. Simulate a sibling during refresh #2.
for(const [scenario,sequence,expected] of [
  ['deny-first','R1','guest'],
  ['deny-second','R1 G2 R2','guest'],
  ['deny-third-read','R1 G2 R2 G3','guest'],
  ['third-wins','R1 G2 R2 G3','A'],
  ['switch','R1 G2 R2',null],
  ['new-epoch','R1 G2 R2',null],
  ['unavailable','R1 G2 R2','A']
]){
  const a=makeEnv({cloud:{A:['private']}}); await tick();
  await a.api.signIn('A@x.test','pw');
  const version=n=>({...a.api.session,access_token:'access'+n,refresh_token:'refresh'+n,
    expires_at:Math.floor(Date.now()/1000)+(n===1?30:300)});
  a.store.set(sessionKey,JSON.stringify(version(1)));
  const trace=[];
  a.sandbox.fetch=async(url,opts)=>{
    const refresh=url.includes('grant_type=refresh_token');
    const v=(refresh?JSON.parse(opts.body).refresh_token:opts.headers.Authorization).slice(-1);
    trace.push((refresh?'R':'G')+v);
    const reply=(status,data={})=>({status,ok:status===200,text:async()=>JSON.stringify(data)});
    if(!refresh)return scenario==='third-wins'&&v==='3'?reply(200,[{event_id:'private'}]):reply(401);
    if(v==='1')return scenario==='deny-first'?reply(401):reply(200,version(2));
    if(scenario==='deny-third-read')return reply(200,version(3));
    if(scenario==='third-wins')a.store.set(sessionKey,JSON.stringify(version(3)));
    if(scenario==='switch')sibling(a,'B');
    if(scenario==='new-epoch')a.store.set(sessionKey+':epoch','replacement');
    return reply(scenario==='unavailable'?503:401);
  };
  const ok=await a.api.syncFavorites('cloud');
  const disk=JSON.parse(a.store.get(sessionKey)||'null');
  t(scenario+' attempt order',trace.join(' ')===sequence&&ok===(scenario==='third-wins'),trace);
  t(scenario+' ownership',a.api.activeOwner===expected&&
    (expected==='guest'?!disk&&!a.sandbox.saved.size:
      expected===null?disk?.user.id===(scenario==='switch'?'B':'A')&&!a.sandbox.saved.size:
      disk?.access_token===(scenario==='third-wins'?'access3':'access2')&&a.sandbox.saved.has('private')));
  t(scenario+' buckets unchanged',!a.bucket('guest').length&&a.bucket('user:A').join()==='private');
}
// A remote error payload cannot assert local expiry. Replay the actual attempt
// sequence, including a concurrent same-owner rotation before a failed refresh.
for(const [name,sequence,status,expected] of [
  ['GET 503','G1',503,1],
  ['GET 403','G1',403,1],
  ['GET network','G1',0,1],
  ['proactive 500','R1',500,1],
  ['reactive 503','G1 R1',503,1],
  ['second refresh 503','R1 G2 R2',503,2],
  ['retry 503','G1 R1 G2',503,2],
  ['third GET 599','R1 G2 R2 G3',599,3],
  ['late 503','G1 R1 G3',503,3],
  ['local expiry','',null,0],
  ['wrong refresh owner','R1',200,0],
  ['actual refresh denial','R1',401,0],
  ['actual retry denial','G1 R1 G2',401,0]
]){
  const a=makeEnv({cloud:{A:['private']}});await tick();
  await a.api.signIn('A@x.test','pw');
  const version=i=>({user:{id:'A'},access_token:'access'+i,refresh_token:'refresh'+i,
    expires_at:Math.floor(Date.now()/1000)+900});
  const first=version(1);
  if(sequence.startsWith('R')||status===null)first.expires_at=1;
  if(status===null)first.refresh_token='';
  a.store.set(sessionKey,JSON.stringify(first));
  const sent=[];
  a.sandbox.fetch=async(url,opts)=>{
    const refresh=url.includes('grant_type=refresh_token');
    const v=Number((refresh?JSON.parse(opts.body).refresh_token:opts.headers.Authorization).slice(-1));
    sent.push((refresh?'R':'G')+v);
    const reply=(code,data)=>({ok:code===200,status:code,text:async()=>JSON.stringify(data)});
    const expired={code:'session_expired',error_code:'session_expired',error:'session_expired'};
    if(name==='late 503'&&refresh){
      a.store.set(sessionKey,JSON.stringify(version(3)));
      return reply(503,expired);
    }
    if(sent.join(' ')!==sequence)return refresh?reply(200,version(v+1)):reply(401,{});
    if(!status)throw Object.assign(Error('offline'),{status:401,code:'session_expired'});
    if(name==='late 503')return reply(200,[{event_id:'private'}]);
    if(status===200)return reply(200,{...version(2),user:{id:'B'}});
    return reply(status,status===401?{code:'unavailable'}:
      {[status===500?'error_code':status===599?'error':'code']:'session_expired'});
  };
  const ok=await a.api.syncFavorites('cloud');
  const disk=JSON.parse(a.store.get(sessionKey)||'null');
  t(name+' order and result',sent.join(' ')===sequence&&ok===(name==='late 503'),sent);
  t(name+' identity and selection',expected?
    a.api.activeOwner==='A'&&disk?.access_token==='access'+expected&&a.sandbox.saved.has('private'):
    a.api.activeOwner==='guest'&&!disk&&!a.sandbox.saved.size);
  t(name+' preserves buckets',a.bucket('user:A').join()==='private'&&!a.bucket('guest').length);
}
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
