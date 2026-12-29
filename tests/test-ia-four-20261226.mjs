// IA 四格改造（2026-12-26）：底欄 首頁/活動/FanHub/我的；活動三視圖；我的行式目錄；設定收口。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const html = rd('index.html'), css = rd('assets/layout.css'), sw = rd('sw.js');
const r04 = rd('assets/r04-integration.js'), lang = rd('assets/ui-v2-language.js');
const fan = rd('assets/fan-spots.js'), cloud = rd('assets/cloud-favorites.js');

const tabbar = html.split('<nav class="tabbar"')[1].split('</nav>')[0];
const tabs = [...tabbar.matchAll(/data-tab="(\w+)"/g)].map(m => m[1]);
t('底欄四格順序', tabs.join() === 'discover,calendar,fanhub,profile', tabs.join());
t('底欄四語標籤', tabbar.includes('data-ui-text="首頁"') && tabbar.includes('data-ui-text="活動"')
  && tabbar.includes('data-ui-text="FanHub"') && tabbar.includes('data-ui-text="我的"'));

const home = html.split('id="page-discover"')[1].split('id="page-lineup"')[0];
t('首頁保留搜尋藝人行篩選票根與列表',
  home.includes('id="searchInput"') && home.includes('id="homeArtistRow"')
  && home.includes('id="filterStar"') && home.includes('id="nextDeadlineBar"')
  && home.includes('id="eventList"'));
t('藝人行查看全部進名錄',
  home.includes('data-ui-text="查看全部"') && home.includes('onclick="switchPage(\'lineup\')"')
  && html.includes('id="page-lineup"'));

const events = html.split('id="page-calendar"')[1].split('id="page-fanhub"')[0];
t('活動三視圖 日曆/時間軸/地圖',
  events.includes('data-events-view="calendar"') && events.includes('data-events-view="timeline"')
  && events.includes('data-events-view="map"') && events.includes('id="calGrid"')
  && events.includes('id="calDeadline"') && events.includes('month-layout cal-e3')
  && events.includes('id="r04TimelinePanel"') && events.includes('id="r04VenueMap"')
  && events.includes('id="r04SpotList"') && events.includes('id="r04SpotCount"')
  && html.includes('id="page-calendar"') && html.includes('class="page edition" id="page-calendar"'));
t('場館不再獨立頁', !html.includes('id="page-spots"') && html.includes("page==='spots'")
  && html.includes("window.__chasingEventsView = 'map'"));
t('地圖視圖才掛場館渲染', r04.includes("__chasingEventsView||'timeline')==='map'"));

t('FanHub 獨立頁保留 E3 刊頭與投稿入口', html.includes('id="page-fanhub"') && html.includes('data-fanhub-submit')
  && html.includes('id="fanhubList"') && html.includes('class="page edition" id="page-fanhub"')
  && html.includes('edition-mast'));

const me = html.split('id="page-profile"')[1].split('id="page-settings"')[0];
t('我的頁居中頭像＋三格快捷＋行式列表',
  me.includes('class="me-hero"') && me.includes('id="meAvatar"')
  && me.includes('class="me-quick-grid"') && me.includes('data-me-panel="saved"')
  && me.includes('data-me-panel="posts"') && me.includes('data-me-panel="messages"')
  && me.includes('id="meMsgBadge"') && me.includes('data-me-panel="tips"')
  && me.includes('data-me-panel="checkins"') && !me.includes('id="meThemeSwitch"')
  && me.includes('data-ui-text="設定"'));
t('我的收藏是唯一入口且列表不在目錄首屏',
  me.includes('data-me-panel="saved"') && me.includes('id="mePanelSaved"') && me.includes('id="r04PlanList"')
  && html.split('id="meHome"')[1].split('id="mePanelSaved"')[0].includes('data-ui-text="我的收藏"')
  && !html.split('id="page-settings"')[1].includes('r04PlanList'));
t('刪四方塊', !html.includes('class="plan-links"'));
t('未登入引導且打卡不放假資料',
  me.includes('id="meLoginGuide"') && html.includes('請先登入再查看打卡。')
  && html.includes('目前沒有打卡紀錄。本站尚未開通現場打卡。')
  && fan.includes('請先登入再查看我的帖子。') && fan.includes('mountOwnPosts'));

const settings = html.split('id="page-settings"')[1].split('<nav class="tabbar"')[0];
t('設定保留語言關於登出與註銷掛點',
  html.includes('class="page edition" id="page-settings"')
  && settings.includes('id="settingsAvatar"') && settings.includes('id="languageTabs"')
  && settings.includes('id="uiV2Language"')
  && settings.includes('value="zh-Hant"') && settings.includes('value="zh-Hans"')
  && settings.includes('value="en"') && settings.includes('value="ko"')
  && settings.includes('data-ui-text="關於 CHASING"') && settings.includes('id="settingsLogout"')
  && settings.includes('id="settingsDeleteAccount"'));
t('設定可登出', cloud.includes('signOut') && cloud.includes('settingsLogout'));

t('直角無圓角與少線樣式', /\.theme-picker-opt\{[^}]*border-radius:0/.test(css) && css.includes('border-radius:50%')
  && css.includes('.e3-view-switch button.is-on{color:var(--ink)'));
t('新詞條四語', ['查看全部', '日曆', '地圖', '我的收藏', '我的帖子', '我的打卡', '關於', '帳號編輯']
  .every(k => lang.includes(JSON.stringify(k) + ':[')));
t('SW 快取版本', currentCache(sw) && !sw.includes("'chasing-v40'"));
t('核對現行活動 ID 集合', matchesRoster(JSON.parse(rd('data/events.json')).events,'legacy'));

console.log(`\n${n - f}/${n}`);
process.exit(f ? 1 : 0);
