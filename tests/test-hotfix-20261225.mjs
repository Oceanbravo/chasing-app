// 真機截圖五項熱修（2026-12-25）：FanHub 標題藍、場館名單過濾去重、地圖三態、藝人名錄、PWA 安全區。
// 不改活動資料。PWA 真機安全區不在本檔自報 PASS。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const idx = rd('index.html'), css = rd('assets/layout.css'), hubCss = rd('assets/fan-spots.css');
const r04 = rd('assets/r04-integration.js'), map = rd('assets/venue-map.js'), sw = rd('sw.js');
const events = JSON.parse(rd('data/events.json')).events;
const founder = JSON.parse(rd('data/founder-approved.json')).events.map(e => e.legacy);
const all = [...events, ...founder];

t('FanHub 帖卡標題主題藍，且與目錄行、詳情標題一致',
  css.includes('.fan-post-title{') && css.includes('font-size:16px;font-weight:750;color:var(--blue);min-height:44px;cursor:pointer')
  && css.includes('#page-discover .ui-v2-home-event h3 button{')
  && css.includes('font-size:15.5px;font-weight:800;color:var(--blue);min-height:44px')
  && css.includes('.detail-title{font-size:22px;font-weight:800;line-height:1.35;margin:6px 0;overflow-wrap:anywhere;color:var(--blue)}'));
t('其餘四色：紙墨灰與藍錨點仍在',
  css.includes('--paper:#F4F1EA') && css.includes('--ink:#16130E') && css.includes('--blue:#567ACE')
  && css.includes('--mute:#6E685A') && hubCss.includes('#567ACE'));

const pure = r04.split('R04-VENUE-LOGIC-START')[1].split('R04-VENUE-LOGIC-END')[0].split('\n').slice(1).join('\n');
const L = new Function(pure + '\n;return {r04VenueRowsFrom,r04VenueNameMissing,r04PlaceExcluded,r04VenueLabel};')();
t('空場館名或與城市同名不生成場館行',
  L.r04VenueNameMissing('', '首爾') && L.r04VenueNameMissing('首尔', '首尔') && L.r04VenueNameMissing('首爾', '首爾')
  && L.r04VenueRowsFrom([{ id: 'a', location: '首尔', city: '首尔' }, { id: 'b', location: '', city: '大阪' }]).length === 0);
t('場館官方未公開不進名單', L.r04VenueNameMissing('場館官方未公開', '待确认'));
const rows = L.r04VenueRowsFrom(all);
t('首爾同名城市行已從真實名單消失', !rows.some(r => r.name === '首尔' || r.name === '首爾' || r.names?.includes('首尔')));
const kyocera = rows.filter(r => (r.names || []).some(n => /kyocera|京瓷|京セラ/i.test(n)));
t('京瓷巨蛋中日文合併一行並保留中文名+原文',
  kyocera.length === 1 && /京瓷/.test(kyocera[0].name) && /京セラ|Kyocera/i.test(kyocera[0].name),
  kyocera.map(r => r.name).join(' | '));
t('詳情缺場館仍顯示場館官方未公開',
  idx.includes("uiT('場館官方未公開')") && idx.includes('venueNameMissing'));

t('場館地圖入口不再出現半截文案',
  !r04.includes('未有可驗證地圖入口') && !idx.includes('未有可驗證地圖入口')
  && !idx.includes('暫不提供確定地圖導航'));
t('有核實座標走查看與規劃路線',
  map.includes('在地圖中查看') && map.includes('規劃路線') && r04.includes('navButtons(venue)')
  && !map.includes('directions!==v.navigation.view'));
t('只有場館名走按場館名稱搜尋',
  idx.includes('function venueSearch') && idx.includes('按場館名稱搜尋')
  && r04.includes('venueSearch(ev)') && map.includes("venueSearch(ev)"));
t('無場館不渲染地圖行',
  idx.includes("venueMissing ? ''") && map.includes('else host.remove()'));

t('藝人名錄刪掉尾部行程列表',
  !idx.includes('id="r04LineupEvents"') && !r04.includes("t('{artist} 行程'")
  && !r04.includes('r04LineupEvents'));
t('點藝人行跳首頁並選中該藝人，成員不是按鈕',
  r04.includes('data-lineup-star') && r04.includes('selectHomeArtist')
  && idx.includes('function selectHomeArtist')
  && r04.includes('<li><span>') && !r04.includes('data-ui-artist')
  && rd('assets/ui-v2-coordination.css').includes('.ui-v2-members li{')
  && rd('assets/ui-v2-coordination.css').includes('cursor:default'));

t('手機頂欄與底欄安全區，熱區 44px，桌面規則不套安全區',
  css.includes('padding:env(safe-area-inset-top) 16px 0')
  && css.includes('padding-bottom:env(safe-area-inset-bottom)')
  && css.includes('.topbar .icon-btn{width:44px;height:44px;min-width:44px;min-height:44px}')
  && css.includes('.topbar .r04-wordmark{min-height:44px')
  && css.includes('@media(min-width:769px)')
  && !/@media\(min-width:769px\)[\s\S]*padding-top:env\(safe-area-inset-top\)/.test(css));
t('首頁無頂欄時 CHASING 字標仍避開狀態欄',
  css.includes('body[data-page="discover"] .content{padding-top:calc(8px + env(safe-area-inset-top))}'));
t('SW 快取版本', currentCache(sw) && !sw.includes("'chasing-v36'"));
t('活動資料完整 ID 集合', matchesRoster(all,'combined'), String(all.length));

console.log(`\n${n - f}/${n}`);
process.exit(f ? 1 : 0);
