// Isolated itinerary prototype. No network, storage, credentials, or live transit claims.
export const CITIES = Object.freeze({
  HK: {name:'香港', zone:'Asia/Hong_Kong', offset:480},
  SEL: {name:'首爾', zone:'Asia/Seoul', offset:540},
});
const MINUTE = 60000;
const isText = s => typeof s==='string' && s.trim().length>0 && s.length<=120;
export function localMinute(value, city) {
  if (!Object.hasOwn(CITIES,city) || typeof value!=='string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('INVALID_LOCAL_TIME');
  const ms = Date.parse(value+'Z');
  if (!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,16)!==value) throw new Error('INVALID_LOCAL_TIME');
  return ms/MINUTE-CITIES[city].offset;
}
export function localLabel(t, city) {
  if (!Number.isFinite(t)||!Object.hasOwn(CITIES,city)) return 'UNKNOWN';
  return new Date((t+CITIES[city].offset)*MINUTE).toISOString().slice(0,16).replace('T',' ');
}
function integer(n,min,max) { return Number.isInteger(n)&&n>=min&&n<=max; }
function anchor(raw, type) {
  if (!raw || !isText(raw.id)||!isText(raw.title)||!isText(raw.place)) throw new Error('INVALID_ANCHOR');
  const s=localMinute(raw.start,raw.city);
  const e=raw.end ? localMinute(raw.end,raw.city) : null;
  if(e!==null && e<s) throw new Error('END_BEFORE_START');
  return {id:raw.id,title:raw.title.trim(),place:raw.place.trim(),city:raw.city,start:s,end:e,type};
}
function point(a){ return {place:a.place,city:a.city}; }
function unknown(reason){return {status:'UNKNOWN',reason,minutes:null,transfers:null,cost:null,lastDeparture:null};}
export const unknownProvider={route:()=>unknown('NO_VERIFIED_ROUTE'), lodging:()=>[]};
// Synthetic only: no association with any real station, route, price, or accommodation district.
const SIM = [{name:'示例：時間優先',minutes:35,transfers:2,cost:20},{name:'示例：少轉乘',minutes:48,transfers:0,cost:24},{name:'示例：費用優先',minutes:55,transfers:1,cost:8}];
export const syntheticProvider = {
  route({from,to,preference}) {
    if(from.city!==to.city) return unknown('CROSS_CITY_TRANSPORT_NOT_PROVIDED');
    const key={time:'minutes',transfers:'transfers',cost:'cost'}[preference];
    if(!key) return unknown('PREFERENCE_UNKNOWN');
    const r=[...SIM].sort((a,b)=>a[key]-b[key]||a.minutes-b.minutes)[0];
    return {status:'SYNTHETIC',...r,currency:'DEMO',lastDeparture:null};
  },
  lodging:({city})=>[{city,area:'示例區域 A',reason:'合成測試：往返交通時間較少',status:'SYNTHETIC'},
    {city,area:'示例區域 B',reason:'合成測試：轉乘較少',status:'SYNTHETIC'}]
};
// Real provider contract: route input includes origin/destination, UTC depart/arrive constraints,
// preference; no coordinates. A verified route must provide absolute schedule/validity and citation.
// This PoC only consumes SYNTHETIC routes; live results remain UNKNOWN until a separately approved adapter.
function route(provider,request) {
  if(provider===syntheticProvider&&request.from.city===request.to.city&&request.from.place===request.to.place)
    return {status:'SAME_PLACE',minutes:0,transfers:0,cost:null,lastDeparture:null};
  try{
    const r=provider.route(request);
    if (r?.status==='SYNTHETIC'&&provider===syntheticProvider&&integer(r.minutes,0,1440)&&integer(r.transfers,0,99))
      return {...r,lastDeparture:null};
    return unknown(r?.status==='UNKNOWN'&&isText(r.reason)?r.reason:'UNVERIFIED_PROVIDER_RESULT');
  }catch {return unknown('PROVIDER_ERROR');}
}
export function plan(input, provider=unknownProvider) {
  if(!['day','trip'].includes(input.mode)||!Object.hasOwn(CITIES,input.city)||!isText(input.origin?.place)||
    !Object.hasOwn(CITIES,input.origin.city)||!['time','cost','transfers'].includes(input.preference)||!integer(input.buffer,0,240))
      throw new Error('INVALID_INPUT');
  if(input.mode==='day' && input.origin.city!==input.city)throw new Error('DAY_ORIGIN_CITY_MISMATCH');
  const event=anchor(input.event,'event');
  if(event.city!==input.city)throw new Error('EVENT_CITY_MISMATCH');
  if((input.extras||[]).length>30)throw new Error('TOO_MANY_ANCHORS');
  const items=[event,...(input.extras||[]).map(x=>anchor(x,'custom'))];
  if (input.mode==='trip') {
    if(input.arrival)items.push(anchor(input.arrival,'arrival'));
    if(input.departure)items.push(anchor(input.departure,'departure'));
  }
  if (new Set(items.map(x=>x.id)).size!==items.length)throw new Error('DUPLICATE_ID');
  items.sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
  if(input.mode==='day'&&items.some(a=>a.city!==input.city||localLabel(a.start,a.city).slice(0,10)!==input.event.start.slice(0,10)))
    throw new Error('DAY_ANCHOR_DATE_OR_CITY_MISMATCH');
  const warnings=[],legs=[];
  const arr=items.find(x=>x.type==='arrival'),dep=items.find(x=>x.type==='departure');
  if(input.mode==='trip'){
    if(!arr)warnings.push('ARRIVAL_UNKNOWN');
    if(!dep)warnings.push('DEPARTURE_UNKNOWN');
    if(arr&&(arr.start>event.start||arr.city!==event.city))warnings.push('ARRIVAL_AFTER_EVENT_OR_WRONG_CITY');
    if(dep&&(event.end===null||dep.start<event.end||dep.city!==event.city))warnings.push('DEPARTURE_BEFORE_EVENT_END_OR_UNKNOWN');
    if(arr&&items.some(x=>x.type==='custom'&&x.start<arr.start))warnings.push('CUSTOM_BEFORE_ARRIVAL');
    if(dep&&items.some(x=>x.type==='custom'&&(x.end===null||x.end>dep.start)))warnings.push('CUSTOM_AFTER_DEPARTURE_OR_UNKNOWN');
  }
  const origin={place:input.origin.place.trim(),city:input.origin.city};
  let prev=null,chainBlock=null;
  for(const a of items){
    const from=prev?point(prev):origin;
    const deadline=a.start-(a.type==='event'?input.buffer:0);
    const r=route(provider,{from,to:point(a),arriveBy:deadline,departAfter:prev?.end??null,preference:input.preference});
    const leave=r.minutes===null?null:deadline-r.minutes;
    const conflict=prev!==null&&prev.end!==null&&(
      prev.end>deadline || (leave!==null&&prev.end>leave));
    const blocked=prev!==null&&prev.end===null;
    // An explicit arrival is a user-supplied local starting anchor, not a claim
    // that the unknown inbound cross-city transport is feasible.
    const independentArrival=a.type==='arrival'&&prev===null&&a.city===event.city;
    const outsideWindow=input.mode==='trip'&&(
      (a.type!=='arrival'&&arr&&(a.start<arr.start||arr.city!==event.city)) ||
      (a.type!=='departure'&&dep&&(a.start>=dep.start||(a.end!==null&&a.end>dep.start)||dep.city!==event.city))
    );
    const upstream=chainBlock;
    if(conflict)warnings.push('TIME_CONFLICT:'+a.id);
    if(blocked)warnings.push('PREVIOUS_END_UNKNOWN:'+a.id);
    if(r.status==='UNKNOWN')warnings.push('ROUTE_UNKNOWN:'+a.id);
    if(outsideWindow)warnings.push('TRIP_WINDOW_CONFLICT:'+a.id);
    if(upstream)warnings.push('UPSTREAM_UNRESOLVED:'+a.id);
    const hold=outsideWindow||conflict||blocked||upstream!==null;
    const status=outsideWindow||conflict?'CONFLICT':blocked||upstream?'UNKNOWN':r.status;
    legs.push({toId:a.id,from,to:point(a),deadline,leave:hold?null:leave,
      status,route:r,
      // Local timeline cue only, not an OS notification. No service claim.
      cue:!hold&&leave!==null?{at:leave,status:r.status}:null});
    if(!chainBlock){
      if(outsideWindow||conflict)chainBlock='PREREQUISITE_CONFLICT';
      else if(blocked||a.end===null)chainBlock='PREREQUISITE_END_UNKNOWN';
      else if(r.status==='UNKNOWN'&&!independentArrival)chainBlock='PREREQUISITE_ROUTE_UNKNOWN';
    }
    prev=a;
  }
  const last=items.filter(x=>x.type!=='departure').at(-1);
  const back=input.stay&&isText(input.stay.place)?{place:input.stay.place.trim(),city:input.city}:origin;
  let ret=chainBlock?unknown(chainBlock):last.end===null?unknown('END_UNKNOWN'):route(provider,{from:point(last),to:back,departAfter:last.end,arriveBy:null,preference:input.preference});
  if(dep&&ret.minutes!==null&&last.end+ret.minutes>dep.start){
    warnings.push('RETURN_AFTER_DEPARTURE');
    ret=unknown('TRIP_RETURN_OUTSIDE_WINDOW');
  }
  const returnArrival=ret.minutes===null||last.end===null?null:last.end+ret.minutes;
  const userLimit=input.returnLimit?localMinute(input.returnLimit,input.city):null;
  const returnCheck=userLimit===null?'NOT_SET':returnArrival===null?'UNKNOWN':returnArrival<=userLimit?'WITHIN_USER_LIMIT':'AFTER_USER_LIMIT';
  // Return and the final departure leg are independently estimated from the
  // last appointment. They are not a checked sequence through lodging.
  const continuity=dep?(back.city===dep.city&&back.place===dep.place?'SAME_DESTINATION':'ALTERNATIVE_NOT_CHAINED'):'SINGLE_RETURN';
  const staySuggestions=provider===syntheticProvider?provider.lodging({city:input.city}):[];
  return {mode:input.mode,city:input.city,items,legs,warnings,entryCue:{at:event.start-input.buffer,status:'USER_BUFFER'},
    back:{to:back,status:ret.status,route:ret,arrival:returnArrival,userLimit,returnCheck,continuity,
      combinedReachability:continuity==='ALTERNATIVE_NOT_CHAINED'?'UNKNOWN':null,
      officialLastDeparture:null,officialLastServiceReminder:false,
      reason:'OFFICIAL_LAST_SERVICE_UNKNOWN'},
    staySuggestions,sourceMode:provider===syntheticProvider?'SYNTHETIC':'UNKNOWN'};
}


