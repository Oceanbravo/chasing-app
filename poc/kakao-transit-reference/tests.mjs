import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKakaoReferenceAdapter as make } from './adapter.mjs';

// Synthetic only. This deliberately invalid mock credential is NOT any provider credential.
const key = 'synthetic-test-not-a-real-key';
const valid = {city:'SEOUL',fromId:'seoul-station-area',toId:'olympic-park-area'};
const mocked = () => ({status:'OK',properties:{total:1,landingURL:'https://example.invalid/raw'},routes:[{properties:{totalTime:1234,totalDistance:1000,transfers:1,fare:{value:1500}},steps:[{test:'RAW_PROVIDER_ONLY'}]}]});
const response = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
function fixture(fn=()=>response(mocked()), extra={}) {
  let calls=0;
  const route=make({enabled:true,restKey:key,now:()=>0,fetchImpl:async (...args)=>{calls++;return fn(...args);},...extra});
  return { route, calls:()=>calls };
}
test('valid reference output and fixed HTTPS auth, no raw/provider fields',async()=>{
  const f=fixture((u,o)=>{
    const url=new URL(u); assert.equal(url.origin,'https://dapi.kakao.com');assert.equal(url.pathname,'/v2/routing/publictraffic');
    assert.equal(url.searchParams.get('start_x'),'126.9707');assert.equal(url.searchParams.get('end_y'),'37.5207');
    assert.equal(o.headers.Authorization,'KakaoAK '+key);assert.equal(o.redirect,'error');assert.equal(o.cache,'no-store');
    assert.ok(!u.includes(key));return response(mocked());
  });
  const r=await f.route(valid);
  assert.deepEqual(r,{status:'REFERENCE_ONLY',provider:'KAKAO_MAPS',queriedAt:'1970-01-01T00:00:00.000Z',city:'SEOUL',dateSpecific:false,lastService:'UNKNOWN',onwardFeasibility:'UNKNOWN',routes:[{estimatedDurationSeconds:1234,distanceMetres:1000,estimatedTransfers:1,estimatedFare:{amount:1500,currency:'KRW'}}]});
  assert.equal(f.calls(),1);assert.ok(!JSON.stringify(r).includes('RAW_PROVIDER_ONLY'));
});
for (const [label, changes, reason] of [
  ['HK unsupported',{city:'HONG_KONG'},'UNSUPPORTED_CITY'],
  ['missing city',{city:undefined},'UNSUPPORTED_CITY'],
  ['date',{date:'2027-01-16'},'DATE_SPECIFIC_UNSUPPORTED'],
  ['departure',{departureTime:'23:45'},'DATE_SPECIFIC_UNSUPPORTED'],
  ['arrival',{arrivalTime:'23:45'},'DATE_SPECIFIC_UNSUPPORTED'],
  ['null date',{date:null},'DATE_SPECIFIC_UNSUPPORTED'],
  ['untrusted origin',{fromId:'private-home'},'UNVERIFIED_PUBLIC_TEST_POINTS'],
  ['prototype member',{fromId:'__proto__'},'UNVERIFIED_PUBLIC_TEST_POINTS'],
  ['same point',{toId:'seoul-station-area'},'UNVERIFIED_PUBLIC_TEST_POINTS'],
]) test(label,async()=>{const f=fixture();let r=await f.route({...valid,...changes});assert.equal(r.reason,reason);assert.equal(r.status,'UNKNOWN');assert.equal(f.calls(),0);});
for (const [label, config] of [['default disabled',{enabled:false}],['string truthiness',{enabled:'true'}],['missing key',{restKey:undefined}],['header injection',{restKey:'abc\r\nX-Extra: evil'}]]) test(label,async()=>{const f=fixture(undefined,config);assert.equal((await f.route(valid)).reason,'DISABLED_OR_NO_CREDENTIAL');assert.equal(f.calls(),0);});
test('invalid timeout',async()=>{const f=fixture(undefined,{timeoutMs:0});assert.equal((await f.route(valid)).reason,'INVALID_CONFIGURATION');assert.equal(f.calls(),0);});
for (const [status,data,reason] of [[429,{},'QUOTA_OR_RATE_LIMIT'],[400,{code:-10},'QUOTA_OR_RATE_LIMIT'],[401,{},'AUTH_OR_PERMISSION'],[403,{},'AUTH_OR_PERMISSION'],[400,{code:-2},'PROVIDER_REJECTED'],[500,{},'PROVIDER_UNAVAILABLE'],[302,{},'PROVIDER_UNAVAILABLE']]) test('HTTP '+status+' '+reason,async()=>{const f=fixture(()=>response(data,status));let r=await f.route(valid);assert.equal(r.reason,reason);assert.equal(f.calls(),1);});
for(const [label, mutate, reason] of [
  ['non-OK',b=>b.status='ERROR','NO_VALID_ROUTES'],
  ['empty',b=>{b.routes=[];b.properties.total=0},'NO_VALID_ROUTES'],
  ['count mismatch',b=>b.properties.total=2,'NO_VALID_ROUTES'],
  ['string duration',b=>b.routes[0].properties.totalTime='123','UNVERIFIED_RESPONSE'],
  ['negative duration',b=>b.routes[0].properties.totalTime=-1,'UNVERIFIED_RESPONSE'],
  ['transfer missing',b=>delete b.routes[0].properties.transfers,'UNVERIFIED_RESPONSE'],
  ['empty steps',b=>b.routes[0].steps=[],'UNVERIFIED_RESPONSE'],
]) test(label,async()=>{const f=fixture(()=>{let b=mocked();mutate(b);return response(b)});assert.equal((await f.route(valid)).reason,reason);});
test('fare unknown not zero',async()=>{const f=fixture(()=>{let b=mocked();delete b.routes[0].properties.fare;return response(b)});const r=await f.route(valid);assert.equal(r.status,'REFERENCE_ONLY');assert.equal(r.routes[0].estimatedFare,null);});
test('malformed JSON',async()=>{const f=fixture(()=>new Response('{'));assert.equal((await f.route(valid)).reason,'UNVERIFIED_OR_NETWORK_FAILURE');});
test('declared size cap',async()=>{const f=fixture(()=>new Response('{}',{headers:{'content-length':'2097153'}}));assert.equal((await f.route(valid)).reason,'UNVERIFIED_OR_NETWORK_FAILURE');});
test('stream size cap',async()=>{const f=fixture(()=>new Response('a'.repeat(2097153)));assert.equal((await f.route(valid)).reason,'UNVERIFIED_OR_NETWORK_FAILURE');});
test('network exception secret not leaked',async()=>{const f=fixture(()=>{throw Error(key)});const r=await f.route(valid);assert.equal(r.reason,'UNVERIFIED_OR_NETWORK_FAILURE');assert.ok(!JSON.stringify(r).includes(key));});
test('timeout aborts and no retry',async()=>{const f=fixture((u,o)=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Error('aborted')))),{timeoutMs:5});assert.equal((await f.route(valid)).reason,'TIMEOUT');assert.equal(f.calls(),1);});
test('two concurrent attempts then hard local stop including failures',async()=>{const f=fixture(()=>response({},500));const r=await Promise.all([f.route(valid),f.route(valid),f.route(valid)]);assert.equal(f.calls(),2);assert.equal(r[2].reason,'LOCAL_TEST_BUDGET_EXHAUSTED');});
test('arbitrary GPS and URL parameters rejected without network',async()=>{const f=fixture();const r=await f.route({...valid,latitude:37.5,longitude:127,url:'https://example.invalid'});assert.equal(r.reason,'UNSUPPORTED_INPUT');assert.equal(f.calls(),0);});
test('malformed input rejected without network',async()=>{const f=fixture();assert.equal((await f.route(null)).reason,'INVALID_INPUT');assert.equal((await f.route([])).reason,'INVALID_INPUT');assert.equal(f.calls(),0);});
test('browser global prevents any call', async()=>{const f=fixture();globalThis.window={};try{assert.equal((await f.route(valid)).reason,'SERVER_ONLY');assert.equal(f.calls(),0);}finally{delete globalThis.window;}});
