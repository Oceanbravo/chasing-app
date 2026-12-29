// 圆桌123第1项：机票 Kiwi MCP 代理 + 酒店 Travelpayouts 挂载点（2026-12-28）。
// 只验离线逻辑与 mock 上游；真实 Kiwi 查询与 Worker 部署不在本测试内（NOT RUN 见 evidence）。
import {currentCache} from './support/snapshot.mjs';
import {readFileSync} from 'node:fs';
import {handleFlights, parseMcpSse, trimItineraries, buildKiwiArguments, validIsoDate} from '../worker/flights-proxy.mjs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};

const js=rd('assets/travel.js');
const pure=js.split('TRAVEL-LOGIC-START')[1].split('TRAVEL-LOGIC-END')[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const L=new Function(pure+';return {travelCityOk,shiftIsoDate,travelDates,buildFlightsUrl,hotelLink,parseFlightsResponse,fmtDuration,fmtLegTime};')();

t('城市守卫：东京过、待确认/空不过',L.travelCityOk('东京')&&!L.travelCityOk('待确认')&&!L.travelCityOk('')&&!L.travelCityOk(null));
t('活动前后一天',JSON.stringify(L.travelDates('2027-01-16'))===JSON.stringify({depart:'2027-01-15',back:'2027-01-17'}));
t('跨月移日',L.shiftIsoDate('2027-03-01',-1)==='2027-02-28'&&L.shiftIsoDate('bad',1)==='');
t('机票 URL 相对路径+参数',L.buildFlightsUrl('广州','东京',{depart:'2027-01-15',back:'2027-01-17'})==='api/flights?from=%E5%B9%BF%E5%B7%9E&to=%E4%B8%9C%E4%BA%AC&date=2027-01-15&return=2027-01-17');
t('marker 空→无酒店链接（不造假）',L.hotelLink('','https://example.com/?m={marker}','东京',{depart:'2027-01-15',back:'2027-01-17'})==='');
t('模板空→无酒店链接',L.hotelLink('abc','','东京',{depart:'2027-01-15',back:'2027-01-17'})==='');
t('marker+模板齐→拼链',L.hotelLink('m1','https://example.com/h?city={city}&in={checkin}&out={checkout}&marker={marker}','东京',{depart:'2027-01-15',back:'2027-01-17'})==='https://example.com/h?city=%E4%B8%9C%E4%BA%AC&in=2027-01-15&out=2027-01-17&marker=m1');
t('非 https 模板拒绝',L.hotelLink('m1','http://example.com/?marker={marker}','东京',{depart:'2027-01-15',back:'2027-01-17'})==='');
t('配置位现为空（未注册不显假按钮）',/TRAVELPAYOUTS_MARKER = ''/.test(js)&&/HOTEL_LINK_TEMPLATE = ''/.test(js)&&js.includes('酒店预订待开通'));
t('出发地默认广州',js.includes("let origin='广州'"));
t('响应解析：ok 才收、坏链过滤',L.parseFlightsResponse({ok:true,itineraries:[{price:100,bookingUrl:'https://kiwi.com/u/x'},{price:1,bookingUrl:'javascript:alert(1)'}]}).length===1&&L.parseFlightsResponse({ok:false})===null&&L.parseFlightsResponse(null)===null);
t('时长/时间格式',L.fmtDuration(31800)==='8小时50分'&&L.fmtLegTime('2027-01-15T06:30:00')==='1月15日 06:30');

// Worker 纯逻辑
t('Kiwi 参数 dd/mm/yyyy',buildKiwiArguments({from:'广州',to:'东京',date:'2027-01-15',returnDate:'2027-01-17'}).departureDate==='15/01/2027');
t('日期校验拒 2027-02-30',validIsoDate('2027-01-15')&&!validIsoDate('2027-02-30')&&!validIsoDate('15/01/2027'));
const sse='event: message\ndata: '+JSON.stringify({jsonrpc:'2.0',id:1,result:{content:[{type:'text',text:JSON.stringify({currency:'CNY',itineraries:[{price:2000,priceFormatted:'2000 CNY',bookingUrl:'https://kiwi.com/u/b',outbound:{route:['CAN','NRT'],departureTime:'2027-01-15T09:00:00',arrivalTime:'2027-01-15T14:00:00',durationSeconds:14400,stops:0}},{price:1500,priceFormatted:'1500 CNY',bookingUrl:'https://kiwi.com/u/a',outbound:{route:['CAN','HKG','NRT'],stops:1}}]})} ]}})+'\n\n';
t('SSE 解析+按价排序裁剪',trimItineraries(parseMcpSse(sse))[0].price===1500);
let threw=false; try{parseMcpSse('data: {"jsonrpc":"2.0","error":{"code":-1}}');}catch(_){threw=true;}
t('MCP error 抛错',threw);

// Worker handler mock 上游（不打真实 Kiwi）
const okFetch=async()=>({ok:true,status:200,text:async()=>sse});
const res=await handleFlights(new Request('https://x.test/api/flights?from=广州&to=东京&date=2027-01-15&return=2027-01-17'),okFetch);
const body=await res.json();
t('handler 200+列表',res.status===200&&body.ok&&body.itineraries.length===2&&body.itineraries[0].price===1500);
const bad=await handleFlights(new Request('https://x.test/api/flights?from=&to=东京&date=bad'),okFetch);
t('handler 坏参数 400',bad.status===400);
const down=await handleFlights(new Request('https://x.test/api/flights?from=广州&to=东京&date=2027-01-15'),async()=>{throw new Error('down');});
t('handler 上游挂 502 不造假',down.status===502&&(await down.json()).ok===false);

// 接线与 SW
const html=rd('index.html'), sw=rd('sw.js');
t('index 挂 travel css/js/host/mount',html.includes('assets/travel.css')&&html.includes('assets/travel.js')&&html.includes('data-travel-host')&&html.includes('ChasingTravel?.mount'));
t('SW 快取版本 且 travel 进缓存清单',currentCache(sw)&&sw.includes("'./assets/travel.js'")&&sw.includes("'./assets/travel.css'"));
t('Worker 未部署明说',rd('worker/README.md').includes('未部署，需 Kamen 操作'));

console.log(`\n${n-f}/${n} passed`);
process.exit(f?1:0);
