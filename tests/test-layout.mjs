// 佈局修正＋FanHub 測試（2026-12-21）：側邊欄／手機底欄結構、FanHub 彙總純函數、舊 ugc 不復活。
import {readFileSync} from 'node:fs';
const R=new URL('../',import.meta.url), rd=p=>readFileSync(new URL(p,R),'utf8');
let n=0,f=0; const t=(name,c,x='')=>{n++;console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`);if(!c)f++;};
const html=rd('index.html'), css=rd('assets/layout.css'), js=rd('assets/fan-spots.js'),
  lang=rd('assets/ui-v2-language.js'), sw=rd('sw.js');
const events=JSON.parse(rd('data/events.json')).events;
const founder=JSON.parse(rd('data/founder-approved.json'));
const all=[...events,...founder.events.map(e=>e.legacy)];
const pure=js.split('FAN-SPOTS-LOGIC-START')[1].split('FAN-SPOTS-LOGIC-END')[0].split('\n').slice(1).join('\n').replace(/\/\/[^\n]*$/,'');
const L=new Function(pure+';return {fanHubRows,fanHubHtml,validateFanSpots};')();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tt=(k,v)=>v?k.replace(/\{(\w+)\}/g,(s,x)=>String(v[x]??s)):k;
const NOW=new Date(2026,11,21,2,0);

// 載入順序：layout.css 必須在 coordination 之後（根因就是後載入蓋掉底欄）
t('layout.css 最後載入',html.indexOf('assets/layout.css')>html.indexOf('assets/ui-v2-coordination.css')
  &&html.indexOf('assets/layout.css')>html.indexOf('assets/r04.css'));
t('viewport-fit=cover（iOS 安全區才有值）',html.includes('viewport-fit=cover'));
t('頂部主導航關閉',css.includes('.r04-global-nav{display:none!important}'));

// 手機底欄
const tabbar=html.split('<nav class="tabbar"')[1].split('</nav>')[0];
const tabs=[...tabbar.matchAll(/data-tab="(\w+)"/g)].map(m=>m[1]);
t('底欄 5 格 首頁/時間軸/場館/FanHub/我的',tabs.join()=== 'discover,calendar,spots,fanhub,profile',tabs.join());
t('底欄每格有圖標＋標籤',(tabbar.match(/<svg/g)||[]).length===5&&(tabbar.match(/data-ui-text/g)||[]).length>=5);
t('底欄 fixed 底部＋安全區',/@media\(max-width:768px\)[\s\S]*\.tabbar\{display:block!important;position:fixed;left:0;right:0;bottom:0/.test(css)
  &&css.includes('padding-bottom:env(safe-area-inset-bottom)'));
t('觸控 ≥44px',css.includes('min-height:56px')&&css.includes('height:64px'));
t('內容底部留白不被遮',css.includes('padding-bottom:calc(92px + env(safe-area-inset-bottom))'));
t('當前頁品牌色 #567ACE',css.includes('.tabbar button.active{color:#567ACE}'));
t('設定/藝人高亮我的',html.includes("page==='settings'||page==='lineup'?'profile':page"));
t('MY PLAN 有設定＋藝人＋FanHub 明顯入口',html.includes('class="plan-links"')
  &&/plan-links[\s\S]{0,900}switchPage\('settings'\)[\s\S]{0,900}switchPage\('lineup'\)[\s\S]{0,900}switchPage\('fanhub'\)/.test(html));

// 桌面側邊欄
const aside=html.split('<aside class="sidebar"')[1].split('</aside>')[0];
const navPages=[...aside.matchAll(/data-page="(\w+)"/g)].map(m=>m[1]);
t('側邊欄全導航＋設定在最後',navPages.join()==='discover,lineup,calendar,spots,fanhub,profile,settings',navPages.join());
t('設定釘側邊欄底部',css.includes('.sidebar-settings{margin-top:auto')&&aside.includes('sidebar-settings'));
t('桌面側邊欄顯示、頂欄隱藏',/@media\(min-width:769px\)[\s\S]*\.sidebar\{display:flex!important/.test(css)
  &&/@media\(min-width:769px\)[\s\S]*\.topbar\{display:none\}/.test(css));
t('桌面底欄隱藏／手機側邊欄隱藏',css.includes('.tabbar{display:none!important}')&&css.includes('.sidebar{display:none!important}'));

// FanHub 真頁，舊假後端不復活
t('page-fanhub 存在＋彙總容器',html.includes('id="page-fanhub"')&&html.includes('id="fanhubList"'));
const hubSec=html.split('id="page-fanhub"')[1].split('</section>')[0];
t('投稿真按鈕（GitHub 渠道明示需帳號）',hubSec.includes('data-fanhub-submit=""')&&hubSec.includes('需 GitHub 帳號')&&!hubSec.includes('投稿渠道準備中'));
t('fanhub 路由已解封',!html.includes('fanhub:1'));
t('舊 ugc/vote 仍停用',html.includes('ugc:1, vote:1')&&html.includes('#page-ugc, #page-vote'));
t('無 data-view=fanhub（會被 Stage-1 CSS 隱藏）',!html.includes('data-view="fanhub"')||html.split('data-view="fanhub"').length===2);
t('switchPage 進 fanhub 渲染',js.includes("if(page==='fanhub')mountHub()"));

// 彙總純函數（真資料，物料初始空）
const rows=L.fanHubRows([],all,NOW);
t('未來活動全列（12 場）',rows.length===12,String(rows.length)+' '+rows.map(r=>r.ev.id).join(','));
t('按日期排序',rows.every((r,i)=>!i||rows[i-1].dates[0]<=r.dates[0]));
t('含 aespa 多日＋NAYEON',rows.some(r=>r.ev.id==='aespa-japan-dome-2027-general'&&r.dates.length===4)
  &&rows.some(r=>r.ev.id==='nayeon-mg-tokyo-20270123'));
t('過去活動不列',rows.every(r=>r.dates[r.dates.length-1]>='2026-12-21'));
let h=L.fanHubHtml(rows,esc,tt);
t('每場誠實空態',(h.match(/這場還沒有物料點。/g)||[]).length>=12);
t('標題可開詳情',h.includes('data-open-detail="ive-encore-0129"'));
t('安全口徑在彙總頁',h.includes('只列公開地標'));
t('多日顯示日期範圍',h.includes('2027-03-06 – 2027-04-04'));
t('無未來活動空態',L.fanHubHtml([],esc,tt).includes('目前沒有未來活動'));

// fixture 卡片（只在測試內）
const base={id:'fx-1',eventId:'ive-encore-0129',sessionId:null,date:null,publisher:'@fixture',
  sourceUrl:'https://example.com/p/1',title:'範例小卡 <b>x</b>',member:null,quantity:50,kind:'free',
  conditions:'出示門票',status:'announced',placeText:null,startsAt:null,endsAt:null,timezone:null,
  verified:true,updatedAt:'2026-12-21',lat:null,lng:null};
const rows2=L.fanHubRows([base,{...base,id:'fx-2',status:'located',placeText:'正門廣場（範例）',title:'範例手幅'}],all,NOW);
h=L.fanHubHtml(rows2,esc,tt);
t('有物料場顯示卡＋筆數',h.includes('2 筆物料')&&h.includes('地點當日公布')&&h.includes('正門廣場'));
t('其他場仍空態',(h.match(/data-fanhub-event/g)||[]).length===12);
t('XSS 轉義',!h.includes('<b>x</b>')&&h.includes('&lt;b&gt;'));
t('未知 eventId 不串場',L.fanHubRows([{...base,eventId:'nope'}],all,NOW).every(r=>!r.spots.length));

// 四語＋SW
for(const k of ['FanHub 物料','我的','這場還沒有物料點。','怎麼投稿','{count} 筆物料'])
  t('四語鍵 '+k,lang.includes(JSON.stringify(k)+':['));
t('SW v16＋layout.css CORE',sw.includes("'chasing-v16'")&&sw.includes('./assets/layout.css'));
t('157 筆保留',all.length===157,String(all.length));
console.log(`\n${n-f}/${n}`); process.exit(f?1:0);
