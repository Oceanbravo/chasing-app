// 圓桌123第3項（2026-12-28）：A 過期節點自動已截止標籤+過去時描述
// B 票根時區空白顯「官方未明示時區」 C IVE日本01-16/17名額分項渲染 SW 快取版本（退回3項修）
import {currentCache} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const idx = rd('index.html'), sw = rd('sw.js');
const events = JSON.parse(rd('data/events.json')).events;
const curated = JSON.parse(rd('data/curated-events.json')).events;
const venues = JSON.parse(rd('data/venues.json')).venues;

const skel = idx.split('/* DETAIL-SKELETON-START */')[1].split('/* DETAIL-SKELETON-END */')[0];
const uiT = s => s;
const escapeHtml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const displayText = v => String(v ?? '');
const safeUrl = u => (/^https:\/\//i.test(u || '') ? u : '#');
const parseSafeDate = s => { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
const api = new Function('uiT', 'escapeHtml', 'displayText', 'safeUrl', 'parseSafeDate',
  `${skel}; return { renderDetailSkeleton, renderLotteryRounds, renderSessionQuota, latestExpiredDeadlineOf, nextDeadlineOf, deadlineTzLabel, nodeExpired, expiredNodeLabel, expiredNodePrefix, isDeadlineNodeName, parseDeadlineCandidates, deadlineTs, deadlineAlreadyPassed };`)
  (uiT, escapeHtml, displayText, safeUrl, parseSafeDate);

// A: 過期節點（不靠 deadline 文案）自動已截止；未來節點不標
const evA = { id: 'a', date: '2027-02-01', nodes: [
  { name: '粉絲俱樂部預售申請', start: '2026-11-30 12:00', end: '2026-12-06 00:00', timezone: 'Asia/Seoul' },
  { name: '一般售票', start: '2026-12-13 12:00', end: '2026-12-13 12:00', timezone: 'Asia/Bangkok' },
  { name: '結果公布', start: '2026-12-19', end: '2026-12-19' },
  { name: '應募', start: '2027-01-01 12:00', end: '2027-01-05 23:59', note: '官方未明示時區' },
]};
const roundsA = api.renderLotteryRounds(evA, '2026-12-28');
t('A 過期申請/售票節點標已截止+is-expired', (roundsA.match(/detail-round-expired">已截止/g) || []).length === 2 && roundsA.includes('is-expired'), roundsA);
t('A 結果公布過期標已公布不標已截止', roundsA.includes('detail-round-expired">已公布'));
t('A 過去時描述「申請已截止：」', roundsA.includes('申請已截止：2026-11-30 12:00–2026-12-06 00:00'));
t('A 售票節點過去時描述「售票已截止：」非申請', roundsA.includes('售票已截止：2026-12-13 12:00') && !roundsA.includes('申請已截止：2026-12-13'));
t('A 結果公布過去時描述「結果已公布：」', roundsA.includes('結果已公布：2026-12-19'));
t('A 未來應募節點不標已截止', !/應募<span class="detail-round-expired">/.test(roundsA));
t('A latestExpired 由 nodes 推導（一般售票已截止）',
  (() => { const e = api.latestExpiredDeadlineOf(evA, '2026-12-28'); return e && e.name === '一般售票已截止' && e.date === '2026-12-13'; })());
t('A deadline 文案已截止仍相容（NAYEON 型）',
  (() => { const e = api.latestExpiredDeadlineOf({ deadline: '序號登記已截止 2026-12-25 18:00（官方未明示時區），不延期' }, '2026-12-28');
    return e && e.name === '序號登記已截止' && e.timezone === '官方未明示時區'; })());
t('A 詳情狀態區無下一節點時顯最近已截止',
  api.renderDetailSkeleton({ id: 'a2', date: '2027-02-01', nodes: evA.nodes.slice(0, 2) }).includes('一般售票已截止'));

// B: 票根時區空白/未知 -> 官方未明示時區；明示時區不誤標
t('B 空白時區顯官方未明示時區', api.deadlineTzLabel('') === '官方未明示時區' && api.deadlineTzLabel(null) === '官方未明示時區');
t('B 未知/待確認顯官方未明示時區', api.deadlineTzLabel('未知') === '官方未明示時區' && api.deadlineTzLabel('待確認') === '官方未明示時區');
t('B 明示時區照常 KST/JST/北京時間',
  api.deadlineTzLabel('Asia/Seoul') === 'KST' && api.deadlineTzLabel('JST') === 'JST' && api.deadlineTzLabel('Asia/Shanghai') === '北京时间');
t('B 日曆票根走 deadlineTzLabel 不再裸顯空白', idx.includes('escapeHtml(deadlineTzLabel(node.timezone))'));

// C: IVE 日本 01-16/17 名額分項數據 + 詳情渲染
for (const id of ['auto-ivejp-OF10443-2027-01-16', 'auto-ivejp-OF10443-2027-01-17']) {
  const e = events.find(x => x.id === id), c = curated.find(x => x.id === id);
  t(`C ${id} ①每成員15名明寫`, !!e && e.sessions[0].note.includes('每成員 15 名') && e.desc.includes('每成員 15 名'));
  t(`C ${id} ②③④名額官方未公布`, !!e && e.sessions.slice(1).every(s => s.note.includes('名額官方未公布'))
    && e.desc.includes('②③④ 名額官方未公布'));
  t(`C ${id} curated/events 一致`, JSON.stringify(e) === JSON.stringify(c));
  const html = api.renderDetailSkeleton(e);
  t(`C ${id} 詳情渲染名額分項`, html.includes('子場次與名額') && html.includes('每成員 15 名')
    && (html.match(/名額官方未公布/g) || []).length >= 3, html.slice(0, 400));
}

// D: 退回1 統一正則——簡體申请/预售/售票進下一節點（IU 悉尼真實數據）
const sydney = events.find(x => x.id === 'iu-known-person-sydney-0227');
t('D IU悉尼數據在', !!sydney && sydney.nodes.length === 4);
t('D parse 與 isDeadline 同一份（簡體全收）',
  ['粉丝俱乐部预售申请','粉丝俱乐部预售','一般售票','申请截止','预售登记','购票'].every(n => api.isDeadlineNodeName(n))
  && api.parseDeadlineCandidates({ nodes: sydney.nodes }).length === 3);
t('D IU悉尼 2026-12-28 下一節點=2027-01-07 预售（非只顯已截止）',
  (() => { const nx = api.nextDeadlineOf(sydney, '2026-12-28', Date.UTC(2026, 11, 28, 4, 0));
    return nx && nx.name === '粉丝俱乐部预售' && nx.date === '2027-01-07' && nx.timezone === 'Australia/Sydney'; })());
t('D 詳情狀態區走 nextDeadlineOf（同上固定時刻已證）', idx.includes('const next = nextDeadlineOf(ev, today);'));
t('D 日曆票根閘門走 isDeadlineNodeName', idx.includes('n.applyEnd || isDeadlineNodeName(n.name)'));

// E: 退回2 IANA 時區 deadlineTs（含 DST）+ 同日邊界
const ts = (date, time, timezone) => api.deadlineTs({ date, time, timezone });
t('E Asia/Seoul/Tokyo +9', ts('2027-01-07','23:59','Asia/Seoul') === Date.UTC(2027,0,7,14,59)
  && ts('2027-01-07','23:59','Asia/Tokyo') === Date.UTC(2027,0,7,14,59));
t('E Asia/Bangkok +7 / Asia/Manila +8', ts('2027-01-07','23:59','Asia/Bangkok') === Date.UTC(2027,0,7,16,59)
  && ts('2027-01-07','23:59','Asia/Manila') === Date.UTC(2027,0,7,15,59));
t('E Australia/Sydney 夏令時 AEDT +11（1月）', ts('2027-01-07','23:59','Australia/Sydney') === Date.UTC(2027,0,7,12,59));
t('E Australia/Sydney 冬令 AEST +10（7月）', ts('2027-07-07','23:59','Australia/Sydney') === Date.UTC(2027,6,7,13,59));
t('E 縮寫仍通 KST/JST/HKT/ICT/北京時間', ts('2027-01-07','12:00','KST') === Date.UTC(2027,0,7,3,0)
  && ts('2027-01-07','12:00','ICT') === Date.UTC(2027,0,7,5,0)
  && ts('2027-01-07','12:00','北京时间') === Date.UTC(2027,0,7,4,0));
t('E 未知/未明示/非法 IANA 回 null 不斷言', ts('2027-01-07','12:00','未知') === null
  && ts('2027-01-07','12:00','官方未明示时区') === null && ts('2027-01-07','12:00','Foo/Bar') === null);
t('E 同日邊界：悉尼 01-07 00:30 AEDT 在上海 01-06 22:00 已過',
  api.deadlineAlreadyPassed({ date:'2027-01-07', time:'00:30', timezone:'Australia/Sydney' }, '2027-01-06', Date.UTC(2027,0,6,14,0)) === true
  && api.deadlineAlreadyPassed({ date:'2027-01-07', time:'00:30', timezone:'Australia/Sydney' }, '2027-01-06', Date.UTC(2027,0,6,13,0)) === false);
t('E 同日邊界：曼谷 01-07 23:59 ICT 在上海 01-08 00:30 未過',
  api.deadlineAlreadyPassed({ date:'2027-01-07', time:'23:59', timezone:'Asia/Bangkok' }, '2027-01-08', Date.UTC(2027,0,7,16,30)) === false
  && api.deadlineAlreadyPassed({ date:'2027-01-07', time:'23:59', timezone:'Asia/Bangkok' }, '2027-01-08', Date.UTC(2027,0,7,17,0)) === true);
t('E 跨時區排序按絕對時刻（悉尼23:59 早於首爾23:00）',
  (() => { const nx = api.nextDeadlineOf({ nodes: [
      { name:'首爾售票', end:'2027-01-07 23:00', timezone:'Asia/Seoul' },
      { name:'悉尼售票', end:'2027-01-07 23:59', timezone:'Australia/Sydney' } ] }, '2027-01-01', Date.UTC(2027,0,1));
    return nx && nx.name === '悉尼售票'; })());

// F: 退回3 過期描述按節點類型
t('F 前綴分類', api.expiredNodePrefix('粉丝俱乐部预售申请') === '申請已截止'
  && api.expiredNodePrefix('粉丝俱乐部预售') === '預售已截止'
  && api.expiredNodePrefix('一般售票') === '售票已截止'
  && api.expiredNodePrefix('應募') === '應募已截止'
  && api.expiredNodePrefix('序號登記') === '登記已截止'
  && api.expiredNodePrefix('入金') === '入金已截止'
  && api.expiredNodePrefix('結果公布') === '結果已公布'
  && api.expiredNodePrefix('演出') === '已結束');
t('F 渲染不再一律申請已截止', !idx.includes("label === '已截止' ? '申請已截止'"));

t('venues 16 館', venues.length === 16, String(venues.length));
t('SW 快取版本', currentCache(sw) && !sw.includes("'chasing-v73'"));
console.log(`\n${n - f}/${n} PASS`); process.exit(f ? 1 : 0);
