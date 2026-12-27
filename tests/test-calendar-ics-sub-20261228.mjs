// 日曆訂閱 .ics 生成器測試（2026-12-28）。
// 只測 scripts/generate-calendar-ics.mjs 的純函數與 calendar/ 檔案齊全，
// 不綁 data/events.json 的即時內容（bot 每輪更新，綁了必 flake）。
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARTIST_WHITELIST, allSubscriptions, buildIcs, eventArtistKey,
  foldLine, inferTimezone, slugForArtists,
} from '../scripts/generate-calendar-ics.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

// slug：未選/全選 = all；子集按白名單順序、底線連接；未知值忽略。
check('slugForArtists', () => {
  assert.equal(slugForArtists([]), 'all');
  assert.equal(slugForArtists([...ARTIST_WHITELIST]), 'all');
  assert.equal(slugForArtists(['IU', 'IVE']), 'ive_iu');
  assert.equal(slugForArtists(['i-dle']), 'i-dle');
  assert.equal(slugForArtists(['NAYEON', 'aespa', '不存在']), 'aespa_nayeon');
  assert.equal(slugForArtists(null), 'all');
});

// 訂閱檔全集：all + 62 個真子集，slug 唯一，且與前端 slug 規則互通。
check('allSubscriptions 63 unique', () => {
  const subs = allSubscriptions();
  assert.equal(subs.length, 63);
  assert.equal(new Set(subs.map((s) => s.slug)).size, 63);
  for (const s of subs) assert.equal(slugForArtists(s.artists), s.slug);
});

// NAYEON 口徑與 index.html eventArtistKey 一致。
check('eventArtistKey NAYEON', () => {
  assert.equal(eventArtistKey({ star: 'TWICE', title: 'NAYEON 日本場' }), 'NAYEON');
  assert.equal(eventArtistKey({ star: 'TWICE', title: 'TWICE 團體場' }), 'TWICE');
  assert.equal(eventArtistKey({ star: 'IVE', title: 'x' }), 'IVE');
});

// timezone 缺失時從 time 縮寫推斷；有欄位以欄位為準；推不到退回上海。
check('inferTimezone', () => {
  assert.equal(inferTimezone({ timezone: 'Asia/Tokyo', time: '19:00 KST' }), 'Asia/Tokyo');
  assert.equal(inferTimezone({ time: '20:50 KST' }), 'Asia/Seoul');
  assert.equal(inferTimezone({ time: '18:00 · ICT（河內當地）＝20:00 KST' }), 'Asia/Bangkok');
  assert.equal(inferTimezone({ time: '19:00' }), 'Asia/Shanghai');
});

// 折行：每行 <=75 octets，續行空格開頭，展開後還原。
check('foldLine 75 octets', () => {
  const long = 'DESCRIPTION:' + '安俞真'.repeat(60);
  const folded = foldLine(long);
  for (const line of folded.split('\r\n')) {
    assert.ok(new TextEncoder().encode(line).length <= 75, line);
  }
  assert.equal(folded.replace(/\r\n /g, ''), long);
  assert.equal(foldLine('SUMMARY:IVE'), 'SUMMARY:IVE');
});

const FIXTURE = [
  { id: 'ive-kst-1231', star: 'IVE', title: 'MBC 生放送', shortTitle: 'MBC 生放送',
    date: '2026-12-31', time: '20:50 KST', location: '一山', city: '高阳',
    desc: '逗号,分号;反斜\\杠', official_url: 'https://example.com/a' },
  { id: 'iu-allday-0116', star: 'IU', title: '曼谷場', date: '2027-01-16',
    time: '未公布', timezone: 'Asia/Bangkok' },
  { id: 'ive-past-1201', star: 'IVE', title: '過去場', date: '2026-12-01', time: '19:00' },
  { id: 'twice-group-0101', star: 'TWICE', title: 'TWICE 團體場', date: '2027-01-01', time: '19:00' },
  { id: 'ive-sg-1223', star: 'IVE', title: '已下架', date: '2027-01-02', time: '19:00' },
];

// buildIcs：未來過濾、白名單過濾、下架過濾、KST 換算、全天事件、跳脫。
check('buildIcs filtering + tz + escape', () => {
  const ics = buildIcs(FIXTURE, [...ARTIST_WHITELIST], '2026-12-28', '20261227T184751Z');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  // 20:50 KST = 11:50 UTC（匯出版退回上海會誤成 12:50 UTC）
  assert.ok(ics.includes('DTSTART:20261231T115000Z'));
  assert.ok(ics.includes('DTEND:20261231T135000Z'));
  assert.ok(ics.includes('UID:ive-kst-1231@chasing'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20270116'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20270117'));
  assert.ok(ics.includes('逗号\\,分号\\;反斜\\\\杠'));
  assert.ok(ics.includes('X-WR-CALNAME:CHASING\r\n'));
  assert.ok(!ics.includes('ive-past-1201'));
  assert.ok(!ics.includes('twice-group-0101'));
  assert.ok(!ics.includes('ive-sg-1223'));
});

// 單藝人檔只含該藝人，日曆名帶藝人。
check('buildIcs single artist', () => {
  const ics = buildIcs(FIXTURE, ['IU'], '2026-12-28', '20261227T184751Z');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.ok(ics.includes('X-WR-CALNAME:CHASING · IU'));
});

// 同輸入重跑逐字相同（DTSTAMP 由呼叫端固定）。
check('buildIcs deterministic', () => {
  const a = buildIcs(FIXTURE, ['IVE', 'IU'], '2026-12-28', '20261227T184751Z');
  const b = buildIcs(FIXTURE, ['IVE', 'IU'], '2026-12-28', '20261227T184751Z');
  assert.equal(a, b);
});

// calendar/ 63 檔齊全且都是合法 VCALENDAR 外框。
check('calendar files present', () => {
  for (const { slug } of allSubscriptions()) {
    const p = join(root, 'calendar', slug + '.ics');
    assert.ok(existsSync(p), p);
    const text = readFileSync(p, 'utf8');
    assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n'), slug);
    assert.ok(text.endsWith('END:VCALENDAR\r\n'), slug);
    for (const line of text.split('\r\n')) {
      assert.ok(new TextEncoder().encode(line).length <= 75, `${slug}: ${line}`);
    }
  }
});

console.log(`\n${passed} checks passed`);
