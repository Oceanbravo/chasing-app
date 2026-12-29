// 佈局修正＋FanHub 測試（2026-12-21）：側邊欄／手機底欄結構、FanHub 彙總純函數、舊 ugc 不復活。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const html=rd('index.html'), css=rd('assets/layout.css'), js=rd('assets/fan-spots.js'),
  lang=rd('assets/ui-v2-language.js'), sw=rd('sw.js');
const events=JSON.parse(rd('data/events.json')).events;
const founder=JSON.parse(rd('data/founder-approved.json'));
const all=[...events,...founder.events.map(e=>e.legacy)];
const pure=js.split('FAN-SPOTS-LOGIC-START')[1].split('FAN-SPOTS-LOGIC-END')[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const L=new Function(pure+';return {fanHubRows,fanFeedPosts,fanPostCardHtml,validateFanSpots};')();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tt=(k,v)=>v?k.replace(/\{(\w+)\}/g,(s,x)=>String(v[x]??s)):k;
const NOW=new Date('2026-12-23T02:00:00+08:00');

// 載入順序：layout.css 必須在 coordination 之後（根因就是後載入蓋掉底欄）
t('layout.css 最後載入',html.indexOf('assets/layout.css')>html.indexOf('assets/ui-v2-coordination.css')
  &&html.indexOf('assets/layout.css')>html.indexOf('assets/r04.css'));
t('viewport-fit=cover（iOS 安全區才有值）',html.includes('viewport-fit=cover'));
t('頂部主導航關閉',css.includes('.r04-global-nav{display:none!important}'));

// 手機底欄
const tabbar=html.split('<nav class="tabbar"')[1].split('</nav>')[0];
const tabs=[...tabbar.matchAll(/data-tab="(\w+)"/g)].map(m=>m[1]);
t('底欄 4 格 首頁/活動/FanHub/我的',tabs.join()=== 'discover,calendar,fanhub,profile',tabs.join());
t('底欄每格有標籤＋細星號掛點',(tabbar.match(/e3-tab-star/g)||[]).length===4&&(tabbar.match(/data-ui-text/g)||[]).length>=4);
t('底欄無場館獨立格、FanHub 獨立一格',!tabbar.includes('data-tab="spots"')&&tabbar.includes('data-tab="fanhub"')
  &&css.includes('repeat(4,minmax(0,1fr))'));
t('底欄 fixed 底部＋安全區',/@media\(max-width:768px\)[\s\S]*\.tabbar\{display:block!important;position:fixed;left:0;right:0;bottom:0/.test(css)
  &&css.includes('padding-bottom:env(safe-area-inset-bottom)'));
t('觸控 ≥44px',css.includes('min-height:56px')&&css.includes('height:64px'));
t('內容底部留白不被遮',css.includes('padding-bottom:calc(92px + env(safe-area-inset-bottom))'));
t('當前頁墨黑',css.includes('.tabbar button.active{color:var(--ink,#16130E)}')&&css.includes('.tabbar button.active{color:var(--ink)}'));
t('設定高亮我的、藝人高亮首頁、舊場館進活動地圖',html.includes("if(page==='lineup') return 'discover'")
  &&html.includes("if(page==='spots') return 'calendar'")
  &&html.includes("if(page==='settings') return 'profile'"));
const profile=html.split('id="page-profile"')[1].split('id="page-settings"')[0];
const grid=profile.split('class="me-quick-grid"')[1].split('</nav>')[0];
t('我的頁三個快捷入口，收藏唯一，設定留在行列表',
  [...grid.matchAll(/data-me-panel="([^"]+)"/g)].map(m=>m[1]).join() === 'saved,posts,messages'
  &&profile.split('data-me-panel="saved"').length===2&&grid.includes('data-ui-text="我的收藏"')
  &&profile.split('class="me-row-list"')[1].includes("onclick=\"switchPage('settings')\"")
  &&!html.includes('class="plan-links"')&&!html.includes('id="page-spots"'));

// 桌面側邊欄
const aside=html.split('<aside class="sidebar"')[1].split('</aside>')[0];
const navPages=[...aside.matchAll(/data-page="(\w+)"/g)].map(m=>m[1]);
t('側邊欄四格＋設定在最後',navPages.join()==='discover,calendar,fanhub,profile,settings',navPages.join());
t('設定釘側邊欄底部',css.includes('.sidebar-settings{margin-top:auto')&&aside.includes('sidebar-settings'));
t('桌面側邊欄顯示、頂欄隱藏',/@media\(min-width:769px\)[\s\S]*\.sidebar\{display:flex!important/.test(css)
  &&/@media\(min-width:769px\)[\s\S]*\.topbar\{display:none\}/.test(css));
t('桌面底欄隱藏／手機側邊欄隱藏',css.includes('.tabbar{display:none!important}')&&css.includes('.sidebar{display:none!important}'));

// FanHub 真頁，舊假後端不復活
t('page-fanhub 存在＋彙總容器',html.includes('id="page-fanhub"')&&html.includes('id="fanhubList"'));
const hubSec=html.split('id="page-fanhub"')[1].split('</section>')[0];
t('發帖真按鈕（郵箱登入即發，無 GitHub）',hubSec.includes('data-fanhub-submit=""')&&hubSec.includes('data-ui-text="發帖"')&&rd('assets/fanhub-submit.js').includes('openAuth(()=>open(eventId,checkin))')&&!hubSec.includes('GitHub'));
t('fanhub 路由已解封',!html.includes('fanhub:1'));
t('舊 ugc/vote 仍停用',html.includes('ugc:1, vote:1')&&html.includes('#page-ugc, #page-vote'));
t('無 data-view=fanhub（會被 Stage-1 CSS 隱藏）',!html.includes('data-view="fanhub"')||html.split('data-view="fanhub"').length===2);
t('switchPage 進 fanhub 渲染',js.includes("if(page==='fanhub')mountHub()"));

// 彙總純函數（真資料，物料初始空）
const rows=L.fanHubRows([],all,NOW);
t('未來活動全列（含東京和澳門）',matchesRoster(rows.map(r=>r.ev),'upcomingDec23'),String(rows.length)+' '+rows.map(r=>r.ev.id).join(','));
t('按日期排序',rows.every((r,i)=>!i||rows[i-1].dates[0]<=r.dates[0]));
t('含 aespa 四場各一筆＋NAYEON',rows.filter(r=>r.ev.star==='aespa').length===4
  &&rows.some(r=>r.ev.id==='aespa-20270404-synk-complaexity-japan-osaka')
  &&rows.some(r=>r.ev.id==='nayeon-mg-tokyo-20270123'));
t('過去活動不列',rows.every(r=>r.dates[r.dates.length-1]>='2026-12-21'));
t('全部流空（無帖）',L.fanFeedPosts([],[],all,NOW).length===0);
t('chips/空態/安全口徑在 runtime',js.includes('data-fan-type')&&js.includes('data-fan-group')&&js.includes('data-fan-member')&&js.includes('暫時沒有符合條件的帖子')&&js.includes('只寫公開地標'));
t('大阪場在 rows（以前找不到）',rows.find(r=>r.ev.id==='aespa-20270403-synk-complaexity-japan-osaka').dates.join()==='2027-04-03');

// fixture 卡片（只在測試內）
const base={id:'fx-1',eventId:'ive-encore-0129',sessionId:null,date:null,publisher:'@fixture',
  sourceUrl:'https://example.com/p/1',title:'範例小卡 <b>x</b>',member:null,quantity:50,kind:'free',
  conditions:'出示門票',status:'announced',placeText:null,startsAt:null,endsAt:null,timezone:null,
  verified:true,updatedAt:'2026-12-21',lat:null,lng:null};
const feed=L.fanFeedPosts([base,{...base,id:'fx-2',status:'located',placeText:'正門廣場（範例）',title:'範例手幅'}],[],all,NOW);
let h=feed.map(x=>L.fanPostCardHtml(x,esc,tt,{now:NOW,eventLabel:'01-29 IVE'})).join('');
t('流有兩帖＋目錄行只露標題',feed.length===2&&h.includes('範例小卡')&&h.includes('範例手幅')&&h.includes('fan-post-title')&&!h.includes('fan-post-avatar'));
const summary=L.fanPostCardHtml(feed[0],esc,tt,{directory:true}).split('fan-post-detail')[0];
t('目錄標題單行，帶作者與日期，內容仍收合',summary.includes('fan-summary')&&summary.includes('@fixture')&&summary.includes('12.21')
  &&summary.includes('aria-expanded="false"')&&css.includes('white-space:nowrap;text-overflow:ellipsis'));
const later=new Date('2028-01-01T12:00:00Z');
t('過期物料僅目錄保留，詳情下架',L.fanFeedPosts([base],[],all,later,'',true)[0]?.ended===true
  &&L.fanFeedPosts([base],[],all,later,base.eventId).length===0);
t('篩別場無帖',L.fanFeedPosts([base],[],all,NOW,'ive-encore-0130').length===0);
t('XSS 轉義',!h.includes('<b>x</b>')&&h.includes('&lt;b&gt;'));
t('未知 eventId 不串場',L.fanFeedPosts([{...base,eventId:'nope'}],[],all,NOW).length===0);
t('我的頁最頂登入入口在目錄前',profile.includes('id="cloudProfileEntry"')
  &&profile.indexOf('id="cloudProfileEntry"')<profile.indexOf('class="me-quick-grid"')
  &&profile.indexOf('class="me-quick-grid"')<profile.indexOf('class="me-row-list"'));
t('SW 新版提示＋SKIP_WAITING',html.includes('有新版，點此刷新')&&html.includes('updatefound')&&sw.includes('SKIP_WAITING'));

// 四語＋SW
for(const k of ['FanHub 物料','我的','怎麼發帖','＋ 發帖','有新版，點此刷新'])
  t('四語鍵 '+k,lang.includes(JSON.stringify(k)+':['));
t('全部狀態水印預設隱藏', html.includes('id="homeWatermark"') && html.includes('id="homeWatermark" aria-hidden="true" hidden')
  && html.includes('if(!artist)') && html.includes('mark.hidden = true') && !html.includes("artist || '*'"));
t('日期列加寬且與標題留 12px', css.includes('grid-template-columns:96px minmax(0,1fr);gap:12px')
  && css.includes('#page-discover .ui-v2-home-date{width:96px;min-width:96px'));
t('票根算不準倒計時不顯示未知', html.includes("remain ? '<span class=\"e3-ticket-remain\"")
  && !html.includes("escapeHtml(hit.node.timezone)"));
t('首頁列表狀態三檔且無待核', html.includes("uiT('待確認')") && html.includes("return { text: uiT('已核'), kind:'ok' }")
  && !html.includes("return { text: uiT('待核'), kind:'pending' }"));
t('桌面內容容器 1080 且水印跟容器寬',css.includes('max-width:1080px')&&html.includes('function watermarkBoxWidth')
  &&html.includes('watermarkBoxWidth()')&&!html.includes('vw * 0.20')
  &&!css.includes('.content,.page,.e3-folio'));
t('我的頁 96px 頭像、可登入、未登入同步提示',
  /data-me-open aria-label="登入 \/ 註冊">\s*<span class="me-avatar" id="meAvatar"/.test(profile)
  &&profile.includes('id="meNickname" data-ui-text="未登入"')
  &&profile.includes('登入後可同步收藏、查看線索、帖子與消息。未登入不展示假資料。')
  &&/#page-profile \.me-avatar\{\s*width:96px;\s*height:96px;/.test(css));
t('設定頁去掉帳號三鈕表單',!html.includes('id="cloudEmail"')&&!html.includes('選擇頭像')&&!html.includes('id="uiV2Account"')&&html.includes('id="profileFollows"'));
t('側欄藝人改文字加細星號、無藍圓頭像',html.includes('star-row ${on?\'active\':\'\'}')
  &&html.includes('${on?\'<span class="e3-star">*</span>\':\'\'}')
  &&!html.includes('id="starList"')===false
  &&css.includes('.star-row .avatar{display:none}'));
t('首頁順序：刊頭後接核實行，藝人行在搜尋框下、篩選常顯', (() => {
  const page = html.split('id="page-discover"')[1].split('id="page-lineup"')[0];
  const order = ['e3-folio','e3-mast','e3-tagline','homeLangBtn','dataUpdatedAt','nextDeadlineBar','searchInput','homeArtistRow','filterStar','filterScope','filterTime','typeFilters','favoritesOnly','resetEventFilters()','eventList'];
  let last = -1;
  for (const key of order) {
    const i = page.indexOf(key);
    if (i < 0 || i < last) return false;
    last = i;
  }
  return !page.includes('ui-v2-filters"><summary') && !page.includes('data-ui-text="篩選"')
    && page.includes('id="homeArtistRow"') && page.includes('id="filterStar"')
    && page.includes('id="favoritesOnly"') && page.includes('清除篩選');
})());
t('藝人行熱區與橫滑', css.includes('.e3-artist{') && css.includes('min-height:44px') && css.includes('min-width:44px')
  && css.includes('.e3-artists{') && css.includes('overflow-x:auto'));
t('藝人行與全部藝人下拉同步', html.includes('function syncStarSelect()')
  && html.includes('function pickStarFromSelect()')
  && html.includes("sel.value = state.filterStars.length === 1 ? state.filterStars[0] : ''")
  && html.includes('syncStarSelect();')
  && html.includes('renderHomeChrome();'));
t('票根只取當前藝人未來截止，無節點則 hidden', html.includes('function homeDeadlinePool()')
  && html.includes('renderNextDeadlineBar(homeDeadlinePool())')
  && html.includes('eventMatchesStarFilter(e)')
  && html.includes("if(!hit){ bar.hidden = true; bar.innerHTML = '';")
  && css.includes('.e3-ticket[hidden]{display:none}'));
t('SW 快取版本＋layout.css CORE',currentCache(sw)&&sw.includes('./assets/layout.css')&&!sw.includes("'chasing-v40'"));
t('深色漸變固定層（iOS 不用 background-attachment:fixed）',css.includes('html[data-theme="dark"] body::before')&&css.includes('position:fixed;inset:0;z-index:-1')&&!css.includes('background-attachment:fixed;'));
t('現行 ID＋簽核 5',matchesRoster(all,'combined'),String(all.length));
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
