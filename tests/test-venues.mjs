// 真地圖測試：7 館完整、閘門、aespa 雙館、NAYEON 排除、SW 快取版本。只驗形狀與連結，座標正確性證據在 venues.json sources。
import {currentCache} from './support/snapshot.mjs';
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const doc=JSON.parse(rd('data/venues.json')), events=JSON.parse(rd('data/events.json')).events;
const founder=JSON.parse(rd('data/founder-approved.json'));
const legacy=(founder.events||founder.approved||[]).map(e=>e.legacy).filter(Boolean);
const all=[...events,...legacy];
const js=rd('assets/venue-map.js');
const pure=js.split('VENUE-LOGIC-START')[1].split('VENUE-LOGIC-END')[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const {validateVenues,venuesForEventFrom,venueForLocationFrom,venueFuzzyPlace,futureVenuesFrom}=new Function(pure+';return {validateVenues,venuesForEventFrom,venueForLocationFrom,venueFuzzyPlace,futureVenuesFrom};')();
const vs=validateVenues(doc);
t('整份驗證通過 8 館',vs.length===16,String(vs.length));
t('全 permanent/verified/WGS-84（舊 6 館 2026-12-20、國立 2026-12-23、VEC 2026-12-24）',vs.every(v=>v.type==='permanent'&&v.status==='verified'&&v.crs.includes('WGS-84')&&['2026-12-20','2026-12-23','2026-12-24','2026-12-28'].includes(v.verifiedAt)));
t('OSM ID+Wikidata+官方地址+來源齊',vs.every(v=>v.address&&v.sources.length>=1)&&vs.slice(0,8).every(v=>v.osm.id>0&&/^Q\d+$/.test(v.wikidata)&&v.sources.length>=3));
t('座標範圍合理',vs.every(v=>Math.abs(v.lat)<60&&v.lng>90&&v.lng<160));
t('國家來自 venues.json KR2 JP5 VN1',vs.filter(v=>v.country==='KR').length===4&&vs.filter(v=>v.country==='JP').length===6&&vs.filter(v=>v.country==='VN').length===1);
t('導航連結齊',vs.every(v=>/^https:\/\//.test(v.navigation.view)));
t('篡改一筆整份不用',validateVenues({...doc,venues:doc.venues.map((v,i)=>i?v:{...v,lat:'x'})}).length===0);
const by=id=>all.find(e=>e.id===id);
for(const [id,vid] of [['auto-ivejp-OF10443-2027-01-16','jp-tokyo-portcity-takeshiba-port-hall'],['auto-ivejp-OF10443-2027-01-17','jp-osaka-umeda-crystal-hall'],['ive-encore-0129','kr-seoul-kspo-dome']])
  t(`${id} -> ${vid}（無 country/城市簡繁不擋）`,venuesForEventFrom(vs,by(id)).map(v=>v.id).join()===vid,JSON.stringify(by(id)?.location));
t('SBS 館別已官方確認：給 KINTEX 第1展示場針',venuesForEventFrom(vs,by('ive-sbs-1224')).map(v=>v.id).join()==='kr-goyang-kintex-exhibition-center-1',by('ive-sbs-1224').location);
t('金唱片河內 VEC 戶外特設舞台 -> vn-hanoi-vec',venuesForEventFrom(vs,by('auto-berriz-cal-6b16146202675887c25a5186')).map(v=>v.id).join()==='vn-hanoi-vec',JSON.stringify(by('auto-berriz-cal-6b16146202675887c25a5186')?.location));
// 清假輪拆筆：一場一館，大阪場獨立存在且有真地圖
for(const [id,vid] of [['aespa-20270306-synk-complaexity-japan-tokyo','jp-tokyo-dome'],
  ['aespa-20270307-synk-complaexity-japan-tokyo','jp-tokyo-dome'],
  ['aespa-20270403-synk-complaexity-japan-osaka','jp-osaka-kyocera-dome'],
  ['aespa-20270404-synk-complaexity-japan-osaka','jp-osaka-kyocera-dome']])
  t(`${id} -> ${vid}（一場一館）`,venuesForEventFrom(vs,by(id)).map(v=>v.id).join()===vid,JSON.stringify(by(id)?.location));
t('舊 aespa 1 筆 id 已退場',!by('aespa-japan-dome-2027-general')&&vs.every(v=>!v.eventIds.includes('aespa-japan-dome-2027-general')));
const nay=by('nayeon-mg-tokyo-20270123');
t('NAYEON 東京都内某所 無地圖',!!nay&&venuesForEventFrom(vs,nay).length===0&&venueFuzzyPlace(nay.location),nay?.location);
const idx=rd('index.html'), r04=rd('assets/r04-integration.js'), sw=rd('sw.js');
t('venueSearch 排除某所',/某所/.test(idx.split('function venueSearch')[1].split('\n}')[0]));
t('r04PlaceExcluded 排除某所',/某所/.test(r04.split('function r04PlaceExcluded')[1].split('\n  }')[0]));
t('線上/待確認無地圖',all.filter(e=>/线上|待确认/.test(e.location||'')).every(e=>!venuesForEventFrom(vs,e).length));
t('SW 快取版本+venues 網路優先+CORE',currentCache(sw)&&sw.includes("/data/venues.json")&&sw.includes("venue-map.js")&&sw.includes("venue-map.css"));
t('MapLibre 釘 4.7.1 懶加載(首頁無 CDN script)',js.includes("MAPLIBRE='4.7.1'")&&!idx.includes('unpkg.com/maplibre'));
t('OpenFreeMap liberty+attribution 保留',js.includes('tiles.openfreemap.org/styles/liberty')&&!js.includes('attributionControl:false'));
t('品牌色針 #567ACE+單焦點變暗',js.includes('#567ACE')&&js.includes("'dim'"));
t('詳情死碼 iframe 路徑已換',!idx.includes('mapFrame(geo.lat, geo.lng, ev.city')&&idx.includes('data-venue-map-host'));
t('SPOTS 真地圖容器無示意圖',idx.includes('id="r04VenueMap"')&&!idx.includes('示意地圖'));
t('四語新字串齊',["已核實場館地圖","地圖需要連線","在 Naver 地圖中查看"].every(k=>rd('assets/ui-v2-language.js').includes(k)));

// 第二輪退回 G2：場館頁與詳情同一 fuzzy 守衛
const fv=futureVenuesFrom(vs,all,'2026-12-21');
t('場館頁：SBS KINTEX 館別已確認畫針（8 館）',fv.length>=8&&fv.some(v=>v.id.includes('kintex'))&&fv.some(v=>v.id==='vn-hanoi-vec'),fv.map(v=>v.id).join(','));
t('場館頁：待確認地點仍不畫針（合成守衛）',!futureVenuesFrom(vs,all.map(e=>e.id==='ive-sbs-1224'?{...e,location:'KINTEX（館別待官方確認）'}:e),'2026-12-21').some(v=>v.id.includes('kintex')));
t('場館頁彈窗相關行程同守衛',js.includes("v.eventIds.includes(e.id)&&!venueFuzzyPlace(e.location)"));

// 施工4 交通/酒店 guide
t('8館 guide 齊（nearest/lastTrain/area/why/sources）',vs.length===16&&vs.every(v=>v.guide&&v.guide.transport.nearest&&v.guide.transport.lastTrain&&v.guide.stay.area&&v.guide.stay.why&&v.guide.transport.sources.length&&v.guide.verifiedAt==='2026-12-28'));
t('guide 不推具體酒店/無預訂連結',vs.every(v=>!/booking\.com|agoda|hotels\.com|expedia/i.test(JSON.stringify(v.guide))));
t('guide 壞一筆整份不用',validateVenues({...doc,venues:doc.venues.map((v,i)=>i?v:{...v,guide:{...v.guide,stay:{area:'',why:'x'}}})}).length===0);
t('無 guide 館仍可驗證（不編造）',validateVenues({...doc,venues:doc.venues.map(v=>{const{guide,...rest}=v;return rest;})}).length===16);
t('詳情渲染怎麼去/住哪裡分區',js.includes('venueGuide(v)')&&js.includes('怎么去')&&js.includes('住哪里')&&js.includes('散场提醒'));
t('VEC 無地鐵明示不編步行分鐘',(()=>{const v=vs.find(x=>x.id==='vn-hanoi-vec');return v.guide.transport.nearest.includes('无地铁直达')&&v.guide.transport.nearest.includes('43');})());

for(const [id,vid] of [['ive-mbc-gayo-prerec-yujin-1229','kr-goyang-mbc-dream-center'],['idle-miyeon-fancon-seoul-0131','kr-seoul-yes24-live-hall'],['idle-miyeon-fancon-tokyo-0211','jp-tokyo-toyosu-pit'],['idle-miyeon-fancon-macau-0220','mo-cotai-broadway-theatre'],['iu-known-person-bangkok-0116','th-bangkok-rajamangala'],['iu-known-person-bulacan-0130','ph-bulacan-philippine-sports-stadium'],['iu-known-person-kaohsiung-0213','tw-kaohsiung-national-stadium'],['iu-known-person-sydney-0227','au-sydney-engie-stadium']])
  t(`${id} -> ${vid} guide`,venuesForEventFrom(vs,by(id)).map(v=>v.id).join()===vid&&!!vs.find(v=>v.id===vid)?.guide?.stay?.area,JSON.stringify(by(id)?.location));
t('guide 文字在地圖上方',js.indexOf('data-venue-text')<js.indexOf('data-venue-canvas'));
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
