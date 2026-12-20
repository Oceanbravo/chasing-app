// FanHub 投稿＋第一筆真物料（圓秋餐車，日期未定）＋全站假按鈕審計回歸（2026-12-21）。
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const pure=(src,a,b)=>src.split(a)[1].split(b)[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const fanJs=rd('assets/fan-spots.js'), subJs=rd('assets/fanhub-submit.js');
const L=new Function(pure(fanJs,'FAN-SPOTS-LOGIC-START','FAN-SPOTS-LOGIC-END')+
  ';return {validateFanSpots,fanSpotsForEventFrom,fanSpotsBlockState,fanSpotCardHtml,fanHubRows,fanHubHtml};')();
const F=new Function(pure(subJs,'FAN-SUBMIT-LOGIC-START','FAN-SUBMIT-LOGIC-END')+
  ';return {fanSubmitValidate,fanSubmitSpot,fanSubmitText,fanSubmitIssueUrl};')();
const doc=JSON.parse(rd('data/fan-spots.json'));
const all=[...JSON.parse(rd('data/events.json')).events,
  ...JSON.parse(rd('data/founder-approved.json')).events.map(e=>e.legacy)];
const known=new Set(all.map(e=>e.id)), by=id=>all.find(e=>e.id===id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tt=(k,v)=>v?k.replace(/\{(\w+)\}/g,(s,x)=>String(v[x]??s)):k;
const NOW=new Date(2026,11,21,5,0);

// ---- 第一筆真資料 ----
const spots=L.validateFanSpots(doc);
t('真檔整份通過、恰 1 筆',Array.isArray(spots)&&spots.length===1);
const truck=spots[0];
t('餐車原帖/發布者/announced',truck.sourceUrl==='https://www.threads.com/@luxuvila/post/DgVL_oCGrY6'
  &&truck.publisher.includes('@luxuvila')&&truck.status==='announced'&&truck.kind==='free');
t('絕不編日期：date/starts/ends/place 全空',truck.date===null&&truck.startsAt===null&&truck.endsAt===null&&truck.placeText===null&&truck.dateTbd===true);
t('三場 eventIds 全是真活動',truck.eventIds.join()==='ive-encore-0129,ive-encore-0130,ive-encore-0131'
  &&truck.eventIds.every(i=>known.has(i)));
for(const id of truck.eventIds)
  t(id+' 詳情看得到餐車',L.fanSpotsBlockState(spots,by(id),NOW,known).spots?.[0]?.id===truck.id);
const card=L.fanSpotCardHtml(truck,esc,tt);
t('卡片明示日期待站子公告＋菜單＋50份＋微博條件',card.includes('日期待站子公告')&&card.includes('鯛魚燒')
  &&card.includes('50 份')&&card.includes('YoungFall_Archive')&&card.includes('地點當日公布'));
t('卡片無假確定日期時刻',!/2027-01-(29|30|31) \d\d:\d\d/.test(card));
const hub=L.fanHubHtml(L.fanHubRows(spots,all,NOW),esc,tt);
t('FanHub 三場都掛餐車',(hub.match(/圓秋 CP 站場館外免費餐車/g)||[]).length===3);
t('FanHub 每場有投稿按鈕（預選該場）',(hub.match(/data-fanhub-submit="/g)||[]).length===12
  &&hub.includes('data-fanhub-submit="ive-encore-0130"'));
t('安可結束後下架（2/1 後三場皆無）',truck.eventIds.every(id=>
  L.fanSpotsForEventFrom(spots,by(id),new Date('2027-02-01T01:00:00+09:00'),known).length===0));
t('1/31 當天仍在',L.fanSpotsForEventFrom(spots,by('ive-encore-0131'),new Date('2027-01-31T20:00:00+09:00'),known).length===1);
// schema 反例不放寬
const wrap=s=>({version:1,spots:s});
t('dateTbd 卻填 date 整份拒',L.validateFanSpots(wrap([{...truck,date:'2027-01-29'}]))===null);
t('dateTbd 無 expiresAt 整份拒',L.validateFanSpots(wrap([{...truck,expiresAt:null}]))===null);
t('dateTbd 無 eventIds 整份拒',L.validateFanSpots(wrap([{...truck,eventIds:null}]))===null);
t('eventIds 不含 eventId 整份拒',L.validateFanSpots(wrap([{...truck,eventIds:['ive-encore-0130','ive-encore-0131']}]))===null);
t('eventIds 重複整份拒',L.validateFanSpots(wrap([{...truck,eventIds:['ive-encore-0129','ive-encore-0129']}]))===null);
t('expiresAt 無時區整份拒',L.validateFanSpots(wrap([{...truck,expiresAt:'2027-02-01T00:00:00'}]))===null);

// ---- 投稿驗證 ----
const ids=all.map(e=>e.id);
const good={eventId:'ive-encore-0130',title:'俞真小卡 & 貼紙',kind:'free',conditions:'出示門票',
  sourceUrl:'https://www.threads.com/@x/post/abc?a=1&b=2',nickname:'@someone',placeText:'',timeText:'14:00 起'};
t('合法投稿通過',F.fanSubmitValidate(good,ids).ok);
for(const [name,patch,key] of [['缺物料',{title:'  '},'title'],['缺暱稱',{nickname:''},'nickname'],
  ['http',{sourceUrl:'http://x.com/p'},'sourceUrl'],['javascript:',{sourceUrl:'javascript:alert(1)'},'sourceUrl'],
  ['亂寫連結',{sourceUrl:'threads 帖子'},'sourceUrl'],['活動不存在',{eventId:'nope'},'eventId'],
  ['連結帶帳密',{sourceUrl:'https://u:p@x.com/p'},'sourceUrl']])
  t('投稿反例：'+name,F.fanSubmitValidate({...good,...patch},ids).errors.includes(key));
t('kind 亂值回退 free',F.fanSubmitValidate({...good,kind:'sale'},ids).value.kind==='free');
const v=F.fanSubmitValidate(good,ids).value;
const url=F.fanSubmitIssueUrl(v,'2027-01-30 IVE ENCORE','2026-12-21');
t('Issue 預填連結指向產品倉 new issue',url.startsWith('https://github.com/laicheukwan/chasing-app/issues/new?title='));
const q=new URL(url).searchParams;
t('URL 編碼可還原（含 & 與中文）',q.get('title')==='[FanHub 投稿] 俞真小卡 & 貼紙'
  &&q.get('body').includes('https://www.threads.com/@x/post/abc?a=1&b=2'));
const json=JSON.parse(q.get('body').split('```json\n')[1].split('\n```')[0]);
t('JSON 區塊可解析、verified=false、地點空=announced',json.eventId==='ive-encore-0130'&&json.verified===false
  &&json.status==='announced'&&json.placeText===null&&json.startsAt===null);
t('候選 JSON 過 fan-spots 整份驗證',L.validateFanSpots(wrap([json]))?.length===1);
t('時段不猜時區、進 note 待人工',json.note.includes('14:00 起')&&json.note.includes('審核'));
t('有地點=located',F.fanSubmitSpot({...v,placeText:'KSPO DOME 正門廣場'},'','2026-12-21').status==='located');
t('複製文字與 Issue body 同源',F.fanSubmitText(v,'2027-01-30 IVE ENCORE','2026-12-21')===q.get('body'));
t('表單 JS 無 fetch/XHR 上傳、無 inline onclick',!/fetch\(|XMLHttpRequest|sendBeacon/.test(subJs)&&!subJs.includes('onclick='));
t('複製三段回退（clipboard/execCommand/文字框）',subJs.includes('navigator.clipboard.writeText')
  &&subJs.includes("execCommand('copy')")&&subJs.includes('fsCopyFallback'));

// ---- 假按鈕審計回歸（不回潮） ----
const idx=rd('index.html'), sw=rd('sw.js'), lang=rd('assets/ui-v2-language.js');
t('無假同步計數/最近同步卡',!idx.includes('syncCount')&&!idx.includes('asideSync')&&!idx.includes('已同步'));
t('側邊欄是藝人篩選不是我的關注',idx.includes('藝人篩選')&&!idx.includes('我的關注'));
t('篩選 + 去藝人名錄',idx.includes(`onclick="switchPage('lineup')" aria-label="藝人名錄"`));
t('開票按鈕明示加入日曆非推送',idx.includes('開票加入日曆')&&!idx.includes('>開票提醒</button>'));
t('設定明示推送/留言/投票/交易/領取碼未開通（登入雲同步 2026-12-21 已真接）',idx.includes('推送提醒未開通')
  &&idx.includes('留言、投票、交易與領取碼未開通')&&!idx.includes('登入、雲端同步、留言'));
t('帳號區真接雲端（script+入口，非假按鈕）',idx.includes('assets/cloud-favorites.js')&&idx.includes('data-cloud-entry')&&idx.includes('cloudProfileEntry'));
t('詳情明示收藏未登入本機/登入同步、無推送',idx.includes('收藏：未登入只存這台裝置，登入後同步雲端'));
t('舉報明示未提供線上提交',idx.includes('目前未提供線上舉報或糾錯提交'));
t('舊 ugc/vote 路由封死',idx.includes('ugc:1, vote:1')&&idx.includes('#page-ugc, #page-vote'));
t('假後端函數全封（投稿舊/領取碼/交易/頻道/審核）',
  ['openPostModal','claimFreebie','useClaim','toggleJoinFanclub','handleAdminReview','openQrModal','openScanModal','decideThread']
  .every(fn=>idx.includes('"'+fn+'"')));
t('openModal 封假彈窗',/postModal\|contactModal\|reviewModal\|qrModal\|scanModal\|adminReview/.test(idx));
t('關注/提醒按鈕只在有真 provider 時渲染',rd('assets/r04-integration.js').includes("hasAction('setFollow')")
  &&rd('assets/ui-v2-coordination.js').includes("hasAction('setReminder')"));
t('無假成功 toast（可見路徑）',!idx.includes("toast('已同步")&&!idx.includes('提醒已開啟')&&!idx.includes('已送出舉報'));
t('投稿頂按鈕＋script 接線',idx.includes('fanhub-submit-main')&&idx.includes('assets/fanhub-submit.js'));
t('SW v16＋投稿 JS CORE',sw.includes("'chasing-v16'")&&sw.includes('fanhub-submit.js'));
const keys=['日期待站子公告','投稿這場的物料','＋ 投稿物料','去 GitHub 送出投稿 ↗','複製投稿文字','推送提醒未開通，本站不會發通知。要提醒請在活動詳情用「加入日曆」，由你的日曆 App 提醒。'];
t('四語關鍵鍵齊',keys.every(k=>lang.includes(JSON.stringify(k)+':[')),keys.filter(k=>!lang.includes(JSON.stringify(k)+':[')).join(','));
t('本機關注假按鈕已移除（只寫不讀）',/function showLocal\(\)\{[\s\S]{0,300}?return;/.test(rd('assets/catalog.mjs')));
t('157 筆保留',all.length===157);
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
