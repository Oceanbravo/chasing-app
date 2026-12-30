// CHASING 共享行程抓取脚本
// 由 GitHub Actions 排程運行（實際成功節奏不保證，2026-12-18 後曾停約 3 天），輸出 data/events.json。
// 只用 Node 内置功能，不装任何依赖包。
//
// 数据源（共 11 个入口，Weverse / Threads 不在内——IVE 没有这两个的官方账号）：
//   1. X（付费，按量）：IVE 官方 X 账号 @IVEstarship 的新帖，$0.005/条，用 since_id 只拉新帖。
//   2. IVE 官网（免费）：抓 https://www.ive-starship.com/ 。2026-12-24 实测该址是
//      Sony/Columbia 宣传页（标题 IVE | Switch），/tour /schedule /news /events 返回同一份
//      HTML，去标签后无行程日期。抓不到行程结构时记 failed 告警，不写成无更新。
//   3. Starship 官网（免费）：GraphQL https://starship-ent.com/graphql 于 2026-12-24
//      返回 HTTP 410 gone。改走官网前端实际使用的 REST：GET /api/boards。
//   4. YouTube（免费额度）：IVE 官方频道 @IVEstarship 新视频。
//   5. IG（付费，Apify）：Apify Instagram Profile Scraper，每 2 小时查一次最新 12 条。
//   6. Berriz 公告（免费，无需登录）：IVE 官方社区 Berriz 的公告列表+详情，
//      2026-11-30 实测可用。只取最新 10 条公告，标题/正文有明确行程日期才收。
//   7. Berriz 日历（免费，无需登录）：官方社区的日历接口，2026-12-01 由用户在自己
//      电脑的 Chrome 开发者工具 Network 里抓到（云端浏览器打不开 DevTools）。
//      每月取当月 + 下月；真实日期取首尔时区（KST）的日期，见来源 7 的注释。
//   8. IVE 日本官方网站 NEWS（免费）：见来源 8 注释。
//   9. KOPIS 韩国官方演出库（免费，需 key）：见来源 9 注释。
//  10. aespa 日本官方网站 NEWS（免费）：公告发现，见来源 10/11 注释。
//  11. TWICE 官方网站 Notice（免费，JYP）：NAYEON 公告发现，见来源 10/11 注释。
//
// 每个来源都是独立函数，凭环境变量开关：没有对应的 token/key 就跳过、不报错。
// 状态文件 data/state.json 存 X 的 since_id、已解析的用户 ID、IG 上次检查时间，
// 随仓库提交，Actions 每次运行靠它接着上次继续拉。
//
// 诚实规则：只收有明确日期的内容；没有日期、时间或场地的一律写“未公布”/“待确认”，
//          绝不编造。自动抓到的条目标记 tags: ["自动抓取", "待核实"]。
//          签售会单独处理：标题/正文含 fansign/签售等词时，打上「签售会」标签，并从正文认出
//          承办平台（Starship Square / YES24 / Ktown4u 等）记到 platform 字段，网站详情页展示。
// 來源失敗與合法零筆分開記錄；發布失敗由工作流中止。
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isHoldEventId } from '../assets/founder-approved.mjs';
import { publicationBlock } from '../data-layer/adapter.mjs';
import { curatedProjection, checkContinuity, realDate, reviewReason, uniqueBatch, validEvent, validateQueue, validateSnapshot } from './pipeline-integrity.mjs';
import { spawn } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { publish } from './publish-events.mjs';
const source = new AsyncLocalStorage();
// An authenticated nonempty page can consist entirely of unrelated posts.
// Preserve the consumed page cursor without treating it as a valid event update.
const consumedPage = Symbol('consumedPage');
const rateLimited = Symbol('rateLimited');
function rows(value) {
  if (!Array.isArray(value)) throw Error('BAD_RESPONSE');
  return value;
}
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CURATED_PATH = path.join(ROOT, 'data', 'curated-events.json');
const STATE_PATH = path.join(ROOT, 'data', 'state.json');
const OUTPUT_PATH = path.join(ROOT, 'data', 'events.json');

// ---------- 可调配置（环境变量覆盖，不用改代码） ----------
// X：盯 @IVEstarship（公司官方账号，发公告行程；@IVE_twt 是成员账号，@IVEstarship_jp 是日本账号）
const X_USERNAME = process.env.X_USERNAME || 'IVEstarship';
const X_BEARER_TOKEN = process.env.X_BEARER_TOKEN || '';
// IVE 官网：默认首页；若确认了行程页地址，在仓库 Secrets 或 workflow 里设 IVE_SITE_URL 覆盖。
const IVE_SITE_URL = process.env.IVE_SITE_URL || 'https://www.ive-starship.com/';
// IG 检查间隔（小时），默认 2。预算控制就调这里：改 4 小时用量减半，改 1 小时用量翻倍。
const IG_CHECK_INTERVAL_HOURS = Number(process.env.IG_CHECK_INTERVAL_HOURS || 2);
// Apify：官方 Actor apify/instagram-profile-scraper（input: usernames + resultsType:"posts" + resultsLimit）。
const APIFY_TOKEN = process.env.APIFY_TOKEN || '';
const APIFY_ACTOR_ID = process.env.APIFY_ACTOR_ID || 'apify/instagram-profile-scraper';
const IG_USERNAME = process.env.IG_USERNAME || 'ivestarship';
const IG_RESULTS_PER_RUN = 12; // 每次运行只取最新 12 条，控制费用
// YouTube：IVE 官方频道 @IVEstarship，频道 ID 2026-11-27 于 youtube.com/@IVEstarship
// 页面核实（标题 "IVE - YouTube"，规范链接 youtube.com/channel/UC-Fnix71vRP64WXeo0ikd0Q）。
const YOUTUBE_HANDLE = 'IVEstarship';
const YOUTUBE_CHANNEL_ID_FALLBACK = 'UC-Fnix71vRP64WXeo0ikd0Q';
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY || '';

const STARSHIP_GRAPHQL = 'https://starship-ent.com/graphql'; // 2026-12-24 实测 HTTP 410 gone，保留仅作失败对照。
const STARSHIP_BOARDS = 'https://www.starship-ent.com/api/boards';

// Berriz：官方粉丝社区，API 主机 svc-api.berriz.in。
// 公告列表与详情都不用登录（IVE 2026-11-30 实测；i-dle/KiiiKiii/IU 2026-12-27 实测同构）。
// 每页固定 10 条，size 参数无效，cursor 参数在直接 GET 时被忽略，
// 故只取第一页（最新 10 条）——已知限制：高频发公告时 45 天窗口内公告可能被挤出第一页。
// 第一批 6 团中 Berriz 四席（2026-12-27 创始人拍板）；aespa/NAYEON 见来源 10/11。
// slug 全小写，IVE 例外大写。i-dle 日历几乎为空（Cube 未维护，2026-12-27 实测
// 12 月至次年 2 月仅生日），只走公告。IU 日历 ETC 噪音多（2027-01 实测 38 条中 31 条 ETC），
// 只收 CONCERT/FANSIGN/EVENT 白名单；其余团沿用原 skip 名单，IVE 行为不变。
const BERRIZ_API = 'https://svc-api.berriz.in/service/v1';
const BERRIZ_GROUPS = [
  { star: 'IVE', id: 7, slug: 'IVE' },
  { star: 'i-dle', id: 17, slug: 'i-dle', calendar: false },
  { star: 'KiiiKiii', id: 2, slug: 'kiiikiii' },
  { star: 'IU', id: 5, slug: 'iu', calendarTypes: ['CONCERT', 'FANSIGN', 'EVENT'] },
];
// 公告详情页的单条链接格式未经核实，来源链接统一用公告列表页（可公开访问）。
const berrizNoticeUrl = (g) => `https://berriz.in/en/${g.slug}/notice/`;
const berrizCalendarUrl = (g) => `https://berriz.in/en/${g.slug}/calendar/`;

// Berriz 日历时间换算：startDate 是 UTC 时间，真实日期取首尔时区（KST, UTC+9）的日期。
// 全日程条目存为次日 00:00 KST（即前一日 15:00Z），所以 UTC 日期会比真实日期早一天，
// 必须按 KST 换算——已核实：MMA（11-14T15:00Z→11-15）、AAA（12-05T15:00Z→12-06）、
// SBS 歌谣大战（12-23T15:00Z→12-24）、Liz 生日（11-20T15:00Z→11-21）、
// KGMA（11-07T15:00Z→11-08，Liz 主持 Day 2）、NOL（10-17T15:00Z→10-18，IVE 演 Day 2）。
// 带真实时间的条目（如 04:00Z = 13:00 KST 的签售会）按 KST 换算后日期与 UTC 日期一致。
function kstDate(iso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
function kstTime(iso) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

// 标题/简介里出现这些词才可能是行程（演唱会、签售、回归、颁奖等），缺一不可：
// 还必须同时出现明确日期，否则丢弃。
const SCHEDULE_KEYWORDS = [
  'concert', 'encore', 'tour', 'showcase', 'fan meeting', 'fanmeeting',
  'comeback', 'festival', 'awards', 'ceremony', 'pop-up', 'popup',
  'listening party', 'fansign', 'exhibition',
  '演唱会', '安可', '巡演', '见面会', '回归', '音乐节', '颁奖', '快闪',
  '听歌会', '签售', '首演', '开唱', '展览', '전시회', '개봉', '발매',
  '팬사인', '팬싸인', '팬미팅', '콘서트', '쇼케이스',
];

// 已知场馆（只在原文明确提到时才填，不猜）：
// 键是原文里会出现的词，值是 [城市, 场地, scope]
const KNOWN_VENUES = [
  ['KSPO', ['首尔', 'KSPO DOME', '韩国']],
  ['Gocheok', ['首尔', '高尺天空巨蛋 Gocheok Sky Dome', '韩国']],
  ['高尺', ['首尔', '高尺天空巨蛋 Gocheok Sky Dome', '韩国']],
  ['KINTEX', ['高阳', 'KINTEX', '韩国']],
  ['MUFG', ['东京', 'MUFG Stadium（日本国立竞技场）', '亚洲']],
  ['Tokyo Dome', ['东京', '东京巨蛋 Tokyo Dome', '亚洲']],
  ['Kaohsiung National Stadium', ['高雄', '高雄国家体育场', '亚洲']],
  ['高雄国家体育场', ['高雄', '高雄国家体育场', '亚洲']],
  ['高雄國家體育場', ['高雄', '高雄国家体育场', '亚洲']],
];

const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11,
  december: 12, dec: 12,
};

function log(...args) { console.log('[fetch-events]', ...args); }
// state.json and workflow logs are readable outside the review team. Never
// persist HTTP bodies, credentials, or parser excerpts as diagnostics.
function diagnostic(value) {
  let message = String(value?.message ?? value);
  for (const secret of [APIFY_TOKEN, X_BEARER_TOKEN, YOUTUBE_API_KEY, process.env.KOPIS_API_KEY]) {
    if (secret) message = message.replaceAll(secret, '[redacted]').replaceAll(encodeURIComponent(secret), '[redacted]');
  }
  return message.replace(/https?:\/\/\S+/gi, '[url]').replace(/[\r\n]/g,' ').slice(0,240);
}
function warn(...args) {
  const entry = source.getStore();
  const msg = diagnostic(args.map((a) => String(a)).join(' '));
  if (entry) entry.errors.push(msg);
  console.warn('[fetch-events][warn]', msg);
}
// 部分失败（单团/单条详情/单月）：不作废整批，但绝不静默——记入 report.partialErrors
// 随 state.sources 落盘，notify-pending 据此发 Slack 告警（2026-12-27 复核退回项）。
function partialWarn(star, kind, detail) {
  const entry = source.getStore();
  const error = diagnostic(detail);
  if (entry) (entry.partialErrors ??= []).push({ star, kind, error });
  console.warn(`[fetch-events][warn] 部分失败 [${star}] ${kind}：${error}`);
}
// 在来源上下文里跑一个 provider，收集 errors/partialErrors（build 与测试共用）。
export async function collectSource(fn) {
  const entry = { errors: [], partialErrors: [] };
  try {
    const items = await source.run(entry, fn);
    return { entry, items };
  } catch (e) {
    if (!entry.errors.length) entry.errors.push(e instanceof SyntaxError ? 'INVALID_JSON' : diagnostic(e));
    return { entry, items: undefined };
  }
}

function stripTags(s) {
  return (s || '')
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#8211;/g, '-')
    .replace(/&#8212;/g, '-').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// 从文本里找明确日期。只返回能确定年月日的日期，否则返回 null（绝不猜）。
// 支持：2027-01-29 / 2027.01.29 / 2027/01/29 / January 29, 2027 / 29 January 2027 /
//      2027年1月29日 / 1月29日 / 11월 29일（韩文“月日”，年份取参考日期的年份）。
function extractDate(text, refDate) {
  if (!text) return null;
  const t = text;
  let m = t.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) {
    const d = toISO(+m[1], +m[2], +m[3]);
    if (d) return d;
  }
  m = t.match(/(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/i);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    const day = +m[2];
    let year = m[3] ? +m[3] : refDate.getUTCFullYear();
    let d = toISO(year, month, day);
    // 没写年份且按当年算已过去，就顺延到下一年（例如 11 月看到 "January 29"）。
    if (!m[3] && d && d < refDate.toISOString().slice(0, 10)) d = toISO(year + 1, month, day);
    if (d) return d;
  }
  m = t.match(/(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{4})/i);
  if (m) {
    const d = toISO(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    if (d) return d;
  }
  m = t.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (m) {
    const d = toISO(+m[1], +m[2], +m[3]);
    if (d) return d;
  }
  m = t.match(/(\d{1,2})月(\d{1,2})日/);
  if (m) {
    let year = refDate.getUTCFullYear();
    let d = toISO(year, +m[1], +m[2]);
    if (d && d < refDate.toISOString().slice(0, 10)) d = toISO(year + 1, +m[1], +m[2]);
    if (d) return d;
  }
  // 韩文带年份：2026년 12월 13일
  m = t.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/);
  if (m) {
    const d = toISO(+m[1], +m[2], +m[3]);
    if (d) return d;
  }
  // 韩文：11월 29일（年份取参考日期；若已过去则下一年）
  m = t.match(/(\d{1,2})월\s*(\d{1,2})일/);
  if (m) {
    let year = refDate.getUTCFullYear();
    let d = toISO(year, +m[1], +m[2]);
    if (d && d < refDate.toISOString().slice(0, 10)) d = toISO(year + 1, +m[1], +m[2]);
    if (d) return d;
  }
  return null;
}

function toISO(y, mo, d) {
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

function hasScheduleKeyword(text) {
  const lower = (text || '').toLowerCase();
  return SCHEDULE_KEYWORDS.some((k) => lower.includes(k.toLowerCase()));
}

export function matchKnownVenue(text) {
  const hits = new Map();
  for (const [key, value] of KNOWN_VENUES) {
    if (String(text || '').toLowerCase().includes(key.toLowerCase())) hits.set(value[1], value);
  }
  return hits.size === 1 ? [...hits.values()][0] : null;
}

// 签售会判定与承办平台识别：只认正文里明确写出的平台名，认不出就写「待确认」，绝不猜。
const FANSIGN_KEYWORDS = ['fansign', 'fan sign', '签售', '팬사인', '팬싸인'];
const KNOWN_PLATFORMS = [
  ['Starship Square', ['starship square', '스타쉽스퀘어', '星船商城']],
  ['YES24', ['yes24']],
  ['Aladin', ['aladin', '알라딘']],
  ['Ktown4u', ['ktown4u']],
  ['Withmuu', ['withmuu', '위드뮤']],
  ['Makestar', ['makestar', '메이크스타']],
  ['Everline', ['everline', '에버라인']],
  ['Soundwave', ['soundwave', '사운드웨이브']],
  ['DearMyMuse', ['dearmymuse', '디어마이뮤즈']],
  ['Apple Music', ['apple music', '애플뮤직']],
  ['Music Korea', ['music korea', '뮤직코리아']],
  ['Hottracks', ['hottracks', '핫트랙스']],
  ['Interpark', ['interpark', '인터파크']],
  ['Weverse Shop', ['weverse shop', '위버스샵']],
  ['YIZHIYU', ['yizhiyu']],
  ['Hello Live', ['hello live', '헬로라이브']],
  ['Beatroad', ['beatroad', '비트로드']],
  ['XINGQIANJU', ['xingqianju', 'xingqianj']],
  ['KMStation', ['kmstation']],
  ['JINGDONG', ['jingdong']],
  ['YETIMALL', ['yetimall']],
  ['K-MONSTAR', ['k-monstar', 'kmonstar']],
  ['IDOLSHOP', ['idolshop']],
  ['NY MUSIC', ['ny music']],
];

function isFansign(text) {
  const lower = (text || '').toLowerCase();
  return FANSIGN_KEYWORDS.some((k) => lower.includes(k.toLowerCase()));
}

function matchPlatform(text) {
  const lower = (text || '').toLowerCase();
  for (const [name, keys] of KNOWN_PLATFORMS) {
    if (keys.some((k) => lower.includes(k.toLowerCase()))) return name;
  }
  return null;
}

const GENERIC_SOURCE_URLS = new Set([...BERRIZ_GROUPS.flatMap((g) => [berrizCalendarUrl(g), berrizNoticeUrl(g)]), IVE_SITE_URL,
  `https://www.instagram.com/${IG_USERNAME}/`]);
// 2026-12-21 清假輪隔離名單（退回修改後剩 2 筆：SG 零售商日期衝突、MINIVE 香港
// 主辦官方頁未直核到；PUBG 兩筆與 ASEA 已回主辦方核實恢復）。previous 回填與
// 重抓都不得復活；不只擋 id，同活動以新 auto- id 重抓也按日期+關鍵詞指紋擋。
// 復站條件見 dedupe 註釋：原 id 須同時移出前端 REMOVED_EVENT_IDS，或用新 id。
const QUARANTINED_IDS = new Set(['ive-sg-1223', 'ive-minive-hk-1204']);
// 創始人 2026-12-24 決定：發歌／綜藝非線下活動不上站。
// 只排除這兩個 ID。不整類排除 RELEASE／BROADCAST：打歌舞台、頒獎禮可能有線下場次；
// 類型級排除等創始人決定。
export const FOUNDER_EXCLUDED_IDS = new Set([
  'auto-berriz-cal-6b07a23690ffb213e402bf5d', // 12-02 Renegade 發布
  'auto-berriz-cal-6b18bbf102675887c25a518c', // 12-16 Rei 綜藝
  'auto-berriz-cal-6b2c7546f4f3b6eb341a2323', // 2027-01-23 北京簽售日曆版，已核實上站 curated ive-fansign-yizhiyu-beijing-0123，防回流待核誤報
  'auto-berriz-3049', // 同場 Berriz 公告海報版，已核實上站，防回流待核誤報
  'auto-kopis-PF309127', // 首爾安可 KOPIS 版，已有 curated 三場 ive-encore-0129/0130/0131，防回流待核誤報（2026-12-26 KOPIS 首跑抓到）
  // 2026-12-26 清待核積壓 18 條：全部已有 curated 對應條目（或已判定不上），防回流
  'auto-berriz-cal-6afd54c06337e3f8d90457e8',
  'auto-berriz-cal-6afec68590ffb213e402bf2a',
  'auto-berriz-cal-6af429c72d7ec342cd8f6834',
  'auto-berriz-cal-6b039d6690ffb213e402bf42',
  'auto-berriz-cal-6afec6a1547873971150da27',
  'auto-berriz-cal-6b04ffa05b871688bed640ff',
  'auto-berriz-2884',
  'auto-berriz-cal-6af6aef22d7ec342cd8f6844',
  'auto-berriz-cal-6b1a0ea1719aa89886961edb',
  'auto-berriz-cal-6af13b76419ea001ab0b3ce9',
  'auto-berriz-cal-6b20ae72057892e1853fb649',
  'auto-berriz-3033',
  'auto-berriz-cal-6b28efd7eda1c9eaf391b102',
  'auto-berriz-cal-6b28b28d36de9f29b18ea848',
  'auto-berriz-2962',
  'auto-berriz-cal-6affd53d8bf2626f73af4f1b',
  'auto-berriz-cal-6affd55090ffb213e402bf30',
  'auto-berriz-cal-6affd56690ffb213e402bf31',
  // 2026-12-27 待核33条分流（PR #67）：state 清空只防 Slack 重报，id 写进代码才防回流。
  // 同场18：已有 curated 对应条目（IU 世巡公告/日历、美延 fan-con、KiiiKiii Apple Music
  // 签售/MBC/金唱片/D AWARDS），防回流待核误报。
  'auto-berriz-2850', 'auto-berriz-2899', 'auto-berriz-2944', 'auto-berriz-2977', 'auto-berriz-3022',
  'auto-berriz-cal-6b1fed2eb5c2dc885c1f8857', 'auto-berriz-cal-6b1fed67b5c2dc885c1f8858',
  'auto-berriz-cal-6b1fedf4c491db8ed9f1b881', 'auto-berriz-cal-6b1fee2e7cf2033aa3c836a7',
  'auto-berriz-cal-6b1feea4b5c2dc885c1f8859', 'auto-berriz-cal-6b1feeb9b5c2dc885c1f885a',
  'auto-berriz-cal-6b1feed1b5c2dc885c1f885b',
  'auto-berriz-3057', // 美延 fan-con 公告，已上站 idle-miyeon-fancon-seoul-0131
  'auto-berriz-3043', 'auto-berriz-cal-6b2b32fcf4f3b6eb341a2318', // KiiiKiii Apple Music 签售公告+日历
  'auto-berriz-cal-6b1f4494c491db8ed9f1b837', // KiiiKiii MBC 歌谣大祭典日历
  'auto-berriz-cal-6b07cdad5d3c694c0b8510c1', // KiiiKiii 金唱片日历
  'auto-berriz-cal-6aea8f0dcb809b25f3bd013c', // KiiiKiii D AWARDS 日历
  // 不上15：i-dle 发歌3、NHK 周更4、KiiiKiii 已结束签售6、KBS/SBS 已播年末广播2。
  'auto-berriz-2976', 'auto-berriz-3042', 'auto-berriz-3061',
  'auto-berriz-cal-6b165c340bef072de5b2530f', 'auto-berriz-cal-6b165c600bef072de5b25310',
  'auto-berriz-cal-6b165c7c0bef072de5b25311', 'auto-berriz-cal-6b165c9a0bef072de5b25312',
  'auto-berriz-2871', 'auto-berriz-cal-6b0a396deb4db64717988f00',
  'auto-berriz-2998', 'auto-berriz-cal-6b20a8c57cf2033aa3c836b6',
  'auto-berriz-3003', 'auto-berriz-cal-6b2201277cf2033aa3c836c6',
  'auto-berriz-cal-6b129ccd719aa89886961eb1', 'auto-berriz-cal-6af15a4743c3109d984b509a',
  // 2026-12-29 清待核积压9条：aespa 日本官网旧公告，内容已核实上站（四场巨蛋等），
  // state 清空只防 Slack 重报，id 写进代码才防下一轮抓取回流 pendingReview。
  'auto-aespa-jp-happyholiday2026', 'auto-aespa-jp-kissntell-remix',
  'auto-aespa-jp-dometour2027-fc', 'auto-aespa-jp-dometour2027-fc02',
  'auto-aespa-jp-dometour2027-smtown', 'auto-aespa-jp-dometour2027-premiumseat',
  'auto-aespa-jp-dometour2027-docomo', 'auto-aespa-jp-dometour2027-general',
  'auto-aespa-jp-dometour2027-general2',
]);
export function isFounderExcluded(ev) {
  return Boolean(ev && FOUNDER_EXCLUDED_IDS.has(ev.id));
}
const QUARANTINE_FINGERPRINTS = [
  { dates: ['2026-12-23', '2026-12-24'], words: ['season', 'midnight tea party', '年历', '年歷', '시즌'] },
  { dates: ['2026-12-04'], words: ['minive'] },
];
export function isQuarantined(ev) {
  if (!ev) return false;
  if (isHoldEventId(ev?.id) || publicationBlock(ev) || isFounderExcluded(ev)) return true;
  if (QUARANTINED_IDS.has(ev.id)) return true;
  const text = `${ev.title || ''} ${ev.desc || ''} ${ev.location || ''} ${ev.city || ''}`.toLowerCase();
  return QUARANTINE_FINGERPRINTS.some(f => f.dates.includes(ev.date)
    && f.words.some(w => text.includes(w))
    // MINIVE 指紋只擋香港筆，不誤殺同日其他地區
    && (!f.words.includes('minive') || /香港|hong kong|hopewell|合和/.test(text)));
}
// 新 auto 筆（previous/curated 都沒有的 id）未經人工核實不直接上站：進待核清單
// （state.pendingReview），人工核實寫進 curated 後才發布。publish 是舊 API 的已知 ID 桶，build 只比對提示。
// 注意：state.json 在公開倉庫，pendingReview 的未核實原文公開可見（不在網站畫面）。
export function partitionAuto(auto, knownIds) {
  const publish = [], pending = [];
  for (const ev of auto) (knownIds.has(ev?.id) ? publish : pending).push(ev);
  return { publish, pending };
}
// 待核清單跨輪累積去重（來源失敗輪不丟舊清單）：同 id 以本輪為準，
// 已進 curated/previous（knownIds）或命中隔離指紋的舊待核自動清掉。
export function mergePendingReview(oldList, newList, knownIds = new Set()) {
  const byId = new Map();
  for (const ev of [...(Array.isArray(oldList) ? oldList : []), ...(Array.isArray(newList) ? newList : [])]) {
    if (!ev || typeof ev.id !== 'string' || !ev.id || knownIds.has(ev.id) || isQuarantined(ev)) continue;
    byId.set(ev.id, ev);
  }
  return [...byId.values()].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) || a.id.localeCompare(b.id));
}

function makeAutoEvent({ id, star, title, date, sourceUrl, venueHint, sourceLabel, rawText, time, extraTags }) {
  const [city, location, scope] = venueHint || ['待确认', '待确认', '全球'];
  const fansign = isFansign(rawText || title);
  const platform = fansign ? (matchPlatform(rawText || '') || '待确认') : null;
  const ev = {
    id,
    star,
    title: title.length > 80 ? title.slice(0, 77) + '…' : title,
    date,
    time: time || '未公布',
    location,
    scope,
    city,
    category: 'Kpop',
    tags: [...new Set([...(fansign ? ['签售会'] : []), ...(extraTags || []), '自动抓取', '待核实'])],
    desc: `自动抓取（${sourceLabel}），未经人工核实，时间与场地以官方口径为准。`,
    address: location,
    route: [],
    // 清假輪：通用首頁/列表頁不是逐筆入口，留空；不再生成與活動無關的 vote_url。
    ticket_url: GENERIC_SOURCE_URLS.has(sourceUrl) ? '' : sourceUrl,
    guide: {
      checklist: ['以官方口径为准'],
      security: ['不要向陌生人转账购买，警惕假票'],
    },
  };
  if (platform) ev.platform = platform;
  return ev;
}

const stableSuffix = value => createHash('sha256').update(value.normalize('NFKC')).digest('hex').slice(0, 24);
const nativeId = id => (typeof id === 'string' && /^[\w-]{1,128}$/.test(id) && !/^(undefined|null)$/i.test(id)) ||
  (Number.isSafeInteger(id) && id > 0);

async function fetchJson(url, options, timeoutMs = 20000) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  try { return await res.json(); }
  catch (e) {
    if (e instanceof SyntaxError) throw Error('INVALID_JSON');
    throw e;
  }
}

// ================= 来源 1：X（付费，按量） =================
// 官方 API v2，按量收费：读一条帖子 $0.005；24 小时内重复读取同一资源去重计费。
// 用 since_id 只拉新帖：IVE 官方账号一天约 1–3 条新帖，一个月约 $0.15–0.5。
// 需要 Secrets：X_BEARER_TOKEN（App-Only Bearer Token）。没有就跳过。
export async function fetchX(state) {
  if (!X_BEARER_TOKEN) {
    log('X：无 X_BEARER_TOKEN，跳过。');
    return null;
  }
  const out = [];
  try {
    const headers = { Authorization: `Bearer ${X_BEARER_TOKEN}` };
    // 用户 ID 很稳定，解析一次后存 state，避免每次花 $0.010 重复解析。
    let userId = state.xUserId;
    if (!userId) {
      const u = await fetchJson(
        `https://api.x.com/2/users/by/username/${X_USERNAME}?user.fields=id`,
        { headers },
      );
      userId = u.data && u.data.id;
      if (!userId) { warn('X：解析用户 ID 失败，跳过。'); return []; }
      state.xUserId = userId;
    }
    // 只拉原创帖（排除转推与回复），最多 10 条；since_id 让每次只返回上次之后的新帖。
    let url = `https://api.x.com/2/users/${userId}/tweets?max_results=10&exclude=retweets,replies&tweet.fields=created_at`;
    if (state.xSinceId) url += `&since_id=${encodeURIComponent(state.xSinceId)}`;
    const data = await fetchJson(url, { headers });
    if (data.errors) throw Error('X_API_ERROR');
    const tweets = rows(data.data ?? (data.meta?.result_count === 0 ? [] : null)).slice().reverse(); // 从旧到新处理
    let maxId = state.xSinceId;
    for (const tw of tweets) {
      if (typeof tw?.id !== 'string' || !/^\d+$/.test(tw.id) || typeof tw.text !== 'string')
        throw Error('INVALID_TWEET');
      if (maxId == null || BigInt(tw.id) > BigInt(maxId)) maxId = tw.id;
      const text = tw.text || '';
      if (!hasScheduleKeyword(text)) continue;
      const ref = tw.created_at ? new Date(tw.created_at) : new Date();
      const date = extractDate(text, ref);
      if (!date) continue; // 没有明确日期就不要，绝不编造。
      out.push(makeAutoEvent({
        id: `auto-x-${tw.id}`,
        star: 'IVE',
        title: text.replace(/\s+/g, ' ').trim(),
        date,
        sourceUrl: `https://x.com/${X_USERNAME}/status/${tw.id}`,
        venueHint: matchKnownVenue(text),
        sourceLabel: 'X @' + X_USERNAME,
        rawText: text,
      }));
    }
    state.xSinceId = maxId;
    if (tweets.length) state[consumedPage] = true;
    log(`X：读到 ${tweets.length} 条新帖，新增 ${out.length} 条候选。`);
  } catch (e) {
    warn('X 抓取失败，跳过：', e.message);
  }
  return out;
}

// ================= 来源 2：IVE 官网（免费，HTML） =================
// 2026-12-24 直核：https://www.ive-starship.com/ HTTP 200，HTML 98387 字节，
// <title>IVE | Switch</title>，去标签可见文本约 338 字，无行程日期/关键词。
// /tour /schedule /news /events 返回同一份宣传页。不能把 0 条写成 empty/无更新。
export async function fetchIveSite() {
  const out = [];
  try {
    const res = await fetch(IVE_SITE_URL, {
      headers: { 'User-Agent': 'CHASING-events-bot/1.0 (+https://laicheukwan.github.io/chasing-app/)' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) { warn(`IVE 官网返回 HTTP ${res.status}，按 failed 告警，不记为无更新。`); return []; }
    const html = await res.text();
    const text = stripTags(html);
    const title = ((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || '').trim();
    log(`IVE 官网：HTTP ${res.status}，HTML ${html.length} 字，去标签 ${text.length} 字，标题 ${title || '（无）'}`);
    if (text.length < 200) {
      warn(`IVE 官网返回内容过少（去标签 ${text.length} 字），按 failed 告警，不记为无更新。`);
      return [];
    }
    // 按句切分：只有同时含日期与行程关键词的句子才可能是行程。
    const now = new Date();
    const sentences = text.split(/(?<=[。!?\n])\s+/);
    for (const s of sentences) {
      if (!hasScheduleKeyword(s)) continue;
      const date = extractDate(s, now);
      if (!date) continue;
      const d = new Date(date + 'T00:00:00Z');
      if (d - now > 90 * 24 * 3600 * 1000 || now - d > 2 * 24 * 3600 * 1000) continue;
      out.push(makeAutoEvent({
        id: `auto-ive-${stableSuffix(s)}`,
        star: 'IVE',
        title: s.trim().slice(0, 80),
        date,
        sourceUrl: IVE_SITE_URL,
        venueHint: matchKnownVenue(s),
        sourceLabel: 'IVE 官网',
        rawText: s,
      }));
    }
    if (!out.length && (!hasScheduleKeyword(text) || !extractDate(text, now))) {
      warn(`IVE 官网无行程结构：标题「${title || '无'}」，去标签 ${text.length} 字，无日期+行程关键词，按 failed 告警，不记为无更新。`);
      return [];
    }
    log(`IVE 官网：新增 ${out.length} 条候选。`);
  } catch (e) {
    warn('IVE 官网抓取失败，按 failed 告警：', e && e.message ? e.message : e);
  }
  return out;
}

// ================= 来源 3：Starship 官网（免费，REST） =================
// 官网是 React 单页应用，首屏 HTML 是空壳。旧 GraphQL
//   POST https://starship-ent.com/graphql
// 2026-12-24 实测 HTTP 410，正文 gone。官网 JS（main.1aada77e.js）已改为：
//   GET https://www.starship-ent.com/api/boards?category=notice&page=1&pageSize=20
//   GET https://www.starship-ent.com/api/boards/{id}?category=notice
// artist=IVE 实测返回空列表，故仍取最新 20 条公告、按标题含 IVE/아이브 过滤。
export async function fetchStarship() {
  const out = [];
  try {
    const headers = { 'User-Agent': 'CHASING-events-bot/1.0', Accept: 'application/json' };
    // 2026-12-29 实测诊断（STARSHIP WEEK 纽约展漏抓）：/api/boards?category=notice
    // 最新一条停在 2026.11.04（演员/CRAVITY），IVE 相关公告自 2023 年后未再更新、
    // KiiiKiii 最新 2026.08.10 专辑公告；search=IVE/KiiiKiii 同样只有旧专辑公告，
    // 无展览/行程。旧逻辑只看最新20条标题含 IVE，必然 0 条且被记 empty（假健康）。
    // 修法：①最新列表 + search=IVE/KiiiKiii 三路合并去重，标题匹配 IVE/KiiiKiii；
    // ②最新公告日期超过 45 天未更新 = 源陈旧，按 failed 告警（进 Slack，去重），
    //    不再记 empty 冒充无更新；源恢复更新后自动回到 ok/empty。
    const lists = await Promise.all([
      fetchJson(`${STARSHIP_BOARDS}?category=notice&page=1&pageSize=20`, { headers }),
      fetchJson(`${STARSHIP_BOARDS}?category=notice&page=1&pageSize=20&search=IVE`, { headers }),
      fetchJson(`${STARSHIP_BOARDS}?category=notice&page=1&pageSize=20&search=KiiiKiii`, { headers }),
    ]);
    const byId = new Map();
    for (const list of lists) for (const board of rows(list && list.boards)) {
      if (!board || !nativeId(board.id) || typeof board.title !== 'string' || !board.title.trim())
        throw Error('INVALID_BOARD');
      const key = String(board.id);
      const prior = byId.get(key);
      if (prior && (prior.title !== board.title || prior.date !== board.date)) throw Error('BOARD_CONFLICT');
      if (!prior) byId.set(key, board);
    }
    const boards = [...byId.values()];
    const latest = (lists[0] && Array.isArray(lists[0].boards) && lists[0].boards[0]) || null;
    const latestDate = latest && latest.date ? new Date(String(latest.date).replace(/\./g, '-')) : null;
    const now = new Date();
    for (const b of boards) {
      const title = b.title.normalize('NFKC');
      const ive = /(?:^|[^a-z0-9])ive(?![a-z0-9])|아이브/i.test(title);
      const kii = /(?:^|[^a-z0-9])kiiikiii(?![a-z0-9])|키키/i.test(title);
      if (!ive && !kii) continue;
      if (ive && kii) {
        partialWarn('Starship', '公告', 'Starship ' + b.id + ' REVIEW_IDENTITY');
        continue;
      }
      const star = ive ? 'IVE' : 'KiiiKiii';
      // 公告日期 45 天内的才看，避免翻旧闻。
      const pub = b.date ? new Date(String(b.date).replace(/\./g, '-')) : null;
      if (pub && !Number.isNaN(pub.getTime()) && now - pub > 45 * 24 * 3600 * 1000) continue;
      let detail = null;
      try {
        detail = await fetchJson(
          `${STARSHIP_BOARDS}/${encodeURIComponent(b.id)}?category=notice`,
          { headers },
        );
      } catch (e) { partialWarn(star, 'Starship 公告详情', `公告 ${b.id} 详情读取失败：${e.message}`); continue; }
      if (!detail || (!detail.title && !detail.desc)) {
        partialWarn(star, 'Starship 公告详情', 'Starship ' + b.id + ' INVALID_DETAIL'); continue;
      }
      const text = `${detail.title || b.title || ''}\n${detail.desc || b.desc || ''}`;
      if (!hasScheduleKeyword(text)) continue;
      const ref = pub && !Number.isNaN(pub.getTime()) ? pub : now;
      const date = extractDate(text, ref);
      if (!date) continue; // 没有明确的行程日期就不要。
      out.push(makeAutoEvent({
        id: `auto-starship-${b.id}`,
        star,
        title: (detail.title || b.title).trim(),
        date,
        sourceUrl: `https://www.starship-ent.com/board/notice/${b.id}`,
        venueHint: matchKnownVenue(text),
        sourceLabel: 'Starship 官网公告',
        rawText: text,
      }));
    }
    log(`Starship 官网：合并 ${boards.length} 条公告（最新 ${latest ? latest.date : '无'}），IVE/KiiiKiii 相关新增 ${out.length} 条候选。`);
    if (!out.length && latestDate && !Number.isNaN(latestDate.getTime())
        && now - latestDate > 45 * 24 * 3600 * 1000) {
      warn(`Starship 官网公告源陈旧：最新公告 ${latest.date} 已超45天未更新，IVE/KiiiKiii 行程不在此源（2026-12-29 实测），按 failed 告警，不记为无更新。`);
      return [];
    }
  } catch (e) {
    warn('Starship 官网抓取失败，按 failed 告警：', e && e.message ? e.message : e);
  }
  return out;
}

// ================= 来源 4：YouTube（免费额度） =================
// IVE 官方频道 @IVEstarship，频道 ID 2026-11-27 于频道页核实。
// 需要 Secrets：YOUTUBE_API_KEY。没有就跳过。
async function fetchYouTube() {
  if (!YOUTUBE_API_KEY) {
    log('YouTube：无 YOUTUBE_API_KEY，跳过。');
    return null;
  }
  const out = [];
  try {
    let channelId = YOUTUBE_CHANNEL_ID_FALLBACK;
    try {
      const j = await fetchJson(
        `https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=${YOUTUBE_HANDLE}&key=${YOUTUBE_API_KEY}`,
      );
      if (j.items && j.items[0] && j.items[0].id) channelId = j.items[0].id;
    } catch (e) { warn('YouTube 解析频道 ID 失败，用兜底常量：', e.message); }

    // 查官方频道最新视频（100 单位/次，每小时跑一次约 2400 单位/天，免费额度 10000/天）。
    const data = await fetchJson(
      `https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${channelId}&type=video&order=date&maxResults=10&key=${YOUTUBE_API_KEY}`,
    );
    if (data.error) {
      warn('YOUTUBE_API_ERROR');
      return [];
    }
    const now = new Date();
    for (const item of rows(data.items)) {
      if (!nativeId(item?.id?.videoId) || !item.snippet?.title?.trim()) throw Error('INVALID_VIDEO');
      const s = item.snippet;
      const published = new Date(s.publishedAt || now);
      // 只看最近 30 天的视频，避免把旧视频翻出来当新行程。
      if (now - published > 30 * 24 * 3600 * 1000) continue;
      const text = `${s.title || ''} ${s.description || ''}`;
      if (!hasScheduleKeyword(text)) continue;
      const date = extractDate(text, published);
      if (!date) continue; // 没有明确日期就不要，绝不编造。
      out.push(makeAutoEvent({
        id: `auto-yt-${item.id.videoId}`,
        star: 'IVE',
        title: (s.title || 'IVE 官方视频').trim(),
        date,
        sourceUrl: `https://www.youtube.com/watch?v=${item.id.videoId}`,
        venueHint: matchKnownVenue(text),
        sourceLabel: 'YouTube @' + YOUTUBE_HANDLE,
        rawText: text,
      }));
    }
    log(`YouTube：新增 ${out.length} 条候选。`);
  } catch (e) {
    warn('YouTube 抓取失败，跳过：', e.message);
  }
  return out;
}

// ================= 来源 5：IG（付费，Apify） =================
// Apify 官方 Actor apify/instagram-profile-scraper，input：
//   { usernames: ["ivestarship"], resultsType: "posts", resultsLimit: 12 }
// 每次运行返回账号最新 12 条帖子。费用：$2.30/1,000 条结果；
// 每 2 小时跑一次：12 条 × 12 次/天 × 30 天 ≈ 4,320 条/月 ≈ $10，
// 在 Starter $19/月（含 $19 用量）额度内。间隔由 IG_CHECK_INTERVAL_HOURS 控制。
// 需要 Secrets：APIFY_TOKEN。没有就跳过。API 文档：
//   POST /v2/acts/{actor}/runs → 轮询运行状态 → GET /v2/datasets/{id}/items
// 注意：这是非官方抓取——Instagram 官方不允许拉取他人账号帖子，
// 第三方监控可能不稳定、被限流或封禁，抓到的数据只当“待核实”的补充。
export async function fetchInstagram(state) {
  if (!APIFY_TOKEN) {
    log('IG：无 APIFY_TOKEN，跳过。');
    return null;
  }
  const now = Date.now();
  const last = state.igLastCheck ? new Date(state.igLastCheck).getTime() : 0;
  if (now - last < IG_CHECK_INTERVAL_HOURS * 3600 * 1000) {
    state[rateLimited] = true;
    log(`IG：距上次检查不足 ${IG_CHECK_INTERVAL_HOURS} 小时，跳过（控费）。`);
    return null;
  }
  const out = [];
  try {
    const actorPath = APIFY_ACTOR_ID.replace('/', '~');
    const startRes = await fetch(
      `https://api.apify.com/v2/acts/${actorPath}/runs?token=${APIFY_TOKEN}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usernames: [IG_USERNAME],
          resultsType: 'posts',
          resultsLimit: IG_RESULTS_PER_RUN,
        }),
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!startRes.ok) throw new Error(`启动运行失败 HTTP ${startRes.status}`);
    const run = await startRes.json().catch(() => { throw Error('APIFY_INVALID_JSON'); });
    const runId = run.data && run.data.id;
    const datasetId = run.data && run.data.defaultDatasetId;
    if (!runId || !datasetId) throw new Error('Apify 未返回运行 ID 或数据集 ID');

    // 轮询运行状态，最多约 5 分钟。
    let status = '';
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 15000));
      const s = await fetchJson(`https://api.apify.com/v2/actor-runs/${runId}?token=${APIFY_TOKEN}`, {}, 20000);
      status = s.data && s.data.status;
      if (status === 'SUCCEEDED' || status === 'FAILED' || status === 'ABORTED' || status === 'TIMED-OUT') break;
    }
    if (status !== 'SUCCEEDED') {
      warn(`IG：Apify 运行未成功（状态 ${status}），跳过，本次不更新检查时间，下次再试。`);
      return [];
    }
    const items = await fetchJson(
      `https://api.apify.com/v2/datasets/${datasetId}/items?format=json&limit=${IG_RESULTS_PER_RUN}&token=${APIFY_TOKEN}`,
      {}, 30000,
    );
    const ref = new Date();
    for (const it of rows(items)) {
      const caption = it.caption || '';
      const text = `${caption}`;
      if (!hasScheduleKeyword(text)) continue;
      const published = it.timestamp ? new Date(it.timestamp) : ref;
      const date = extractDate(text, published);
      if (!date) continue; // 没有明确日期就不要。
      const shortcode = it.shortCode || it.id || '';
      if (shortcode && !nativeId(shortcode)) throw Error('INVALID_POST_ID');
      out.push(makeAutoEvent({
        id: `auto-ig-${shortcode || stableSuffix(it.url || caption)}`,
        star: 'IVE',
        title: caption.replace(/\s+/g, ' ').trim().slice(0, 80) || 'IVE Instagram 帖子',
        date,
        sourceUrl: it.url || `https://www.instagram.com/${IG_USERNAME}/`,
        venueHint: matchKnownVenue(text),
        sourceLabel: 'Instagram @' + IG_USERNAME + '（Apify）',
        rawText: text,
      }));
    }
    state.igLastCheck = new Date().toISOString();
    state[consumedPage] = true; // Apify completed. Preserve its existing rate limit.
    log(`IG：读到 ${Array.isArray(items) ? items.length : 0} 条帖子，新增 ${out.length} 条候选。`);
  } catch (e) {
    warn('IG 抓取失败，跳过：', e.message);
  }
  return out;
}

// ================= 来源 6：Berriz 公告（免费，无需登录） =================
// Berriz 是官方粉丝社区（IVE/i-dle/KiiiKiii/IU 四席，见 BERRIZ_GROUPS）。公告接口无需登录（IVE 例）：
//   GET https://svc-api.berriz.in/service/v1/community/7/notices
//   → { code:"0000", data:{ hasNext, cursor:{next}, contents:[{communityNoticeId, title, reservedAt}] } }
//   GET https://svc-api.berriz.in/service/v1/community/7/notices/{id}
//   → { data:{ communityNotice:{ communityNoticeId, title, body(HTML), eventId, reservedAt } } }
// 关键：reservedAt 是公告发布时间，不是行程日期——绝不能拿它当 event.date，
// 只用标题/正文里明确写出的日期（extractDate 支持韩文 2026년 12월 13일 / 11월 29일、
// 中文 1月29日、2026.12.13、英文 January 29, 2027 等）。没有明确日期的公告直接跳过。
// 流程：先按标题筛行程关键词（省详情请求）→ 45 天内的才看 → 取详情正文找日期/平台/场地
// → 用 makeAutoEvent 生成候选（签售会自动打「签售会」标签并认平台，全部标「待核实」）。
// 不用 Secrets。失败只记日志跳过，不影响其他来源。
export async function fetchBerrizNotices() {
  const out = [];
  const headers = {
    Accept: 'application/json',
    Origin: 'https://berriz.in',
    Referer: 'https://berriz.in/',
    'User-Agent': 'CHASING-events-bot/1.0 (+https://laicheukwan.github.io/chasing-app/)',
  };
  // 按团隔离：单团失败只记该团、不拖垮其他团；四团全失败才 warn 让整批作废告警。
  const failures = [];
  for (const g of BERRIZ_GROUPS) {
    try {
      const list = await fetchJson(`${BERRIZ_API}/community/${g.id}/notices`, { headers });
      const contents = rows(list.data?.contents);
      const now = new Date();
      let added = 0;
      for (const n of contents) {
        const title = (n?.title || '').trim();
        if (!title || !nativeId(n.communityNoticeId)) {
          partialWarn(g.star, '公告', 'INVALID_NOTICE');
          continue;
        }
        if (!hasScheduleKeyword(title)) continue; // 标题没有行程关键词就不取详情，省请求。
        const pub = n.reservedAt ? new Date(n.reservedAt) : now;
        if (!Number.isNaN(pub.getTime()) && now - pub > 45 * 24 * 3600 * 1000) continue; // 45 天前的旧公告不看。
        // 取详情正文：平台、场地、日期多半写在正文里。
        let bodyText = '', bodyHtml = '';
        try {
          const d = await fetchJson(`${BERRIZ_API}/community/${g.id}/notices/${n.communityNoticeId}`, { headers });
          const cn = d.data && d.data.communityNotice;
          if (cn && cn.body) { bodyHtml = cn.body; bodyText = stripTags(cn.body); }
        } catch (e) {
          partialWarn(g.star, '公告', `公告 ${n.communityNoticeId} 详情读取失败，只用标题解析：${e.message}`);
        }
        const text = `${title}\n${bodyText}`;
        const ref = !Number.isNaN(pub.getTime()) ? pub : now;
        const date = extractDate(text, ref);
        if (!date) {
          // 海报图公告（2026-12-25 北京签售漏报教训）：标题是行程、正文只有图、
          // 日期全在海报里。以前静默跳过，现在生成待核候选进 pendingReview，
          // date 暂用公告发布日（KST）占位并打「海报待读」标签，人工读图核实后
          // 写 curated；可能与 Berriz 日历同场条目重复，人工去重。无图无日期仍跳过。
          if (!/<img[\s>]/i.test(bodyHtml)) continue;
          const ev = makeAutoEvent({
            id: `auto-berriz-${n.communityNoticeId}`,
            star: g.star,
            title,
            date: kstDate(ref.toISOString()),
            sourceUrl: berrizNoticeUrl(g),
            venueHint: matchKnownVenue(text),
            sourceLabel: g.star === 'IVE' ? 'Berriz 公告（海报图）' : `Berriz 公告（${g.star}，海报图）`,
            rawText: text,
            extraTags: ['海报待读'],
          });
          ev.desc = '自动抓取（Berriz 公告海报图），正文无文字日期，date 为公告发布日占位、非活动日期；须人工读海报核实后写 curated，可能与日历同场条目重复。';
          out.push(ev); added++;
          continue;
        }
        out.push(makeAutoEvent({
          id: `auto-berriz-${n.communityNoticeId}`,
          star: g.star,
          title,
          date,
          sourceUrl: berrizNoticeUrl(g),
          venueHint: matchKnownVenue(text),
          sourceLabel: g.star === 'IVE' ? 'Berriz 公告' : `Berriz 公告（${g.star}）`,
          rawText: text,
        }));
        added++;
      }
      log(`Berriz 公告 ${g.star}：最新 ${contents.length} 条公告中新增 ${added} 条候选。`);
    } catch (e) {
      failures.push(g.star);
      partialWarn(g.star, '公告', `抓取失败，跳过该团：${e.message}`);
    }
  }
  if (failures.length === BERRIZ_GROUPS.length) warn('Berriz 公告四团全部抓取失败：', failures.join('/'));
  else if (failures.length) log(`Berriz 公告部分失败（${failures.join('/')}），其余团候选照常。`);
  return out;
}

// ================= 来源 7：Berriz 日历（免费，无需登录） =================
// 2026-12-01 由用户在自己电脑的 Chrome 开发者工具 Network 里抓到（云端浏览器打不开 DevTools）：
//   GET https://svc-api.berriz.in/service/v1/calendar/schedule?communityId=7&year=2026&month=12&timeZone=Asia%2FShanghai&languageCode=en
//   → { code:"0000", data:[{ id, title, type, startDate, endDate, isAllDay,
//       visibility:{status, publishAt}, members:[{id, name}], boardId }] }
// 不用登录、无 Authorization、无 cookie（无 cookie 的 curl 直接返回 200 与完整数据，
// 2026-12-01 实测）。一次调用返回请求月份前后约一个月；每月取当月 + 下月，覆盖未来约两个月。
// 日期一律取 KST 日期（见 kstDate 注释）；带时间的条目时间也取 KST（"15:10 KST"）。
// 类型：BROADCAST / FANSIGN / EVENT / CONCERT / RELEASE 等；生日（BIRTHDAY）与
// 纪念日（DEBUT / CELEBRATION）不收（人工文件此前也排除了生日与纪念日）。
// 旧条目防护：45 天前的行程不收；已过去一周以上的行程若发布时间也超过 45 天
// （即日历里的旧条目，人工文件里基本都有）不收，避免把已补录的旧行程重复加进来。
const BERRIZ_CALENDAR_SKIP_TYPES = new Set(['BIRTHDAY', 'DEBUT', 'CELEBRATION']);

function calendarTypeTags(type, title) {
  const lower = (title || '').toLowerCase();
  if (type === 'CONCERT') return ['演唱会'];
  if (type === 'BROADCAST') {
    if (['인기가요', '음악중심', '뮤직뱅크', '엠카운트다운', 'countdown', 'music bank', 'music core', 'inkigayo'].some((k) => lower.includes(k))) return ['打歌舞台'];
    if (['awards', '어워즈', '가요대전', 'mama', 'mma', 'aaa', 'gda', 'kgma', 'grand music'].some((k) => lower.includes(k))) return ['颁奖礼'];
  }
  return [];
}

export async function fetchBerrizCalendar() {
  const out = [];
  const headers = {
    Accept: 'application/json',
    Origin: 'https://berriz.in',
    Referer: 'https://berriz.in/',
    'User-Agent': 'CHASING-events-bot/1.0 (+https://laicheukwan.github.io/chasing-app/)',
  };
  const now = new Date();
  const [y, m] = kstDate(now).split('-').map(Number);
  const months = [[y, m], m === 12 ? [y + 1, 1] : [y, m + 1]];
  // 按团隔离：单团两月全失败只记该团；全部团失败才 warn 让整批作废告警。
  const groups = BERRIZ_GROUPS.filter((g) => g.calendar !== false);
  const failures = [];
  for (const g of groups) {
    const seen = new Map();
    let added = 0, monthOk = 0;
    for (const [yy, mm] of months) {
      let data;
      try {
        const j = await fetchJson(`${BERRIZ_API}/calendar/schedule?communityId=${g.id}&year=${yy}&month=${mm}&timeZone=Asia%2FSeoul&languageCode=en`, { headers });
        data = rows(j.data);
        monthOk++;
      } catch (e) { partialWarn(g.star, '日历', `${yy}-${mm} 读取失败，跳过该月：${e.message}`); continue; }
      for (const e of data) {
        if (!nativeId(e?.id) || typeof e.title !== 'string' || !e.title.trim() ||
            typeof e.isAllDay !== 'boolean' || !realDate(e.startDate?.slice?.(0,10)) ||
            !/(?:Z|[+-]\d\d:\d\d)$/.test(e.startDate) || !Number.isFinite(Date.parse(e.startDate))) {
          partialWarn(g.star, '日历', 'INVALID_SCHEDULE');
          continue;
        }
        const facts = [e.title, e.type, e.startDate, e.isAllDay];
        if (seen.has(e.id)) {
          if (!isDeepStrictEqual(seen.get(e.id), facts)) throw Error('REVIEW_CONFLICTING_NATIVE_ID');
          continue;
        }
        seen.set(e.id, facts);
        // IU 白名单（ETC 噪音）；其余团沿用原 skip 名单。
        if (g.calendarTypes ? !g.calendarTypes.includes(e.type) : BERRIZ_CALENDAR_SKIP_TYPES.has(e.type)) continue;
        const date = kstDate(e.startDate);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const ageDays = (now - new Date(date + 'T00:00:00Z')) / 86400000;
        if (ageDays > 45) continue; // 45 天前的旧行程不收。
        const pub = e.visibility && e.visibility.publishAt ? new Date(e.visibility.publishAt) : null;
        if (ageDays > 7 && pub && !Number.isNaN(pub.getTime()) && (now - pub) / 86400000 > 45) continue; // 已过去一周以上且发布超过 45 天的旧条目不收。
        const title = (e.title || '').trim();
        if (!title) continue;
        out.push(makeAutoEvent({
          id: `auto-berriz-cal-${e.id}`,
          star: g.star,
          title,
          date,
          time: e.isAllDay ? undefined : kstTime(e.startDate) + ' KST',
          sourceUrl: berrizCalendarUrl(g),
          venueHint: matchKnownVenue(title),
          sourceLabel: g.star === 'IVE' ? 'Berriz 日历' : `Berriz 日历（${g.star}）`,
          rawText: title,
          extraTags: calendarTypeTags(e.type, title),
        }));
        added++;
      }
    }
    log(`Berriz 日历 ${g.star}：新增 ${added} 条候选。`);
    if (!monthOk) failures.push(g.star);
  }
  if (failures.length === groups.length) warn('Berriz 日历全部团抓取失败：', failures.join('/'));
  else if (failures.length) log(`Berriz 日历部分失败（${failures.join('/')}），其余团候选照常。`);
  return out;
}

// ================= 合并与输出 =================
// 跨语言标题去重：同一行程在人工文件里是中文标题（如“Mnet《M Countdown》打歌舞台”），
// ================= 来源 8：IVE 日本官方网站（免费，无需登录） =================
// IVE JAPAN OFFICIAL SITE（Amuse）NEWS 公开列表：
//   https://ive-official.jp/mob/news/newsLis.php?site=DIVE
// SCHEDULE 页更新滞后（2026-12-18 实测最新停在数月前），故以 NEWS 为准。
// 只看 INFO（跳过 FANCLUB 会员内容）、标题含行程词、90 天内的公告详情。
// 保守解析：只收「●YYYY年M月D日」这类明确实施日期行，并配对紧随其后的
// 「会場：【城市】场馆」行；应募截止、注意事项里的日期一律不收，绝不猜。
// 一条公告多个日期 = 多个条目。失败只记日志跳过，不影响其他来源。
const IVEJP_NEWS_URL = 'https://ive-official.jp/mob/news/newsLis.php?site=DIVE';
const IVEJP_KEYWORDS = ['イベント', '公演', 'ライブ', '出演', '開催', 'サイン', 'ファンミーティング', '発売記念', 'コンサート', '特典会', '握手', '撮影会'];

function htmlLines(html) {
  const t = (html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|td|tr)>/gi, '\n');
  return stripTags(t.replace(/\n/g, '\u0001')).split('\u0001').map((l) => l.trim()).filter(Boolean);
}

export async function fetchIveJapan() {
  const out = [];
  const headers = { 'User-Agent': 'CHASING-events-bot/1.0 (+https://laicheukwan.github.io/chasing-app/)' };
  try {
    const res = await fetch(IVEJP_NEWS_URL, { headers, signal: AbortSignal.timeout(20000) });
    if (!res.ok) { warn(`IVE 日本官网 NEWS 返回 HTTP ${res.status}，跳过。`); return []; }
    const listHtml = await res.text();
    // 空殼或非官網回應不能當作成功的空清單。
    if (!listHtml.includes('IVE JAPAN OFFICIAL SITE') || !listHtml.includes('entry_list')) throw Error('BAD_JP_LIST');
    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(now);
    const items = [];
    const seenCd = new Set();
    for (const m of listHtml.matchAll(/href="([^"]*newsShw\.php[^"]*cd=(OF\d+)[^"]*)"[^>]*>([\s\S]{0,400}?)<\/a>/g)) {
      const cd = m[2];
      if (seenCd.has(cd)) continue;
      seenCd.add(cd);
      const text = stripTags(m[3]);
      if (!/\bINFO\b/.test(text)) continue; // FANCLUB 会员内容不碰
      const dm = text.match(/(\d{4})\.(\d{2})\.(\d{2})/);
      const pub = dm ? new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3])) : now;
      if (now - pub > 90 * 24 * 3600 * 1000) continue;
      const title = text.replace(/^(NEW\s+)?INFO\s+\d{4}\.\d{2}\.\d{2}\s*/, '').trim();
      if (!IVEJP_KEYWORDS.some((k) => title.includes(k))) continue;
      items.push({ cd, title });
    }
    for (const it of items.slice(0, 8)) { // 礼貌上限：每次最多 8 个详情页
      let lines;
      try {
        const r = await fetch(`https://ive-official.jp/mob/news/newsShw.php?site=DIVE&cd=${it.cd}`,
          { headers, signal: AbortSignal.timeout(20000) });
        if (!r.ok) { partialWarn('IVE', '公告', it.cd + ' HTTP ' + r.status); continue; }
        lines = htmlLines(await r.text());
      } catch (e) { partialWarn('IVE', '公告', it.cd + ' ' + e.message); continue; }
      const sessions = new Map();
      for (let i = 0; i < lines.length; i++) {
        // 形态 A：「●YYYY年M月D日」实施日期行；形态 B：行首「YYYY年M月D日(曜)【城市】场馆」
        // （応募期間/抽選結果発表 等带前缀的行两种形态都匹配不上）
        const m = lines[i].match(/^[●■◆・]?\s*(\d{4})年(\d{1,2})月(\d{1,2})日/);
        const inline = lines[i].match(/^[●■◆・]?\s*\d{4}年\d{1,2}月\d{1,2}日\s*\([^)]\)\s*【([^】]+)】\s*(.+)/);
        if (!m || (!/^[●■◆]/.test(lines[i]) && !inline)) continue;
        const date = toISO(+m[1], +m[2], +m[3]);
        if (!date || date < today) continue; // 只收今天起的
        // 紧随其后 3 行内找会場
        let venueHint = inline ? [inline[1], inline[2].trim().slice(0, 60), '亚洲'] : null;
        for (let j = i + 1; !venueHint && j < Math.min(i + 4, lines.length); j++) {
          const v = lines[j].match(/会場[：:]\s*(?:【([^】]+)】)?\s*(.+)/);
          if (v) { venueHint = [v[1] || '日本', v[2].trim().slice(0, 60), '亚洲']; break; }
          if (/^[●■◆]/.test(lines[j])) break;
        }
        const start = lines[i].normalize('NFKC').match(/開演\s*[:：]?\s*((?:[01]?\d|2[0-3]):[0-5]\d)(?:\s*(JST))?/);
        const time = start ? start[1] + (start[2] ? ' JST' : '') : undefined;
        const session = stableSuffix(JSON.stringify([lines[i], venueHint]));
        if (!sessions.has(date)) sessions.set(date, new Map());
        sessions.get(date).set(session, makeAutoEvent({
          id: `auto-ivejp-${it.cd}-${date}`,
          time,
          star: 'IVE',
          title: it.title,
          date,
          sourceUrl: `https://ive-official.jp/mob/news/newsShw.php?site=DIVE&cd=${it.cd}`,
          venueHint,
          sourceLabel: 'IVE 日本官方网站',
          rawText: `${it.title} ${lines[i]}`,
        }));
      }
      // Preserve the legacy single-row key. Distinct lines on the same date
      // carry stable review-only suffixes, independent of HTML order.
      for (const group of sessions.values()) {
        for (const [session, ev] of group) {
          if (group.size > 1) ev.id += '-slot-' + session;
          out.push(ev);
        }
      }
    }
    log(`IVE 日本官网：${items.length} 条相关公告中新增 ${out.length} 条候选。`);
  } catch (e) {
    warn('IVE 日本官网抓取失败，跳过：', e.message);
  }
  return out;
}

// ================= 来源 10/11：aespa 日本官网 NEWS + TWICE 官网 Notice（候选发现） =================
// 2026-12-27 创始人拍板：第一批 6 团中 aespa/NAYEON 人工源接入自动化。
// 主源不用粉丝平台本身（调研结论）：aespa 用日本官网 NEWS（站上四场巨蛋的
// 先行受付/当落/入金公告都在这发），NAYEON 用 JYP 官网 TWICE Notice（编号递增）。
// 备源本轮不接，覆盖缺口明说：
//   - aespa 韩国/欧美场次公告只在 Weverse（列表页 JS 渲染、无公开 API，
//     施工前须 spike 无登录可读性），日本官网不发 → 不会自动进待核，靠人工/报料。
//   - NAYEON 日本见面会细节在 twicejapan.com 发得更细，本轮未接；
//     JYP FANS 是 app 内平台、无网页公告，逆向要账号，明确不接，
//     FANS 独占活动靠报料/人工补。
// 只做公告发现：列表级只存标题/发布日期/单条链接，不抓正文图片。
// 标题里通常没有活动日期（先行受付类公告），date 用公告发布日占位并打
// 「公告待核」标签、desc 明说非活动日期（照 Berriz 海报待读先例），
// 人工回官方原文逐场核日期/场馆/节点写 curated 才上站，绝不自动发布。
// 只看 45 天内公告（照 Berriz 公告口径；占位日期无未来过滤，窗口放宽会
// 把已人工核过的旧节点公告整批回流待核），旧公告不回流。
// 关键词不收单独「ライブ」：会误抓ライブストリーミング（直播非线下）。
const AESPAJP_NEWS_URL = 'https://aespa-official.jp/news/';
const AESPAJP_KEYWORDS = ['LIVE TOUR', '先行', '受付', 'ファンミーティング',
  'コンサート', '公演', 'サイン会', '握手会', '特典会', 'イベント'];
const TWICE_NOTICE_URL = 'https://twice.jype.com/notice';
// 只收 NAYEON 本人活动公告（2026-12-27 创始人定：TWICE 团体不用管，只管
// NAYEON）：标题须同时含 NAYEON/나연/ナヨン 与活动词才进待核；
// TWICE 团体活动公告、NAYEON solo 宣传（MV/预告/生日）都不进。
const NAYEON_NAME_KEYWORDS = ['NAYEON', '나연', 'ナヨン'];
const TWICE_ACTIVITY_KEYWORDS = ['CONCERT', 'FAN MEETING', 'FANMEETING', 'MEET & GREET',
  'MEET&GREET', 'SHOWCASE', 'TOUR', 'ミート＆グリート', 'ファンミーティング',
  'コンサート', 'サイン会', '握手会', '特典会', '팬미팅', '콘서트', '쇼케이스', '팬사인'];
const NOTICE_WINDOW_MS = 45 * 24 * 3600 * 1000;
const NOTICE_HEADERS = { 'User-Agent': 'CHASING-events-bot/1.0 (+https://oceanbravo.github.io/chasing-app/)' };

function decodeNumericEntities(s) {
  return (s || '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
}

// aespa NEWS 列表项：<span class="postdate wf">2026.12.25</span><a href=".../news/{slug}/">标题</a>
export function parseAespaNewsList(html) {
  const items = [];
  const seen = new Set();
  for (const m of (html || '').matchAll(/postdate[^>]*>(\d{4})\.(\d{2})\.(\d{2})<\/span>\s*<a href="https:\/\/aespa-official\.jp\/news\/([a-z0-9-]+)\/"[^>]*>([\s\S]*?)<\/a>/g)) {
    const slug = m[4];
    if (seen.has(slug)) continue;
    seen.add(slug);
    const title = decodeNumericEntities(stripTags(m[5]));
    const pubDate = toISO(+m[1], +m[2], +m[3]);
    if (title && pubDate) items.push({ slug, title, pubDate, url: `https://aespa-official.jp/news/${slug}/` });
  }
  return items;
}

export function aespaNewsToEvents(items, now = new Date()) {
  const out = [];
  for (const it of items || []) {
    if (now - new Date(it.pubDate + 'T00:00:00Z') > NOTICE_WINDOW_MS) continue;
    if (!AESPAJP_KEYWORDS.some((k) => it.title.toUpperCase().includes(k.toUpperCase()))) continue;
    const ev = makeAutoEvent({
      id: `auto-aespa-jp-${it.slug}`,
      star: 'aespa',
      title: it.title,
      date: it.pubDate,
      sourceUrl: it.url,
      venueHint: matchKnownVenue(it.title),
      sourceLabel: 'aespa 日本官方网站 NEWS',
      rawText: it.title,
      extraTags: ['公告待核'],
    });
    ev.desc = '自动抓取（aespa 日本官网 NEWS 公告发现），date 为公告发布日占位、非活动日期；须人工回官方原文逐场核日期/场馆/节点后写 curated。';
    out.push(ev);
  }
  return out;
}

export async function fetchAespaJapan() {
  const items = [];
  const seen = new Set();
  // 最多翻 2 页；本页最旧一条已超出 45 天窗口就不再翻（礼貌上限）。
  for (let page = 1; page <= 2; page++) {
    const url = page === 1 ? AESPAJP_NEWS_URL : `${AESPAJP_NEWS_URL}page/${page}/`;
    let html;
    try {
      const res = await fetch(url, { headers: NOTICE_HEADERS, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      html = await res.text();
    } catch (e) {
      if (page === 1) { warn('aespa 日本官网 NEWS 抓取失败，跳过：', e.message); return []; }
      partialWarn('aespa', '公告', `NEWS 第 ${page} 页读取失败，只用第 1 页：${e.message}`);
      break;
    }
    if (!html.includes('newslist')) { warn('aespa 日本官网 NEWS 列表结构异常（无 newslist），按失败告警，不记为无更新。'); return []; }
    const pageItems = parseAespaNewsList(html).filter((it) => !seen.has(it.slug));
    pageItems.forEach((it) => seen.add(it.slug));
    items.push(...pageItems);
    const oldest = pageItems[pageItems.length - 1];
    if (!oldest || Date.now() - new Date(oldest.pubDate + 'T00:00:00Z') > NOTICE_WINDOW_MS) break;
  }
  const out = aespaNewsToEvents(items);
  log(`aespa 日本官网：${items.length} 条公告中新增 ${out.length} 条候选。`);
  return out;
}

// TWICE Notice 列表项（Next.js SSR）：<a href="/notice/{hash}?NoticeNumber=1453">
// 内含编号、标题、日期。编号全站递增，id 带编号天然去重（同 Berriz 口径，
// 不另存游标：pending 合并按 id 去重，重复轮次不会重复进待核）。
export function parseTwiceNoticeList(html) {
  const items = [];
  const seen = new Set();
  const body = (html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ');
  for (const m of body.matchAll(/href="(\/notice\/[a-z0-9]+\?NoticeNumber=(\d+))"[^>]*>([\s\S]*?)<\/a>/g)) {
    const num = +m[2];
    if (seen.has(num)) continue;
    seen.add(num);
    const text = decodeNumericEntities(stripTags(m[3]));
    const dm = text.match(/(\d{4})-(\d{2})-(\d{2})\s*$/);
    const pubDate = dm ? toISO(+dm[1], +dm[2], +dm[3]) : null;
    const title = text.replace(/^\d+\s+/, '').replace(/\s*\d{4}-\d{2}-\d{2}\s*$/, '').trim();
    if (title && pubDate) items.push({ num, title, pubDate, url: `https://twice.jype.com${m[1]}` });
  }
  return items;
}

export function twiceNoticeToEvents(items, now = new Date()) {
  const out = [];
  for (const it of items || []) {
    if (now - new Date(it.pubDate + 'T00:00:00Z') > NOTICE_WINDOW_MS) continue;
    if (!NAYEON_NAME_KEYWORDS.some(k => k === 'NAYEON'
      ? /(?:^|[^A-Z0-9])NAYEON(?![A-Z0-9])/i.test(it.title.normalize('NFKC')) : it.title.includes(k))) continue;
    if (!TWICE_ACTIVITY_KEYWORDS.some((k) => it.title.toUpperCase().includes(k.toUpperCase()))) continue;
    const ev = makeAutoEvent({
      id: `auto-twice-notice-${it.num}`,
      star: 'NAYEON',
      title: it.title,
      date: it.pubDate,
      sourceUrl: it.url,
      venueHint: matchKnownVenue(it.title),
      sourceLabel: 'TWICE 官方网站 Notice（JYP）',
      rawText: it.title,
      extraTags: ['公告待核'],
    });
    ev.desc = '自动抓取（TWICE 官网 Notice 公告发现，只收标题含 NAYEON 的活动公告），date 为公告发布日占位、非活动日期；逐场核实后写 curated。';
    out.push(ev);
  }
  return out;
}

export async function fetchTwiceNotice() {
  let html;
  try {
    const res = await fetch(TWICE_NOTICE_URL, { headers: NOTICE_HEADERS, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = await res.text();
  } catch (e) {
    warn('TWICE 官网 Notice 抓取失败，跳过：', e.message);
    return [];
  }
  const items = parseTwiceNoticeList(html);
  if (!items.length) { warn('TWICE 官网 Notice 列表解析为空（结构可能已变），按失败告警，不记为无更新。'); return []; }
  const out = twiceNoticeToEvents(items);
  log(`TWICE 官网 Notice：最新编号 ${Math.max(...items.map((i) => i.num))}，${items.length} 条公告中新增 ${out.length} 条候选。`);
  return out;
}

// ================= 来源 9：KOPIS（韩国官方演出库，候选发现） =================
// 2026-12-26 创始人决定接入。scripts/kopis.py 做只读查询（艺人白名单/防误报），
// 本函数只映射 IVE 记录为 auto 候选：新 id 进待核队列+Slack 通知，绝不自动上站；
// 人工回官方源核实写进 curated 才发布。无 KOPIS_API_KEY 跳过（skipped，非 failed）。
export function kopisToEvents(records) {
  const out = [];
  for (const k of records || []) {
    if (!k || !Array.isArray(k.artists) || !k.artists.includes('IVE')) continue;
    if (!/^[A-Za-z0-9_-]{1,50}$/.test(k.mt20id || '')) continue;
    const date = String(k.prfpdfrom || '').replaceAll('.', '-');
    const end = String(k.prfpdto || '').replaceAll('.', '-');
    if (!realDate(date) || (end && (!realDate(end) || end < date)) || !k.prfnm?.trim()) continue;
    const ev = makeAutoEvent({
      id: 'auto-kopis-' + k.mt20id, star: 'IVE', title: k.prfnm, date,
      sourceUrl: 'https://www.kopis.or.kr/', venueHint: ['待确认', k.fcltynm || '待确认', '亚洲'],
      sourceLabel: 'KOPIS 韩国官方演出库', rawText: k.prfnm, time: k.dtguidance || '未公布',
      extraTags: ['KOPIS'],
    });
    if (end) ev.endDate = end;
    ev.desc = '自动抓取（KOPIS 候选发现），未经人工核实，绝不自动上站。KOPIS ID ' + k.mt20id
      + '；期间 ' + k.prfpdfrom + ' — ' + k.prfpdto + '（期间不展开为每日场次，逐场日期待人工核）'
      + '；场馆 ' + (k.fcltynm || '待确认') + '；票价 ' + (k.pcseguidance || '待官方确认')
      + '；状态 ' + (k.prfstate || '待确认') + '。出处: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)';
    out.push(ev);
  }
  return out;
}
async function fetchKopis() {
  if (!process.env.KOPIS_API_KEY) { log('KOPIS：无 KOPIS_API_KEY，跳过。'); return null; }
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('python3', [path.join(ROOT, 'scripts', 'kopis.py')], {
      env: { PATH: process.env.PATH, KOPIS_API_KEY: process.env.KOPIS_API_KEY }, timeout: 600000,
    });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; if (out.length > 8000000) child.kill(); });
    child.stderr.on('data', d => { err += d; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(out) : reject(Error('KOPIS_' + (err.trim().slice(0, 60) || code))));
  });
  const data = JSON.parse(stdout);
  for (const id of data.review ?? []) log('REVIEW', 'KOPIS_IDENTITY', stableSuffix(String(id)));
  return kopisToEvents(rows(data.records));
}

export function dedupe(curated, auto) {
  const seen = new Set();
  const result = [];
  for (const ev of curated) {
    // This helper is also used outside the collector by isolated previews.
    if (isQuarantined(ev)) continue;
    if (!validEvent(ev)) throw Error('INVALID_CURATED');
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    result.push(ev);
  }
  for (const ev of auto) {
    if (isQuarantined(ev)) continue;
    if (!validEvent(ev)) continue;
    if (seen.has(ev.id)) continue; // 人工优先：同 id 的自动条目丢弃。
    // 跨來源、不同日期或同日不同場次不可按標題吞掉。比對提示僅供待核使用。
    seen.add(ev.id);
    result.push(ev);
  }
  result.sort((a, b) => a.date.localeCompare(b.date));
  return result;
}

// Only curated rows can supersede a published record. Absence, a title match,
// or an automatic observation of a familiar ID is not a removal or approval.
export function trustedRows(previous, curated) {
  validateSnapshot(previous, 'INVALID_PREVIOUS');
  const eligible = curatedProjection(curated);
  validateSnapshot(eligible, 'INVALID_CURATED');
  if (eligible.some(isQuarantined)) throw Error('INVALID_CURATED_REVIEW_EXCLUDED');
  const merged = dedupe(eligible, previous);
  validateSnapshot(merged, 'INVALID_OUTPUT');
  checkContinuity(previous, merged, isQuarantined);
  return merged;
}

const providers = { fetchX, fetchIveSite, fetchStarship, fetchYouTube,
  fetchInstagram, fetchBerrizNotices, fetchBerrizCalendar, fetchIveJapan, fetchKopis,
  fetchAespaJapan, fetchTwiceNotice };

async function readCurated() {
  try { return JSON.parse(await readFile(CURATED_PATH, 'utf8')); }
  catch (error) { throw Error(error.code === 'ENOENT' ? 'MISSING_CURATED' : 'UNREADABLE_CURATED'); }
}

async function runProvider(name, fn, state) {
  const draft = structuredClone(state);
  const { entry, items } = await collectSource(() => fn(draft));
  let accepted = [];
  if (items === null && !entry.errors.length) entry.status = 'skipped';
  else {
    try {
      if (entry.errors.length) throw Error('SOURCE_ERROR');
      accepted = uniqueBatch(items);
      entry.status = entry.partialErrors.length ? 'partial' : (accepted.length ? 'ok' : 'empty');
      entry.count = accepted.length;
    } catch (e) {
      if (!entry.errors.length) entry.errors.push(e.message);
      entry.status = 'failed';
      entry.partialErrors.push({star:name,kind:'source-failed',error:entry.errors.join('; ').slice(0,240)});
    }
  }
  return { name, entry, items: accepted, draft };
}

export async function build(previous, state, options = {}) {
  for (const key of ['xUserId', 'xSinceId', 'igLastCheck']) {
    if (state[key] != null && typeof state[key] !== 'string') throw Error('INVALID_CURSOR');
  }
  validateQueue(state.pendingReview === undefined ? [] : state.pendingReview);
  const curatedDoc = options.curatedDoc ?? await readCurated();
  const curated = curatedDoc?.events;
  const merged = trustedRows(previous.events, curated);
  log('curated', curated.length);
  const review = options.onReview ?? ((reason, item) => log('REVIEW', reason, stableSuffix(item.id)));
  const byId = new Map(merged.map(e => [e.id,e]));
  const knownIds = new Set([...previous.events, ...curated].map(e => e.id));
  const foldedIds = new Set([...knownIds].map(id => id.toLowerCase()));
  const manualIds = new Set(curated.map(e => e.id));
  for (const old of previous.events)
    if (byId.has(old.id) && !manualIds.has(old.id)) review('MISSING_FROM_CURATED', old);

  // Promise.all preserves declaration order even across out-of-order completions.
  const results = await Promise.all(Object.entries(options.providers ?? providers)
    .map(([name, fn]) => runProvider(name, fn, state)));
  const report = Object.fromEntries(results.map(r => [r.name, r.entry]));
  log('sources', JSON.stringify(report));
  const usable = results.filter(r => r.items.length);
  if (!usable.length) throw Error(results.some(r => r.entry.count === 0) ? 'ALL_EMPTY_OR_FAILED' : 'ALL_FAILED');
  const observations = uniqueBatch(usable.flatMap(r => r.items).filter(e => !isQuarantined(e)));
  if (!observations.length) throw Error('ALL_EXCLUDED');
  const { publish: known, pending } = partitionAuto(observations, knownIds);
  if (pending.some(e => foldedIds.has(e.id.toLowerCase()))) throw Error('REVIEW_ID_CASE_CONFLICT');
  for (const item of known) {
    const trusted = byId.get(item.id);
    const reason = trusted && reviewReason(trusted, item);
    if (reason) review(reason, item);
  }
  const queued = new Map((state.pendingReview || []).map(e => [e.id, e]));
  const revised = new Set();
  for (const item of pending) {
    const prior = queued.get(item.id);
    if (prior && prior.star !== item.star) throw Error('REVIEW_PENDING_IDENTITY_CONFLICT');
    if (prior && isDeepStrictEqual(prior, item)) continue;
    if (prior) { revised.add(item.id); review('PENDING_REVISION', item); }
    for (const other of [...merged, ...queued.values()]) {
      if (other.id === item.id) continue;
      const reason = reviewReason(other, item);
      if (reason) { review(reason, item); break; }
    }
    queued.set(item.id, item);
  }
  const next = { ...state, sources: report,
    pendingReview: mergePendingReview(state.pendingReview, pending, knownIds) };
  validateQueue(next.pendingReview);
  if (Array.isArray(state.notifiedPendingIds)) {
    const live = new Set(next.pendingReview.map(e => e.id));
    next.notifiedPendingIds = state.notifiedPendingIds.filter(id => live.has(id) && !revised.has(id));
  }
  for (const { name, entry, draft } of results) {
    if (entry.status !== 'ok' && !(entry.status === 'empty' && draft[consumedPage])) continue;
    if (name === 'fetchX') {
      next.xUserId = draft.xUserId ?? null;
      next.xSinceId = draft.xSinceId ?? null;
    }
    if (name === 'fetchInstagram') next.igLastCheck = draft.igLastCheck ?? null;
  }
  const manualVerifiedAt = typeof curatedDoc.updatedAt === 'string' ? curatedDoc.updatedAt.slice(0, 10) : null;
  if (manualVerifiedAt != null && !realDate(manualVerifiedAt)) throw Error('INVALID_MANUAL_DATE');
  // A deliberate wait after an IG checkpoint is not a fresh observation.
  // Log the skip, but do not publish a second commit just to record the wait.
  const comparable = structuredClone(next);
  if (state.sources?.fetchInstagram && results.some(r => r.name === 'fetchInstagram' && r.draft[rateLimited]))
    comparable.sources.fetchInstagram = state.sources.fetchInstagram;
  if (isDeepStrictEqual(comparable, state) && isDeepStrictEqual(previous.events, merged) &&
      previous.manualVerifiedAt === manualVerifiedAt) return previous;
  Object.assign(state, next);
  const nowIso = (options.now ?? new Date()).toISOString();
  return {
    ...previous,
    updatedAt: nowIso,
    autoFetchedAt: nowIso,
    manualVerifiedAt,
    source: (() => {
      const labels = { fetchX: 'X @IVEstarship', fetchIveSite: 'IVE 官網', fetchStarship: 'Starship 官網公告',
        fetchYouTube: 'YouTube @IVEstarship', fetchInstagram: 'Instagram @ivestarship',
        fetchBerrizNotices: 'Berriz 公告（IVE/i-dle/KiiiKiii/IU）', fetchBerrizCalendar: 'Berriz 日曆（IVE/KiiiKiii/IU）', fetchIveJapan: 'IVE 日本官方網站', fetchKopis: 'KOPIS 韩国官方演出库',
        fetchAespaJapan: 'aespa 日本官方網站 NEWS', fetchTwiceNotice: 'TWICE 官方網站 Notice（JYP）' };
      const ran = Object.entries(report).filter(([, r]) => r.status === 'ok').map(([n]) => labels[n] || n);
      return 'CHASING 共享行程數據：人工核實文件（data/curated-events.json）為主'
        + (ran.length ? '，本輪自動抓取成功運行的來源：' + ran.join('／') : '，本輪無自動來源成功運行')
        + '；人工條目優先，新自動筆先進待核不直接發布。更新節奏不保證；自動抓取最後成功見 autoFetchedAt，人工核實日見 manualVerifiedAt。未成功運行的來源不列入；'
        + 'Weverse／Threads 不在來源內（IVE 沒有這兩個的官方帳號）。';
    })(),
    events: merged,
  };
}

// 匯入去重函式不啟動任何正式來源。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
publish(OUTPUT_PATH, STATE_PATH, build).then(changed => {
  log(changed ? 'PAIR_UPDATED' : 'NO_CHANGE');
}).catch(error => {
  console.error('[fetch-events][error]', error.code || (error instanceof SyntaxError ? 'INVALID_JSON' : error.message));
  process.exitCode = 1;
});
