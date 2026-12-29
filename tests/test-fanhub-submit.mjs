// FanHub 超話帖子流＋登入即發（2026-12-21）：雲端 posts、目擊、圖片、SQL、登入彈窗、SW 提示。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const pure=(src,a,b)=>src.split(a)[1].split(b)[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const fanJs=rd('assets/fan-spots.js'), subJs=rd('assets/fanhub-submit.js'), cloudJs=rd('assets/cloud-favorites.js');
const L=new Function(pure(fanJs,'FAN-SPOTS-LOGIC-START','FAN-SPOTS-LOGIC-END')+
  ';return {validateFanSpots,fanSpotsBlockState,fanHubRows,fanFeedPosts,fanPostParseCloud,fanPostFromStatic,fanPostCardHtml,fanPostRelative};')();
const F=new Function(pure(subJs,'FAN-SUBMIT-LOGIC-START','FAN-SUBMIT-LOGIC-END')+
  ';return {fanPostValidate,fanPostRow,fanPostBlockedKind};')();
const doc=JSON.parse(rd('data/fan-spots.json'));
const all=[...JSON.parse(rd('data/events.json')).events,
  ...JSON.parse(rd('data/founder-approved.json')).events.map(e=>e.legacy)];
const known=new Set(all.map(e=>e.id)), by=id=>all.find(e=>e.id===id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tt=(k,v)=>v?k.replace(/\{(\w+)\}/g,(s,x)=>String(v[x]??s)):k;
const NOW=new Date(2026,11,21,5,0);
const spots=L.validateFanSpots(doc), truck=spots[0];
t('餐車真檔 1 筆、絕不編日期',spots.length===1&&truck.date===null&&truck.placeText===null&&truck.dateTbd===true);
t('全部流餐車只出現一次（編輯整理）',L.fanFeedPosts(spots,[],all,NOW).length===1
  &&L.fanFeedPosts(spots,[],all,NOW)[0].editorial===true);
t('篩三場任一場都看得到餐車',truck.eventIds.every(id=>L.fanFeedPosts(spots,[],all,NOW,id).length===1));
const card=L.fanPostCardHtml(L.fanPostFromStatic(truck),esc,tt,{now:NOW});
t('餐車卡：目錄行只露標題，展開後日期待公告+菜單+50份+原帖',
  card.includes('fan-post-title')&&!card.includes('fan-post-avatar')&&card.includes('日期待站子公告')
  &&card.includes('鯛魚燒')&&card.includes('50 份')&&card.includes('threads.com'));

// 發帖驗證：只有活動+一句話必填
const ids=all.map(e=>e.id);
t('只填活動+描述就能發',F.fanPostValidate({eventId:'ive-encore-0130',description:'俞真小卡 100 份，正門見'},ids).ok);
t('目擊不填地點時間也不卡死',F.fanPostValidate({eventId:'ive-encore-0130',description:'看到餐車了',reportType:'seen'},ids).ok);
t('缺描述擋',F.fanPostValidate({eventId:'ive-encore-0130',description:'  '},ids).errors.includes('description'));
t('活動不存在擋',F.fanPostValidate({eventId:'nope',description:'x'},ids).errors.includes('eventId'));
t('原帖可選、填了須 https',F.fanPostValidate({eventId:ids[0],description:'x',sourceUrl:''},ids).ok
  &&F.fanPostValidate({eventId:ids[0],description:'x',sourceUrl:'javascript:alert(1)'},ids).errors.includes('sourceUrl')
  &&F.fanPostValidate({eventId:ids[0],description:'x',sourceUrl:'https://u:p@x.com'},ids).errors.includes('sourceUrl'));
t('暱稱空有預設、類型亂值回退',F.fanPostValidate({eventId:ids[0],description:'x',reportType:'sale'},ids).value.nickname==='粉絲');
const v=F.fanPostValidate({eventId:'ive-encore-0130',description:'看到俞真手幅在派\n還剩很多',reportType:'seen',
  place:'KSPO DOME 正門廣場',timeText:'2027-01-30 14:20',nickname:'阿真'},ids).value;
const row=F.fanPostRow(v,'uid-1','https://x.supabase.co/storage/v1/object/public/fan-spots/uid-1/a.jpg');
t('insert 形狀：published 直接發/kind free/star_id/標題自動',row.status==='published'&&row.kind==='free'
  &&row.star_id==='ive-encore-0130'&&row.title==='看到俞真手幅在派'&&row.author_id==='uid-1'
  &&row.meet_where.includes('正門')&&row.deal_type==='free');
const b=JSON.parse(row.body);
t('body v1：目擊+時間+圖+暱稱',b.v===1&&b.reportType==='seen'&&b.seenAt==='2027-01-30 14:20'
  &&b.imageUrl.includes('fan-spots/uid-1')&&b.nickname==='阿真'&&b.sourceUrl===null);
t('trigger 擋下可辨識（不假成功）',F.fanPostBlockedKind('新增的帖子必須先經過審核')==='not-open'
  &&F.fanPostBlockedKind('Bucket not found')==='no-bucket'&&subJs.includes('沒有假裝發出')&&!subJs.includes("status:'pending'"));

// 雲端帖解析+卡+排序+刪除權
const cloudRow={id:'p1',author_id:'uid-1',kind:'free',star_id:'ive-encore-0130',title:row.title,body:row.body,
  status:'published',deal_type:'free',meet_where:row.meet_where,meet_time:row.meet_time,created_at:'2026-12-21T04:30:00Z'};
const post=L.fanPostParseCloud(cloudRow);
const pc=L.fanPostCardHtml(post,esc,tt,{now:new Date('2026-12-21T05:00:00Z'),own:true,eventLabel:'01-30 IVE'});
t('雲端卡：目錄行只露標題，展開後大圖+目擊時間+地點+場次+刪鈕',
  pc.includes('fan-post-title')&&!pc.includes('fan-post-avatar')&&pc.includes('fan-post-img')
  &&pc.includes('目擊時間 2027-01-30 14:20')&&pc.includes('正門廣場')
  &&pc.includes('01-30 IVE')&&pc.includes('data-fan-delete="p1"'));
t('別人的帖無刪鈕、無原帖不掛死連結',!L.fanPostCardHtml(post,esc,tt,{now:NOW}).includes('data-fan-delete')
  &&!pc.includes('查看原帖'));
t('相對時間',L.fanPostRelative('2026-12-21T04:59:30Z',new Date('2026-12-21T05:00:00Z'),tt)==='剛剛'
  &&L.fanPostRelative('2026-12-21',NOW,tt)==='2026-12-21');
t('流最新在前、pending/未知場不進',(()=>{const f=L.fanFeedPosts(spots,[cloudRow,
  {...cloudRow,id:'p2',status:'pending'},{...cloudRow,id:'p3',star_id:'nope',body:JSON.stringify({v:1,eventId:'nope',description:'x'})}],all,NOW);
  return f.length===2&&f[0].id==='p1';})());
t('雲端 XSS/假圖連結擋',(()=>{const x=L.fanPostParseCloud({...cloudRow,body:JSON.stringify({v:1,eventId:'ive-encore-0130',
  description:'<script>1</script>',imageUrl:'javascript:alert(1)',sourceUrl:'http://x.com',nickname:'<b>n</b>'})});
  const h=L.fanPostCardHtml(x,esc,tt,{now:NOW}); return !h.includes('<script>')&&!h.includes('javascript:')&&!h.includes('<b>n</b>');})());

// 接線：登入彈窗/我的頂部/圖片/刪除/SW/SQL
t('未登入點發帖直接彈登入、登入後回來',subJs.includes("openAuth(()=>open(eventId,checkin))")&&cloudJs.includes('cloudAuthModal')&&cloudJs.includes('authCallback'));
t('我的頁頭像登入層+登入後層內登出',cloudJs.includes('data-me-open')&&cloudJs.includes('點頭像登入，同步收藏與暱稱')&&cloudJs.includes('openAccountLayer')&&cloudJs.includes("data-cloud-action=\"signout\""));
t('圖片壓縮 max1600/jpeg/3MB+預覽',subJs.includes('1600')&&subJs.includes("'image/jpeg'")&&subJs.includes('3*1024*1024')&&subJs.includes('fsImagePreview'));
t('Storage 自己資料夾+publishable+Bearer',cloudJs.includes("/storage/v1/object/fan-spots/")&&cloudJs.includes("session.user.id+'/'")&&cloudJs.includes('uploadFanImage'));
t('刪除走 PATCH closed+deleted_at+自己過濾',fanJs.includes("status:'closed',deleted_at")&&fanJs.includes('&author_id=eq.'));
t('雲端失敗不擋靜態',fanJs.includes('雲端帖子暫時載入不了')&&fanJs.includes('failed:true'));
t('無私聊按鈕',!fanJs.includes('私聊')&&!subJs.includes('私聊'));
t('無 GitHub 投稿殘留',!/github\.com\/laicheukwan\/chasing-app\/issues|去 GitHub|需 GitHub/.test(subJs+fanJs+rd('index.html')));
const sql=rd('docs/fanhub-cloud.sql');
t('SQL：bucket 3MB 圖片+自己資料夾+grants+guard published/postgres',sql.includes("'fan-spots'")&&sql.includes('3145728')
  &&sql.includes('storage.foldername')&&sql.includes('grant insert, update')
  &&sql.includes("'published','pending'")&&sql.includes("'postgres','supabase_admin','service_role'")
  &&sql.includes('不允許轉移帖子作者')&&sql.includes('on conflict'));
t('SW 新版提示真刷新',rd('index.html').includes('有新版，點此刷新')&&rd('index.html').includes('location.reload()')&&rd('sw.js').includes('SKIP_WAITING'));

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
t('假後端函數已刪除（投稿舊/領取碼/交易/頻道/審核）',
  ['openPostModal','claimFreebie','useClaim','toggleJoinFanclub','handleAdminReview','openQrModal','openScanModal','decideThread',
   'renderVotes','renderUGC','SCRAPE_POOL','VENUE_GEO','qrCodeSvg']
  .every(fn=>!idx.includes('function '+fn)&&!idx.includes('const '+fn)));
t('openModal 封假彈窗',/postModal\|contactModal\|reviewModal\|qrModal\|scanModal\|adminReview/.test(idx));
t('關注/提醒按鈕只在有真 provider 時渲染',rd('assets/r04-integration.js').includes("hasAction('setFollow')")
  &&rd('assets/ui-v2-coordination.js').includes("hasAction('setReminder')"));
t('無假成功 toast（可見路徑）',!idx.includes("toast('已同步")&&!idx.includes('提醒已開啟')&&!idx.includes('已送出舉報'));
t('發帖頂按鈕＋script 接線',idx.includes('fanhub-submit-main')&&idx.includes('assets/fanhub-submit.js'));
t('SW 快取版本＋投稿 JS CORE',currentCache(sw)&&sw.includes('fanhub-submit.js'));
const keys=['日期待站子公告','發這場的物料帖','＋ 發帖','我派發','我看到的','編輯整理','登入 / 註冊','有新版，點此刷新','推送提醒未開通，本站不會發通知。要提醒請在活動詳情用「加入日曆」，由你的日曆 App 提醒。'];
t('四語關鍵鍵齊',keys.every(k=>lang.includes(JSON.stringify(k)+':[')),keys.filter(k=>!lang.includes(JSON.stringify(k)+':[')).join(','));
t('本機關注假按鈕屍體已刪',!rd('assets/catalog.mjs').includes('showLocal'));
t('現行 ID＋簽核 5',matchesRoster(all,'combined'));
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
