// CHASING 日曆訂閱 .ics 靜態生成（2026-12-28）。
// 背景：站雙跑 GitHub Pages + Cloudflare workers.dev，兩邊都是靜態託管，
// 沒有可直接加路由的後端；Supabase Edge Function / Cloudflare Worker 動態方案
// 都需要 Kamen 本人進控制台部署（見 docs/calendar-subscription.md）。
// 因此訂閱檔由管線預生成：data/events.json 每次發布時，publish-checked.sh
// 先跑本腳本，把 calendar/*.ics 與 events/state 同一筆 bot 提交一起推出，
// 訂閱端（Apple/Google 日曆）按自己的節奏回源抓取，自動更新。
//
// 檔案命名：白名單六組的每個非空子集一個檔，slug 用白名單順序、底線連接
// （藝人 slug 本身不含底線，i-dle 的連字號不混淆）；全選/未選 = all.ics。
// 共 63 個檔。前端 subscribeCalIcs() 用同一套 slug 規則拼 webcal:// URL。
//
// 口徑與站上日曆 .ics 匯出（index.html buildCalIcs）一致：只含未來行程、
// UID 為 <id>@chasing、SUMMARY 為「藝人 短標題」、有時間者換算 UTC 並以
// +2 小時為結束、無時間者全天事件。差異（訂閱端更嚴格，故補齊）：
//   1. 行折疊 75 octets（RFC 5545），長 DESCRIPTION 不再整行輸出；
//   2. 時區不明、DST 跳時或重時不猜 UTC，改用日期提示；
//   3. 加 X-WR-CALNAME / REFRESH-INTERVAL / X-PUBLISHED-TTL，訂閱端顯示
//      日曆名並知道建議刷新節奏；
//   4. all.ics 只含白名單六組（全站口徑），不含白名單外藝人。
// DTSTAMP 取 events.json 的 updatedAt 而非生成時刻：同一份資料重跑結果
// 逐字相同，不會因重跑多出無意義 diff。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { publicationBlock, updatePublicCatalog, PUBLISHED_SNAPSHOT_SOURCE_ID } from '../data-layer/adapter.mjs';
import { isHoldEventId, FOUNDER_DECISION, validateFounderApproved } from '../assets/founder-approved.mjs';
import { readPair } from './publish-events.mjs';
import { realDate, validateSnapshot } from './pipeline-integrity.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 與 index.html ARTIST_WHITELIST 同序（2026-12-27 Kamen 定第一批六組）。
export const ARTIST_WHITELIST = ['IVE', 'i-dle', 'KiiiKiii', 'IU', 'aespa', 'NAYEON'];
// 與 index.html REMOVED_EVENT_IDS 同步：已下架活動不得進訂閱檔。
export const REMOVED_EVENT_IDS = new Set(['ive-sg-1223', 'ive-minive-hk-1204']);

// timezone 欄位缺失時，從 time 文字推斷（只認明確縮寫，不猜城市名）。
const TZ_ABBREV = {
  KST: 'Asia/Seoul', JST: 'Asia/Tokyo', HKT: 'Asia/Hong_Kong',
  CST: 'Asia/Shanghai', TST: 'Asia/Taipei', SGT: 'Asia/Singapore',
  ICT: 'Asia/Bangkok', PHT: 'Asia/Manila', MYT: 'Asia/Kuala_Lumpur',
  WIB: 'Asia/Jakarta', WITA: 'Asia/Makassar', WIT: 'Asia/Jayapura',
  AEST: 'Australia/Sydney', AEDT: 'Australia/Sydney',
  EST: 'America/New_York', EDT: 'America/New_York',
  CST_US: 'America/Chicago', PST: 'America/Los_Angeles', PDT: 'America/Los_Angeles',
  GMT: 'Europe/London', BST: 'Europe/London', CET: 'Europe/Paris', CEST: 'Europe/Paris',
};

export function artistSlug(name) {
  return String(name).toLowerCase();
}

// 所選藝人（任意順序/含未知值）→ 訂閱檔 slug。空選或全選 = 'all'。
export function slugForArtists(selected) {
  const picked = ARTIST_WHITELIST.filter((a) => Array.isArray(selected) && selected.includes(a));
  if (!picked.length || picked.length === ARTIST_WHITELIST.length) return 'all';
  return picked.map(artistSlug).join('_');
}

// 全部訂閱檔：all + 每個真子集。回傳 [{slug, artists}]，artists 為白名單順序。
export function allSubscriptions() {
  const out = [{ slug: 'all', artists: [...ARTIST_WHITELIST] }];
  const n = ARTIST_WHITELIST.length;
  for (let mask = 1; mask < (1 << n) - 1; mask++) {
    const artists = ARTIST_WHITELIST.filter((_, i) => mask & (1 << i));
    out.push({ slug: artists.map(artistSlug).join('_'), artists });
  }
  return out;
}

// 與 index.html eventArtistKey 同口徑：TWICE 團體不列，NAYEON 個人活動歸 NAYEON。
export function eventArtistKey(ev) {
  const title = `${(ev && ev.shortTitle) || ''} ${(ev && ev.title) || ''}`;
  if (ev && ev.star === 'TWICE' && /(?:^|[^a-z0-9])NAYEON(?![a-z0-9])/i.test(title.normalize('NFKC'))) return 'NAYEON';
  return (ev && ev.star) || '';
}

export function icsEscape(v) {
  return String(v == null ? '' : v)
    .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

// RFC 5545 行折疊：每行至多 75 octets，續行以單一空格開頭；
// 按 code point 切，避免切斷多字節字元或 surrogate pair。
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '', curBytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      // Fold before a word separator, preserving it after the continuation
      // prefix. An unfolded property must be byte-for-byte identical.
      const carry = cur.match(/[ \t]+$/)?.[0] || '';
      const move = carry.length < cur.length && carry.length + b < limit ? carry : '';
      parts.push(cur.slice(0,cur.length - move.length));
      cur = ' ' + move + ch;
      curBytes = 1 + move.length + b;
      limit = 75;
    } else {
      cur += ch;
      curBytes += b;
    }
  }
  if (cur) parts.push(cur);
  return parts.join('\r\n');
}

export function icsStamp(dt) {
  return dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

// Round-trip the wall clock with the offsets on either side of a transition.
// A local time in a gap has zero matches, a fold has two. Neither is an instant.
export function tzToUtc(dateStr, timeStr, tz) {
  if (!realDate(dateStr) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeStr) || !tz) return null;
  const wall = Date.parse(dateStr + 'T' + timeStr + ':00Z');
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const local = ms => {
      const fields = Object.fromEntries(formatter.formatToParts(ms).map(p => [p.type,p.value]));
      return Date.UTC(+fields.year, +fields.month - 1, +fields.day, +fields.hour, +fields.minute);
    };
    const matches = new Set();
    for (const hours of [-36, 0, 36]) {
      const sample = wall + hours * 3600000;
      const candidate = wall - (local(sample) - sample);
      if (local(candidate) === wall) matches.add(candidate);
    }
    return matches.size === 1 ? new Date([...matches][0]) : null;
  } catch { return null; }
}

// The legacy helper's default is retained for callers that use a display hint.
// Calendar generation explicitly requests null on missing or ambiguous evidence.
export function inferTimezone(ev, fallback = 'Asia/Shanghai') {
  const zone = ev?.timezone;
  if (zone != null && typeof zone !== 'string') return null;
  if (zone && (zone === 'UTC' || zone.includes('/'))) return zone;
  const match = String(ev?.time || '').match(/\b(KST|JST|HKT|TST|SGT|ICT|PHT|MYT|WIB|WITA|WIT|AEST|AEDT|EST|EDT|PST|PDT|GMT|BST|CET|CEST|CST|UTC)\b/);
  const code = zone || match?.[1];
  if (code === 'UTC' || code === 'GMT') return 'UTC';
  if (fallback === null && ['CST','BST'].includes(code)) return null;
  return Object.hasOwn(TZ_ABBREV, code) ? TZ_ABBREV[code] : fallback;
}

function nextDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + 86400000);
  return dt.toISOString().slice(0, 10).replace(/-/g, '');
}

// events: data/events.json 的 events 陣列；artists: 本檔包含的藝人（白名單順序）；
// todayStr: 'YYYY-MM-DD'（Asia/Shanghai 當日，只收 >= 當日）；stamp: DTSTAMP 字串。
export function buildIcs(events, artists, todayStr, stamp) {
  const wanted = new Set(artists);
  const calName = artists.length === ARTIST_WHITELIST.length
    ? 'CHASING'
    : 'CHASING · ' + artists.join(' · ');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CHASING//Calendar Subscription//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsEscape(calName),
    'REFRESH-INTERVAL;VALUE=DURATION:P1D',
    'X-PUBLISHED-TTL:PT12H',
  ];
  const future = (Array.isArray(events) ? events : [])
    .filter((ev) => ev && ev.id && realDate(ev.date) && ev.date >= todayStr
      && !publicationBlock(ev) && !REMOVED_EVENT_IDS.has(ev.id) && wanted.has(eventArtistKey(ev)))
    .sort((a, b) => a.date.localeCompare(b.date) ||
      String(a.time || '').localeCompare(String(b.time || '')) || String(a.id).localeCompare(String(b.id)));
  for (const ev of future) {
    const title = `${eventArtistKey(ev)} ${ev.shortTitle || ev.title || ''}`.trim();
    const text = String(ev.time || '').normalize('NFKC');
    const startText = text.match(/(?:開演|开演|show starts?)\s*[:：]?\s*(\d{1,2}:\d{2})/i)?.[1] ??
      (/^\s*(?:開場|开场|入場|入场|doors?|受付)|(?:開演|开演|時間|时间)\s*(?:未公布|未定|待確認|待确认|TBA)/i.test(text) ? '' : text);
    const timeMatch = startText.match(/(?:^|[^\d])(\d{1,2}):(\d{2})(?!\d)/);
    lines.push('BEGIN:VEVENT', `UID:${ev.id}@chasing`, `DTSTAMP:${stamp}`,
      `SUMMARY:${icsEscape(title)}`);
    if (/^(cancelled|canceled|已取消|取消)$/i.test(ev.status || '')) lines.push('STATUS:CANCELLED');
    const start = timeMatch && tzToUtc(ev.date,
      timeMatch[1].padStart(2, '0') + ':' + timeMatch[2], inferTimezone(ev, null));
    if (start) {
      lines.push(`DTSTART:${icsStamp(start)}`,
        `DTEND:${icsStamp(new Date(start.getTime() + 2 * 3600000))}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${ev.date.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${nextDateStr(realDate(ev.endDate) && ev.endDate >= ev.date ? ev.endDate : ev.date)}`);
    }
    const loc = [ev.location, ev.city].filter(Boolean).join(' · ');
    if (loc) lines.push(`LOCATION:${icsEscape(loc)}`);
    const descParts = [];
    if (ev.desc) descParts.push(String(ev.desc).slice(0, 300));
    const src = ev.official_url || ev.sourceUrl || '';
    if (/^https?:\/\//.test(src) && !/[\r\n]/.test(src)) {
      lines.push(`URL:${src}`);
      descParts.push(src);
    }
    if (descParts.length) lines.push(`DESCRIPTION:${icsEscape(descParts.join('\n'))}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

export function shanghaiToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

// Keep previously verified bytes if the only difference would be the
// ingestion clock. A real change or date rollover still regenerates the file.
export function calendarBytes(data, sub, today, prior = '') {
  const stamp = icsStamp(new Date(data.updatedAt));
  const next = buildIcs(data.events, sub.artists, today, stamp);
  return prior && prior.replace(/^DTSTAMP:\d{8}T\d{6}Z(?=\r?$)/gm, 'DTSTAMP:' + stamp) === next
    ? prior : next;
}

// Match the browser's validated view. Do not copy a signed row into the
// collector's legacy events or make a calendar from a malformed ledger.
export function calendarSnapshot(data, signed) {
  validateSnapshot(data.events, 'INVALID_INPUT');
  const approved = validateFounderApproved(signed);
  if (!approved) throw Error('INVALID_LEDGER');
  const result = updatePublicCatalog(null, {sourceId:PUBLISHED_SNAPSHOT_SOURCE_ID, data}, {
    isHoldEventId, internalEvents:approved, admissionLedger:[FOUNDER_DECISION.decisionId],
  });
  if (!result.ok) throw Error('INVALID_CALENDAR_SOURCE');
  const rows = result.catalog.events.map(e => e.legacy);
  if (rows.some(e=>!e?.id || publicationBlock(e)) ||
      rows.length !== data.events.length + approved.filter(e=>!publicationBlock(e.legacy)).length ||
      new Set(rows.map(e=>e.id.toLowerCase())).size !== rows.length)
    throw Error('INVALID_CALENDAR_PROJECTION');
  return {...data,events:rows};
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  // Manual generation must honour the same source boundary as the staged job.
  // A read-only audit of already stored bytes is available via check-calendar.
  const {events:data} = readPair(readFileSync(join(root, 'data/events.json')),
    readFileSync(join(root, 'data/state.json')));
  const view = calendarSnapshot(data, JSON.parse(readFileSync(join(root,'data/founder-approved.json'))));
  const today = shanghaiToday();
  if (process.argv.length !== 2) throw Error('INVALID_OPTIONS');
  const outDir = join(root, 'calendar');
  mkdirSync(outDir, { recursive: true });
  const subs = allSubscriptions();
  for (const sub of subs) {
    const file = join(outDir, sub.slug + '.ics');
    let prior;
    try { prior = readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const next = calendarBytes(view, sub, today, prior);
    if (next !== prior) writeFileSync(file, next);
  }
  console.log('calendar ics:', subs.length, 'files, today=' + today);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
