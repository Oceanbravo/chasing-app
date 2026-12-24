// 分段標題 A+B 緊急小修（2026-12-23）：大字加粗＋場數＋粗分隔線＋吸頂；
// 過去活動灰化＋已結束標識，未來正常。只驗樣式/渲染接線，不改資料。
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const idx = rd('index.html'), sw = rd('sw.js'), r04 = rd('assets/r04-integration.js');
const css = rd('assets/layout.css'), lang = rd('assets/ui-v2-language.js');
const doc = JSON.parse(rd('data/events.json')), founder = JSON.parse(rd('data/founder-approved.json'));
const all = [...doc.events, ...founder.events.map(e => e.legacy)];
const TODAY = '2026-12-23';
const future = all.filter(e => e.date >= TODAY), past = all.filter(e => e.date < TODAY);

// 資料未動：總數與未來/過去分界同圓桌輪
t('資料 159 筆（HelloLive 入庫後）、未來 17、過去 142', all.length === 159 && future.length === 17 && past.length === 142,
  `${all.length}/${future.length}/${past.length}`);

// 首頁分段：場數在切片前算（不隨載入更多跳變）＋標題帶 sec-count
t('首頁分段場數切片前統計', idx.includes('sectionCounts') && idx.indexOf('sectionCounts') < idx.indexOf('list=list.slice(0,visibleCount)'));
t('首頁分段標題帶場數＋過去段 is-past', idx.includes("list-section-head${sec === 'past' ? ' is-past' : ''}")
  && idx.includes("uiT('{count} 場', { count: sectionCounts[sec] })"));
t('首頁總場數位保留 homeEventCount',
  idx.includes('id="homeEventCount"')
  && idx.includes("hec.textContent = uiT('{count} 場', { count: list.length })"));

// 過去灰化＋已結束：首頁卡/日曆小卡/藝人卡/時間軸軌道/我的計劃；未來不帶
t('首頁過去卡 is-past＋狀態列已結束、標題旁不重複掛標識', idx.includes("ui-v2-home-event${sec === 'past' ? ' is-past' : ''}")
  && idx.includes("if(past) return { text: uiT('已結束'), kind:'ended' }")
  && idx.includes('e3-status-${status.kind}')
  && !idx.includes("sec === 'past' ? `<span class=\"ev-ended\">${uiT('已結束')}</span>` : ''"));
t('日曆小卡過去 is-past＋已結束', idx.includes("cal-mini${miniPast ? ' is-past' : ''}")
  && idx.includes('miniPast ? ` <span class="ev-ended">'));
t('藝人/未確認共用卡過去 is-past＋已結束', r04.includes("r04-data-row${past?' is-past':''}")
  && r04.includes("past?`<span class=\"ev-ended\">${esc(t('已結束'))}</span>`:''"));
t('時間軸軌道過去 is-past＋已結束', r04.includes("r04-tracklabel${timelineDate<isoToday()?' is-past':''}")
  && r04.includes("timelineDate<isoToday()?` · ${esc(t('已結束'))}`:''"));
t('我的計劃過去收藏 is-past＋已結束＋計數位',
  r04.includes("r04-plan-row${validDate(x.ev.date)&&safeDateSep(x.ev.date,'-')<isoToday()?' is-past':''}")
  && idx.includes('id="r04PlanCount"') && r04.includes("t('{count} 筆',{count:rows.length})"));

// 所有分段標題場數：藝人總數/即將/過往、時間軸時區/未確認、場館索引
t('藝人頁分段場數（總/即將/過往）', r04.includes("t('{count} 場',{count:upcoming.length+past.length})")
  && r04.includes("t('{count} 場',{count:upcoming.length})")
  && r04.includes("t('{count} 場',{count:past.length})")
  && r04.includes('<h3 class="list-section-head">'));
t('時間軸時區/未確認分段場數', r04.includes("t('{count} 場',{count:zoneEvents.length})")
  && r04.includes("t('{count} 場',{count:unknown.length})"));
t('場館索引計數套 sec-count', idx.includes('<span id="r04SpotCount" class="sec-count"></span>'));

// CSS：大字加粗＋粗分隔線＋吸頂（手機避頂欄）＋過去降透明灰化
t('分段標題 20px/900＋細線', css.includes('font-size:20px;font-weight:900')
  && css.includes('border-bottom:1px solid var(--line,var(--border))'));
t('列表分段吸頂＋手機 top 56px', css.includes('position:sticky;top:var(--sec-sticky-top)')
  && css.includes('@media(max-width:768px){:root{--sec-sticky-top:56px}}')
  && css.includes('.list-section-head,.ui-v2-fold>summary,.ui-v2-zone>h2,.r04-unplaced>h3'));
t('過去整體 opacity .42 灰化', css.includes('opacity:.42;filter:none')
  && css.includes('.ev.is-past:hover'));
t('已結束標識樣式', css.includes('.ev-ended{') && css.includes('.sec-count{'));

// 新詞條四語＋FanHub 保留＋SW v24
t('已結束/{count} 場 四語詞條', lang.includes('"已結束":["已结束", "Ended", "종료됨"]')
  && lang.includes('"{count} 場":["{count} 场", "{count} events", "{count}개 행사"]'));
t('FanHub 保留不砍不隱藏', idx.includes('id="page-fanhub"') && idx.includes('data-fanhub-submit')
  && idx.includes('assets/fanhub-submit.js') && idx.includes('assets/fan-spots.js'));
t('SW v34 且無 v33 殘留', sw.includes("'chasing-v34'") && !sw.includes("'chasing-v33'"));

console.log(`\n${n - f}/${n} PASS`);
process.exit(f ? 1 : 0);
