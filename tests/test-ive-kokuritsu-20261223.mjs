// IVE 東京國立兩場上站（2026-12-23，官方 OF10449）：拆兩筆/三輪/信任/場館針/160。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const doc = JSON.parse(rd('data/events.json')), curated = JSON.parse(rd('data/curated-events.json'));
const founder = JSON.parse(rd('data/founder-approved.json'));
const all = [...doc.events, ...founder.events.map(e => e.legacy)];
const idx = rd('index.html'), sw = rd('sw.js');
const OFFICIAL = 'https://ive-official.jp/mob/news/newsShw.php?site=DIVE&cd=OF10449';
const a = all.find(e => e.id === 'auto-ivejp-OF10449-2027-07-03');
const b = all.find(e => e.id === 'auto-ivejp-OF10449-2027-07-04');

t('兩個 ID 集合唯一，固定快照日仍含兩場未來演出',
  matchesRoster(all,'combined') && matchesRoster(doc.events,'legacy')
  && new Set(all.map(e => e.id)).size === all.length
  && [a,b].every(e => e && e.date > '2026-12-29'));
t('兩場拆兩筆：2027-07-03 六／07-04 日、MUFG、国立、開場15開演17 JST',
  a && b && a.date === '2027-07-03' && b.date === '2027-07-04'
  && a.desc.includes('2027-07-03（六）') && b.desc.includes('2027-07-04（日）')
  && [a, b].every(e => e.location === 'MUFGスタジアム(国立競技場)'
    && e.time === '17:00 開演 · JST（開場 15:00）'
    && e.address === '〒160-0013 東京都新宿区霞ヶ丘町10-1' && e.city === '東京'));
t('中文短名＋原題進詳情（title 為官方原題）',
  [a, b].every(e => e.shortTitle === 'IVE東京國立競技場演唱會'
    && e.title === 'IVE単独公演 MUFGスタジアム(国立競技場)'
    && e.desc.includes('官方原題「IVE単独公演 MUFGスタジアム(国立競技場)」')));
t('票價全席指定14800含稅、4歲以上需票、官方深鏈',
  [a, b].every(e => e.desc.includes('14,800 日圓（含稅）') && e.desc.includes('4 歲以上需票')
    && e.official_url === OFFICIAL && e.ticket_url === ''));
t('三輪齊：長期2026-12-23 18:00–2027-01-07 23:59 結果入金01-15 15:00–01-18 23:00',
  [a, b].every(e => Array.isArray(e.nodes) && e.nodes[0]
    && e.nodes[0].applyStart === '2026-12-23 18:00' && e.nodes[0].applyEnd === '2027-01-07 23:59'
    && e.nodes[0].resultPay === '2027-01-15 15:00–01-18 23:00'
    && e.eligibility.includes('入會 3 年目以上')));
t('2次2027-01-08 18:00–01-19 23:59／3次01-20 12:00–01-27 23:59 全會員、結果入金未公布不編',
  [a, b].every(e => e.nodes[1].applyStart === '2027-01-08 18:00' && e.nodes[1].applyEnd === '2027-01-19 23:59'
    && e.nodes[2].applyStart === '2027-01-20 12:00' && e.nodes[2].applyEnd === '2027-01-27 23:59'
    && e.nodes[1].resultPay === '官方未公布' && e.nodes[2].resultPay === '官方未公布'
    && e.deadline.includes('官方未公布')));
t('無 AND MORE／無編造一般発売日期',
  [a, b].every(e => !JSON.stringify(e).includes('AND MORE')
    && Array.isArray(e.steps) && e.steps.some(s => String(s).includes('一般発売官方未公布'))
    && e.steps.every(s => !/\d{4}-\d{2}-\d{2}/.test(String(s)))));
t('信任名單含兩筆（官方源已核實 2026-12-23 接線）',
  idx.includes("'auto-ivejp-OF10449-2027-07-03'") && idx.includes("'auto-ivejp-OF10449-2027-07-04'")
  && idx.includes("verifiedAt:'2026-12-23'"));
t('curated 與 events 兩筆一致、manualVerifiedAt 為日期、autoFetchedAt 未冒推進',
  curated.events.filter(e => e.id.includes('OF10449')).length === 2
  && curated.events.filter(e => e.id.includes('OF10449'))
       .every(e => JSON.stringify(e) === JSON.stringify(all.find(x => x.id === e.id)))
  && /^\d{4}-\d{2}-\d{2}$/.test(doc.manualVerifiedAt)
  && /^\d{4}-\d{2}-\d{2}T/.test(doc.autoFetchedAt)
  && doc.updatedAt === doc.autoFetchedAt
  && doc.manualVerifiedAt <= doc.autoFetchedAt.slice(0, 10));
t('state SHA 對齊 events.json（管線 STATE_MISMATCH 守衛）',
  JSON.parse(rd('data/state.json')).eventsSHA256
    === createHash('sha256').update(rd('data/events.json')).digest('hex'));
const ven = JSON.parse(rd('data/venues.json'));
const v = ven.venues.find(x => x.id === 'jp-tokyo-mufg-stadium-kokuritsu');
t('場館 16 館（國立為其中一館）：OSM way 499552719＋Wikidata Q14862239＋官方地址＋兩筆 eventIds',
  ven.venues.length === 16 && v && v.osm.id === 499552719 && v.wikidata === 'Q14862239'
  && v.address === '〒160-0013 東京都新宿区霞ヶ丘町10-1'
  && v.lat === 35.6779193 && v.lng === 139.7147296
  && v.eventIds.join() === 'auto-ivejp-OF10449-2027-07-03,auto-ivejp-OF10449-2027-07-04'
  && v.matchLocations.includes(a.location) && v.navigation.view.includes('google.com/maps'));
t('官方入口逐筆登記（entryEvidence 兩筆 OF10449，不放寬域名）',
  (idx.match(/auto-ivejp-OF10449-2027-07-0[34]',\{date:/g) || []).length === 2
  && idx.includes("cd=OF10449',artist:'IVE',kind:'official'}"));
t('SW 快取版本 且無 v23 殘留', currentCache(sw) && !sw.includes("'chasing-v23'"));
t('FanHub 保留（投稿/帖子流接線未動）',
  idx.includes('fanhub') && rd('assets/fanhub-submit.js').length > 0);
console.log(`\n${n - f}/${n}`); process.exit(f ? 1 : 0);
