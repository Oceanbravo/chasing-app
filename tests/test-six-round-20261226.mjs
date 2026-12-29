// 六件套驗收測試（2026-12-26）：時間軸預設全部+獨立藝人篩選、活動預設時間軸、
// 底欄「我的」未讀紅點、應用內通知橫幅、深色模式真接+手繪SVG三選、Google登入。
import {currentCache} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const html = rd('index.html');
const css = rd('assets/layout.css');
const r04 = rd('assets/r04-integration.js');
const me = rd('assets/me-settings.js');
const cloud = rd('assets/cloud-favorites.js');
const sw = rd('sw.js');

// 1. 時間軸預設全部藝人，頂部藝人選擇不跟首頁連動
t('時間軸預設 all 且有獨立藝人選擇列',
  r04.includes("let timelineStar='all'")
  && r04.includes('xy-artists')
  && r04.includes('data-timeline-star=')
  && !r04.includes('state.star'));

// 2. 活動頁預設打開時間軸視圖
const cal = html.split('id="page-calendar"')[1].split('id="page-fanhub"')[0];
t('活動頁預設時間軸視圖',
  html.includes("window.__chasingEventsView || 'timeline'")
  && cal.includes('class="is-on" role="tab" aria-selected="true" data-events-view="timeline"')
  && cal.includes('id="eventsViewCalendar" class="events-view" hidden')
  && cal.includes('id="eventsViewTimeline" class="events-view"'));

// 3. 底欄「我的」未讀紅點角標，與消息中心同步
const tabbar = html.split('<nav class="tabbar"')[1].split('</nav>')[0];
t('底欄我的紅點角標與未讀同步',
  tabbar.includes('id="tabbarProfileDot"')
  && me.includes("getElementById('tabbarProfileDot')")
  && me.includes('tabDot.hidden = !(count > 0)')
  && css.includes('.tabbar-dot'));

// 4. 應用內通知頂部橫幅：登入收到新通知時提示，點擊進消息中心，可關閉
t('應用內通知頂部橫幅',
  html.includes('id="inAppNotifBanner"')
  && html.includes('id="inAppNotifOpen"')
  && html.includes('id="inAppNotifClose"')
  && me.includes('showInAppBanner')
  && me.includes('dismissInAppBanner')
  && me.includes('hasLoadedNotifsOnce')
  && me.includes("showMePanel('messages')")
  && css.includes('.inapp-banner'));

// 5. 深色模式真接：手繪符號SVG三選 + localStorage + prefers-color-scheme + 指定色值
const themeModal = html.split('id="meThemeModal"')[1].split('id="localDataModal"')[0];
t('外觀三選手繪符號 SVG',
  themeModal.includes('data-pick-theme="dark"')
  && themeModal.includes('data-pick-theme="auto"')
  && themeModal.includes('data-pick-theme="light"')
  && themeModal.includes('themeHatchDark')
  && themeModal.includes('theme-picker-grid'));

t('深色配色色值齊全',
  css.includes('#1C2B3F')
  && css.includes('#141B26')
  && css.includes('#0F141D')
  && css.includes('#23334D')
  && css.includes('#EEE8E3')
  && css.includes('#9DB2C9')
  && css.includes('#7C8DA3')
  && css.includes('#C4B2A3')
  && css.includes('#8FA8C4')
  && css.includes('--ticket-bg:#EEE8E3')
  && css.includes('--ticket-fg:#1C2B3F'));

t('深色不破壞淺色 E3 基準',
  css.includes('--paper:#F4F1EA')
  && css.includes('--ink:#16130E')
  && css.includes('--blue:#567ACE')
  && css.includes('html:not([data-theme="dark"]) body:is([data-page=settings],[data-page=fanhub],[data-page=calendar])'));

t('localStorage 與 prefers-color-scheme 綁定',
  html.includes("localStorage.getItem('chasing-theme')")
  && html.includes("localStorage.setItem('chasing-theme'")
  && html.includes("prefers-color-scheme: dark"));

// 6. Google OAuth 按鈕
t('Google 登入按鈕與 redirectTo 當前源',
  cloud.includes('provider=google')
  && cloud.includes('redirect_to=')
  && cloud.includes('location.origin+location.pathname')
  && cloud.includes('cloudGoogleBtn'));

// SW 快取版本
t('SW 快取版本', currentCache(sw));

console.log(`\n${n - f}/${n}`);
process.exit(f ? 1 : 0);
