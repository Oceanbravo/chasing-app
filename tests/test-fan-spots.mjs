// 場外物料點測試：整份驗證 fail-closed、兩段式狀態、過期下架、空態圍欄、XSS。
// fixture 只在測試內（明顯佔位），data/fan-spots.json 真檔初始為空、零假資料。
import {currentCache} from './support/snapshot.mjs';
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const doc=JSON.parse(rd('data/fan-spots.json')), events=JSON.parse(rd('data/events.json')).events;
const founder=JSON.parse(rd('data/founder-approved.json'));
const all=[...events,...founder.events.map(e=>e.legacy)];
const known=new Set(all.map(e=>e.id)), by=id=>all.find(e=>e.id===id);
const js=rd('assets/fan-spots.js');
const pure=js.split('FAN-SPOTS-LOGIC-START')[1].split('FAN-SPOTS-LOGIC-END')[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const L=new Function(pure+';return {validateFanSpots,fanSpotEventDates,fanSpotExpired,fanSpotsForEventFrom,fanSpotsBlockState,fanPostFromStatic,fanPostCardHtml,fanSpotTimeText};')();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tt=(k,v)=>v?k.replace(/\{(\w+)\}/g,(s,x)=>String(v[x]??s)):k;
const NOW=new Date(2026,11,20,22,0); // 2026-12-20 本地

// 真檔
t('真檔整份驗證通過',Array.isArray(L.validateFanSpots(doc)));
t('真檔每筆 eventId 都存在（策展錯字嚴查）',doc.spots.every(s=>known.has(s.eventId)));
t('真檔每筆 date 對得上活動場次',doc.spots.every(s=>!s.date||L.fanSpotEventDates(by(s.eventId)).includes(s.date)));
t('真檔有 schema/note 說明',!!doc.schema&&!!doc.note&&doc.version===1);

const base={id:'fixture-1',eventId:'ive-encore-0129',sessionId:null,date:null,publisher:'@fixture',
  sourceUrl:'https://example.com/post/1',title:'範例小卡（測試佔位）',member:null,quantity:50,kind:'free',
  conditions:'出示門票',status:'announced',placeText:null,startsAt:null,endsAt:null,timezone:null,
  verified:true,updatedAt:'2026-12-20',lat:null,lng:null};
const wrap=spots=>({version:1,spots});
t('合法 fixture 通過',L.validateFanSpots(wrap([base])).length===1);
t('空陣列通過（非錯誤）',L.validateFanSpots(wrap([])).length===0);
// 反例：任一筆壞整份不用
const bads=[
 ['http 非 https',{sourceUrl:'http://example.com/x'}],
 ['javascript: 連結',{sourceUrl:'javascript:alert(1)'}],
 ['located 無 placeText',{status:'located'}],
 ['未知 status',{status:'live'}],
 ['未知 kind',{kind:'sale'}],
 ['數量 0',{quantity:0}],
 ['數量小數',{quantity:1.5}],
 ['時刻無時區偏移',{startsAt:'2027-01-29T14:00:00'}],
 ['endsAt 早於 startsAt',{startsAt:'2027-01-29T17:00:00+09:00',endsAt:'2027-01-29T14:00:00+09:00'}],
 ['未核實卻帶座標',{verified:false,lat:37.5,lng:127.1}],
 ['座標不成對',{lat:37.5}],
 ['座標超界',{lat:91,lng:127.1}],
 ['verified 非 bool',{verified:'yes'}],
 ['缺原帖',{sourceUrl:null}],
 ['空標題',{title:'  '}],
 ['壞日期',{date:'2027-13-40'}],
];
for(const [name,patch] of bads)
  t(`反例整份不用：${name}`,L.validateFanSpots(wrap([base,{...base,id:'fixture-2',...patch}]))===null);
t('重複 id 整份不用',L.validateFanSpots(wrap([base,{...base}]))===null);
t('version 不符整份不用',L.validateFanSpots({version:2,spots:[]})===null);
t('核實過座標可填（預留，本輪不畫針）',L.validateFanSpots(wrap([{...base,lat:37.521,lng:127.127}])).length===1);

// 狀態與排序
const kspo=by('ive-encore-0129');
const spots=[
 {...base,id:'f-cancelled',status:'cancelled',title:'取消款'},
 {...base,id:'f-announced'},
 {...base,id:'f-soldout',status:'soldout',placeText:'KSPO DOME 正門廣場',title:'發完款'},
 {...base,id:'f-located',status:'located',placeText:'KSPO DOME 正門廣場',title:'已公布款',
   startsAt:'2027-01-29T14:00:00+09:00',endsAt:'2027-01-29T17:00:00+09:00',timezone:'Asia/Seoul'},
];
const list=L.fanSpotsForEventFrom(spots,kspo,NOW,known);
t('排序 located>announced>soldout>cancelled',list.map(s=>s.status).join()==='located,announced,soldout,cancelled',list.map(s=>s.status).join());
const html=list.map(x=>L.fanPostCardHtml(L.fanPostFromStatic(x),esc,tt,{now:NOW})).join('');
t('announced 顯示地點當日公布＋原帖',html.includes('地點當日公布')&&html.includes('https://example.com/post/1'));
t('located 顯示地標＋時段（原文不換算）',html.includes('KSPO DOME 正門廣場')&&html.includes('2027-01-29 14:00–17:00 (Asia/Seoul)'));
t('soldout/cancelled 變暗保留',(html.match(/fan-post-dim/g)||[]).length===2);
t('目錄行只露標題',html.includes('fan-post-title')&&html.includes('範例小卡')&&!html.includes('fan-post-avatar'));
t('安全口徑文案在詳情區塊 runtime',js.includes('只列公開地標，不提供任何人的即時定位'));
t('未核實不在目錄行標題外露舊藍塊',!L.fanPostCardHtml(L.fanPostFromStatic({...base,verified:false}),esc,tt,{now:NOW}).includes('fan-post-tag'));
t('交換款目錄行仍只露標題',L.fanPostCardHtml(L.fanPostFromStatic({...base,kind:'trade'}),esc,tt,{now:NOW}).includes('fan-post-title'));

// 未知 eventId：只丟該筆，不整份陪葬
t('未知 eventId 只丟該筆',L.fanSpotsForEventFrom([...spots,{...base,id:'f-ghost',eventId:'no-such-event'}],kspo,NOW,known).length===4);
t('別場物料不串場',L.fanSpotsForEventFrom(spots,by('ive-encore-0130'),NOW,known).length===0);

// 過期
t('endsAt 過期下架',L.fanSpotsForEventFrom([{...base,endsAt:'2026-12-19T17:00:00+09:00'}],kspo,NOW,known).length===0);
t('無 endsAt 活動日當天仍顯示',L.fanSpotsForEventFrom([base],kspo,new Date(2027,0,29,20,0),known).length===1);
t('無 endsAt 活動日+1 下架',L.fanSpotsForEventFrom([base],kspo,new Date(2027,0,30,0,30),known).length===0);

// 清假輪拆筆：aespa 四場各一筆，物料不串場、各自過期
const aespaTokyo=by('aespa-20270306-synk-complaexity-japan-tokyo');
const aespaOsaka=by('aespa-20270403-synk-complaexity-japan-osaka');
t('aespa 四場各一筆',all.filter(e=>e.star==='aespa').map(e=>e.date).sort().join()==='2027-03-06,2027-03-07,2027-04-03,2027-04-04');
const tokyo={...base,id:'f-aespa-tokyo',eventId:aespaTokyo.id,date:'2027-03-06'};
const osaka={...base,id:'f-aespa-osaka',eventId:aespaOsaka.id,date:'2027-04-03',title:'大阪場款'};
t('東京場物料 3/7 已下架、大阪場還在',
  L.fanSpotsForEventFrom([tokyo,osaka],aespaTokyo,new Date(2027,2,7,10,0),known).length===0&&
  L.fanSpotsForEventFrom([tokyo,osaka],aespaOsaka,new Date(2027,2,7,10,0),known).map(s=>s.id).join()==='f-aespa-osaka');
// 通用 sessions 路徑（合成多日活動）：未填 date 顯示到最後一場、隔日下架
const multi={id:'fx-multi',date:'2027-03-06',star:'IVE',title:'合成多日',location:'合成場館',sessions:[{date:'2027-03-06'},{date:'2027-03-07'},{date:'2027-04-04'}]};
t('多日未填 date 顯示到最後一場（合成 sessions）',
  L.fanSpotsForEventFrom([{...base,eventId:'fx-multi'}],multi,new Date(2027,3,4,20,0),new Set(['fx-multi'])).length===1&&
  L.fanSpotsForEventFrom([{...base,eventId:'fx-multi'}],multi,new Date(2027,3,5,0,30),new Set(['fx-multi'])).length===0);
t('場次日對不上活動不顯示',L.fanSpotsForEventFrom([{...tokyo,date:'2027-03-08'}],aespaTokyo,NOW,known).length===0);
t('大阪 4/3 區塊當日 cards、4/5 hidden',
  L.fanSpotsBlockState([osaka],aespaOsaka,new Date(2027,3,3,10,0),known).kind==='cards'&&
  L.fanSpotsBlockState([osaka],aespaOsaka,new Date(2027,3,5,10,0),known).kind==='hidden');

// 空態圍欄
t('未來具體場館無資料＝誠實空態',L.fanSpotsBlockState([],kspo,NOW,known).kind==='empty');
t('空態文案＋發帖真入口（runtime）',js.includes('還沒有場外物料預告')&&js.includes('登入就能發帖')&&!js.includes('投稿渠道準備中'));
const past=all.find(e=>e.date<'2026-12-01'&&e.location);
t('過去活動不掛空殼',L.fanSpotsBlockState([],past,NOW,known).kind==='hidden',past.id);
t('過去活動就算有舊物料也不顯示',L.fanSpotsBlockState([{...base,eventId:past.id}],past,NOW,known).kind==='hidden');
t('線上活動無空態（合成；ive-sg-1223 已隔離下架）',!by('ive-sg-1223')&&L.fanSpotsBlockState([],{id:'fx-online',date:'2027-01-01',location:'线上',star:'IVE',title:'合成線上'},NOW,known).kind==='hidden');
t('東京都内某所無空態、但有策展物料照顯示',
  L.fanSpotsBlockState([],by('nayeon-mg-tokyo-20270123'),NOW,known).kind==='hidden'&&
  L.fanSpotsBlockState([{...base,eventId:'nayeon-mg-tokyo-20270123'}],by('nayeon-mg-tokyo-20270123'),NOW,known).kind==='cards');
t('待確認活動無空態',L.fanSpotsBlockState([],by('auto-berriz-2997'),NOW,known).kind==='hidden');
t('hidden 無雲端帖不渲染（runtime 守衛）',js.includes("state.kind==='hidden'&&!cloudPosts.length"));

// XSS：策展檔也不可信
const xss=L.fanPostCardHtml(L.fanPostFromStatic({...base,title:'<img src=x onerror=alert(1)>',publisher:'<script>alert(2)</script>',
  conditions:'"><svg onload=alert(3)>',status:'located',placeText:'<b>廣場</b>',
  sourceUrl:'https://example.com/"><script>alert(4)</script>'}),esc,tt,{now:NOW});
t('XSS 全欄轉義（標題/暱稱/條件/地點/連結）',
  !xss.includes('<img')&&!xss.includes('<script')&&!xss.includes('<svg')&&!xss.includes('<b>廣場')&&xss.includes('&lt;img')&&xss.includes('&quot;'));
t('原帖連結 noopener 新分頁',xss.includes('rel="noopener noreferrer"')&&xss.includes('target="_blank"'));
t('本輪不畫物料針（無 maplibre/marker 依賴）',!/maplibregl|Marker|addLayer/.test(js));

// 接線／SW／四語
const idx=rd('index.html'), sw=rd('sw.js'), lang=rd('assets/ui-v2-language.js');
t('詳情地圖後插入 host 且只掛現行活動',idx.indexOf('data-venue-map-host')<idx.indexOf('data-fan-spots-host')&&
  idx.includes('if(currentEvent) window.ChasingFanSpots?.mountDetail'));
t('無 inline onclick 新按鈕',!js.includes('onclick='));
t('SW 快取版本＋fan-spots.json 網路優先＋CORE',currentCache(sw)&&sw.includes('/data/fan-spots.json')&&
  sw.includes('fan-spots.js')&&sw.includes('fan-spots.css'));
const keys=['場外粉絲物料','預告中','地點已公布','已發完','已取消','免費派發','交換','未核實',
  '地點當日公布，請留意原帖更新。','領取條件','查看原帖 ↗','{count} 份','更新於 {date}',
  '這場還沒有場外物料預告。','編輯整理','我看到的',
  '只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。'];
t('四語新字串齊（繁鍵＋簡英韓）',keys.every(k=>{
  const row=lang.split('\n').find(l=>l.trim().startsWith(JSON.stringify(k)+':'));
  return row&&(row.match(/"/g)||[]).length>=8;}),keys.filter(k=>!lang.includes(JSON.stringify(k)+':')).join(','));
t('簡體列無繁體殘字（場/點/實/佈）',keys.every(k=>{
  const row=lang.split('\n').find(l=>l.trim().startsWith(JSON.stringify(k)+':'))||'';
  const zhHans=row.split('[')[1]?.split(',')[0]||'';
  return !/[場點實佈發換領這還沒預編輯]/.test(zhHans);}));
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
