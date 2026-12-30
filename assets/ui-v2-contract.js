/* CHASING UI V2 — presentation contract only; no storage or service clients. */
(function(root){
  'use strict';
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
  const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
  const text=(s,n=300)=>typeof s==='string'?s.trim().slice(0,n):'';
  const id=s=>typeof s==='string'&&s.length<=160&&/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(s)?s:'';
  const ids=(v,max=128)=>Array.isArray(v)?[...new Set(v.slice(0,max).map(id).filter(Boolean))]:[];
  const iso=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))?v:'';
  const SAFE_ACTIONS={
    account:['login','register','recover','manageAccount','editProfile','retrySync','setFollow','setReminder'],
    catalog:[]
  };
  function account(raw){
    const auth=['signed-out','signed-in','checking'].includes(raw?.auth)?raw.auth:'unavailable';
    const sync=['idle','syncing','synced','failed','offline'].includes(raw?.sync)?raw.sync:'idle';
    return {auth, sync:auth==='signed-in'?sync:'idle',
      lastSyncedAt:auth==='signed-in'&&sync==='synced'?iso(raw.lastSyncedAt):'',
      followedArtistIds:auth==='signed-in'?ids(raw.followedArtistIds):[],
      reminderEventIds:auth==='signed-in'?ids(raw.reminderEventIds):[],
      reminderSessionIds:auth==='signed-in'&&Array.isArray(raw.reminderSessionIds)?
        raw.reminderSessionIds.slice(0,128).filter(x=>obj(x)&&id(x.eventId)&&id(x.sessionId)).map(x=>({eventId:x.eventId,sessionId:x.sessionId})):[]};
  }
  function catalog(raw){
    const artists=new Map(), events=new Map();
    for(const a of (Array.isArray(raw?.artists)?raw.artists.slice(0,128):[])){
      if(!obj(a)||!id(a.id)||!text(a.name,90)||artists.has(a.id))continue;
      const members=(Array.isArray(a.members)?a.members.slice(0,40):[])
        .map(m=>({name:text(m?.name,90),nameZhHant:text(m?.nameZhHant,90)})).filter(m=>m.name);
      artists.set(a.id,{id:a.id,name:text(a.name,90),aliases:(Array.isArray(a.aliases)?a.aliases.slice(0,24):[]).map(x=>text(x,90)).filter(Boolean),members});
    }
    for(const e of (Array.isArray(raw?.events)?raw.events:[])){
      if(!obj(e)||!id(e.eventId)||events.has(e.eventId))continue;
      const seen=new Set();
      const sessions=(Array.isArray(e.sessions)?e.sessions.slice(0,64):[]).filter(s=>{
        if(!obj(s)||!id(s.id)||!text(s.label,150)||seen.has(s.id))return false;
        seen.add(s.id);return true;
      }).map(s=>({...(s.reminderReview===true?{reminderReview:true}:{}),...(s.reminderContinuityRequired===true?{reminderContinuityRequired:true}:{}),id:s.id,label:text(s.label,150),timeLabel:text(s.timeLabel,150),note:text(s.note,2000),startTime:text(s.startTime,5)||null,timezone:text(s.timezone,100)||null,artistIds:ids(s.artistIds).filter(x=>artists.has(x))}));
      const n=e.change;
      const change=obj(n)&&id(n.id)&&['cancelled','postponed','updated'].includes(n.kind)&&text(n.summary)?
        {id:n.id,kind:n.kind,summary:text(n.summary)}:null;
      events.set(e.eventId,{artistIds:ids(e.artistIds).filter(x=>artists.has(x)),sessions,change});
    }
    return {artists,events};
  }
  const providers=new Map(), listeners=new Set();
  function emit(){for(const cb of [...listeners]){try{cb();}catch(e){root.console?.error?.('CHASING UI V2 listener failed',e);}}}
  function normalize(kind,input){return kind==='account'?account(input):catalog(input);}
  function attach(kind,provider){
    if(!own(SAFE_ACTIONS,kind)||!obj(provider)||provider.version!==1||providers.has(kind))throw TypeError('Invalid or duplicate CHASING UI provider');
    const actions={};
    for(const action of SAFE_ACTIONS[kind])if(own(provider.actions,action)&&typeof provider.actions[action]==='function')actions[action]=provider.actions[action].bind(provider.actions);
    // Normalize on publication so mutable inputs or late async promises cannot silently change the view.
    const row={actions,value:null,generation:0,sessionScope:undefined};providers.set(kind,row);
    return Object.freeze({
      publish(value){
        if(providers.get(kind)!==row)return false;
        const next=normalize(kind,value);
        if(kind==='account'){
          // Owners can rotate an opaque, in-memory scope even for a signed-in → signed-in switch.
          const scope=next.auth==='signed-in'&&typeof value?.sessionScope==='symbol'?value.sessionScope:undefined;
          if(row.value?.auth!==next.auth||row.sessionScope!==scope)row.generation++;
          row.sessionScope=scope;
        }
        row.value=next;emit();return true;
      },
      detach(){if(providers.get(kind)===row){providers.delete(kind);emit();}}
    });
  }
  function read(){
    const a=providers.get('account')?.value,b=providers.get('catalog')?.value;
    return {account:a?account(a):account(null),catalog:b?{
      artists:new Map([...b.artists].map(([k,v])=>[k,{...v,aliases:[...v.aliases],members:v.members.map(m=>({...m}))}])),
      events:new Map([...b.events].map(([k,v])=>[k,{artistIds:[...v.artistIds],sessions:v.sessions.map(s=>({...s,artistIds:[...s.artistIds]})),change:v.change?{...v.change}:null}]))
    }:catalog(null)};
  }
  function hasAction(n){return typeof providers.get('account')?.actions[n]==='function';}
  function run(n,p){
    if(!SAFE_ACTIONS.account.includes(n)||!hasAction(n))return Promise.reject(new Error('Unavailable'));
    const owner=providers.get('account'), generation=owner.generation;
    const guest=['login','register','recover'].includes(n);
    const expectedAuth=guest?'signed-out':'signed-in';
    const payload=n==='setFollow'?{artistId:p?.artistId,enabled:p?.enabled}:n==='setReminder'?
      {eventId:p?.eventId,enabled:p?.enabled,...(p?.sessionId!==undefined?{sessionId:p.sessionId}:{})}:undefined;
    function check(){
      if(providers.get('account')!==owner||owner.generation!==generation||owner.value?.auth!==expectedAuth||
        root.navigator?.onLine===false||(n==='retrySync'&&owner.value.sync!=='failed'))throw new Error('Unavailable');
      const c=providers.get('catalog')?.value;
      if(n==='setFollow'&&(!id(payload.artistId)||!c?.artists.has(payload.artistId)||typeof payload.enabled!=='boolean'))throw new Error('Invalid artist');
      if(n==='setReminder'){
        const ev=c?.events.get(payload.eventId);
        if(!id(payload.eventId)||!ev||ev.change?.kind==='cancelled'||typeof payload.enabled!=='boolean')throw new Error('Invalid reminder');
        if(payload.sessionId!==undefined){
          if(!id(payload.sessionId))throw new Error('Invalid reminder');
          const session=ev.sessions.find(s=>s.id===payload.sessionId);
          const stored=owner.value.reminderSessionIds.some(x=>x.eventId===payload.eventId&&x.sessionId===payload.sessionId);
          // An orphan can only be cancelled if the current signed-in account
          // confirms that exact saved pair. Never enable a missing key.
          if(!session&&(payload.enabled||!stored))throw new Error('Invalid reminder');
          if(payload.enabled&&(session?.reminderReview||(session?.reminderContinuityRequired&&stored)))
            throw new Error('SESSION_RECONFIRM_REQUIRED');
        }
      }
    }
    try{check();}catch(e){return Promise.reject(e);}
    // Recheck immediately before the callback; never hand work captured under A to B.
    return Promise.resolve().then(()=>{check();return owner.actions[n](payload);});
  }
  const api=Object.freeze({version:1,attach,read,hasAction,run,subscribe(fn){if(typeof fn!=='function')throw TypeError('listener');listeners.add(fn);return ()=>listeners.delete(fn);}});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else Object.defineProperty(root,'ChasingUIV2',{value:api,enumerable:true});
})(typeof window==='object'?window:globalThis);
