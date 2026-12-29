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
//   2. timezone 缺失時先從 time 文字裡的時區縮寫（KST/JST/ICT…）推斷，
//      推不到才退回 Asia/Shanghai（匯出版直接退回上海，KST 場次會差 1 小時）；
//   3. 加 X-WR-CALNAME / REFRESH-INTERVAL / X-PUBLISHED-TTL，訂閱端顯示
//      日曆名並知道建議刷新節奏；
//   4. all.ics 只含白名單六組（全站口徑），不含白名單外藝人。
// DTSTAMP 取 events.json 的 updatedAt 而非生成時刻：同一份資料重跑結果
// 逐字相同，不會因重跑多出無意義 diff。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { isHoldEventId } from '../assets/founder-approved.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 與 index.html ARTIST_WHITELIST 同序（2026-12-27 Kamen 定第一批六組）。
export const ARTIST_WHITELIST = ['IVE', 'i-dle', 'KiiiKiii', 'IU', 'aespa', 'NAYEON'];
// 與 index.html REMOVED_EVENT_IDS 同步：已下架活動不得進訂閱檔。
// HOLD 身份走 assets/founder-approved.mjs 同一份守衛：不得進任何單團／組合 ICS。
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
  if (ev && ev.star === 'TWICE' && /NAYEON/i.test(title)) return 'NAYEON';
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
      parts.push(cur);
      cur = ' ' + ch;
      curBytes = 1 + b;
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

// 當地日期+時間+IANA 時區 → UTC Date（與 index.html calTzToUtc 同算法）。
export function tzToUtc(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  let utc = Date.UTC(y, m - 1, d, hh, mm);
  try {
    for (let i = 0; i < 2; i++) {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date(utc)).reduce((o, p) => ((o[p.type] = p.value), o), {});
      const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
      utc += Date.UTC(y, m - 1, d, hh, mm) - asUtc;
    }
  } catch (_) { /* 時區名無效時退回把當地時間當 UTC，總比整檔生成失敗好 */ }
  return new Date(utc);
}

export function inferTimezone(ev) {
  if (ev && ev.timezone) return ev.timezone;
  const t = String((ev && ev.time) || '');
  const m = t.match(/\b(KST|JST|HKT|TST|SGT|ICT|PHT|MYT|WIB|WITA|WIT|AEST|AEDT|EST|EDT|PST|PDT|GMT|BST|CET|CEST|CST)\b/);
  if (m) return TZ_ABBREV[m[1]];
  return 'Asia/Shanghai';
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
    .filter((ev) => ev && ev.id && DATE_RE.test(ev.date || '') && ev.date >= todayStr
      && !REMOVED_EVENT_IDS.has(ev.id) && !isHoldEventId(ev.id) && wanted.has(eventArtistKey(ev)))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1
      : String(a.time || '') < String(b.time || '') ? -1 : 1));
  for (const ev of future) {
    const title = `${eventArtistKey(ev)} ${ev.shortTitle || ev.title || ''}`.trim();
    const timeMatch = String(ev.time || '').match(/(\d{1,2}):(\d{2})/);
    lines.push('BEGIN:VEVENT', `UID:${ev.id}@chasing`, `DTSTAMP:${stamp}`,
      `SUMMARY:${icsEscape(title)}`);
    if (timeMatch) {
      const start = tzToUtc(ev.date,
        `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`, inferTimezone(ev));
      lines.push(`DTSTART:${icsStamp(start)}`,
        `DTEND:${icsStamp(new Date(start.getTime() + 2 * 3600000))}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${ev.date.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${nextDateStr(ev.date)}`);
    }
    const loc = [ev.location, ev.city].filter(Boolean).join(' · ');
    if (loc) lines.push(`LOCATION:${icsEscape(loc)}`);
    const descParts = [];
    if (ev.desc) descParts.push(String(ev.desc).slice(0, 300));
    const src = ev.official_url || ev.sourceUrl || '';
    if (/^https?:\/\//.test(src)) {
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

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const data = JSON.parse(readFileSync(join(root, 'data/events.json'), 'utf8'));
  const events = Array.isArray(data.events) ? data.events : [];
  const updated = Date.parse(data.updatedAt);
  const stamp = icsStamp(Number.isFinite(updated) ? new Date(updated) : new Date());
  // 固定生成日期可由 --today=YYYY-MM-DD 指定（HOLD 比較時避免無關過期漂移）；
  // 預設仍為 Asia/Shanghai 當日，管線行為不變。
  const todayArg = process.argv.find((a) => a.startsWith('--today='));
  const today = todayArg ? todayArg.slice('--today='.length) : shanghaiToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('invalid --today');
  const outDir = join(root, 'calendar');
  mkdirSync(outDir, { recursive: true });
  const subs = allSubscriptions();
  for (const { slug, artists } of subs) {
    writeFileSync(join(outDir, slug + '.ics'), buildIcs(events, artists, today, stamp));
  }
  console.log(`calendar ics: ${subs.length} files, today=${today}, stamp=${stamp}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
