// aespa/NAYEON 人工源自动化（2026-12-27）：日本官网 NEWS + TWICE Notice 公告发现。
// 离线 fixture 照 2026-12-27 真站列表结构；不真打外站做断言。
import { readFileSync } from 'node:fs';
import {
  collectSource, fetchAespaJapan, fetchTwiceNotice,
  parseAespaNewsList, parseTwiceNoticeList, aespaNewsToEvents, twiceNoticeToEvents,
} from '../scripts/fetch-events.mjs';
let n = 0, f = 0;
const t = (name, ok) => { n++; if (!ok) { f++; console.log('FAIL', name); } };
const src = readFileSync(new URL('../scripts/fetch-events.mjs', import.meta.url), 'utf8');
t('两源注册进 providers', src.includes('fetchAespaJapan, fetchTwiceNotice'));
t('覆盖缺口注释在册', src.includes('Weverse') && src.includes('FANS 独占活动靠报料'));
t('候选 id 格式', src.includes('auto-aespa-jp-${it.slug}') && src.includes('auto-twice-notice-${it.num}'));

// --- aespa 解析：真站结构 postdate + slug 链接，含实体与重复 slug ---
const aespaHtml = `<ul class="newslist">
<li><span class="postdate wf">2026.12.25</span>
<a href="https://aespa-official.jp/news/dometour2027-general2/">『2027 aespa LIVE TOUR &#8211; SYNK : COMPLaeXITY in JAPAN』一般2次先行受付(抽選)スタート！</a></li>
<li><span class="postdate wf">2026.12.25</span>
<a href="https://aespa-official.jp/news/dometour2027-general2/">重复条目应去重</a></li>
<li><span class="postdate wf">2026.11.27</span>
<a href="https://aespa-official.jp/news/kissntell-english/">aespa 「KISS N TELL (English Ver.)」本日リリース！</a></li>
<li><span class="postdate wf">2026.08.01</span>
<a href="https://aespa-official.jp/news/old-live/">旧コンサート公告（超45天）</a></li>
</ul>`;
const aItems = parseAespaNewsList(aespaHtml);
t('aespa 解析 3 条去重', aItems.length === 3);
t('aespa 实体解码', !aItems[0].title.includes('&#') && aItems[0].title.includes('SYNK : COMPLaeXITY'));
t('aespa slug/日期/链接', aItems[0].slug === 'dometour2027-general2'
  && aItems[0].pubDate === '2026-12-25'
  && aItems[0].url === 'https://aespa-official.jp/news/dometour2027-general2/');
const aEvents = aespaNewsToEvents(aItems, new Date('2026-12-27T00:00:00Z'));
t('aespa 关键词+窗口过滤剩 1 条', aEvents.length === 1);
t('aespa 候选 star/id/占位日期', aEvents[0].star === 'aespa'
  && aEvents[0].id === 'auto-aespa-jp-dometour2027-general2' && aEvents[0].date === '2026-12-25');
t('aespa 公告待核标签+desc 明说非活动日', aEvents[0].tags.includes('公告待核')
  && aEvents[0].tags.includes('待核实') && aEvents[0].desc.includes('非活动日期'));
t('aespa ticket_url 为单条链接', aEvents[0].ticket_url === 'https://aespa-official.jp/news/dometour2027-general2/');

// --- TWICE 解析：Next.js SSR 锚点，script 内副本不重复计数 ---
const twiceHtml = `<div class="noticeList"><ul>
<li><a href="/notice/aaaa1111?NoticeNumber=1460"><p class="cate">1460</p><p class="nc_in"><span class="tit">TWICE WORLD TOUR IN SEOUL CONCERT 안내</span><span class="date">2026-12-20</span></p></a></li>
<li><a href="/notice/dddd4444?NoticeNumber=1461"><p class="cate">1461</p><p class="nc_in"><span class="tit">NAYEON FAN MEETING IN TOKYO 안내</span><span class="date">2026-12-22</span></p></a></li>
<li><a href="/notice/bbbb2222?NoticeNumber=1459"><p class="cate">1459</p><p class="nc_in"><span class="tit">NAYEON “BABY ANGEL” M/V</span><span class="date">2026-11-20</span></p></a></li>
<li><a href="/notice/cccc3333?NoticeNumber=1458"><p class="cate">1458</p><p class="nc_in"><span class="tit">Happy Birthday MOMO</span><span class="date">2026-11-09</span></p></a></li>
</ul></div>
<script>self.__next_f.push([1,"href=\\"/notice/aaaa1111?NoticeNumber=1460\\""])</script>`;
const tItems = parseTwiceNoticeList(twiceHtml);
t('twice 解析 4 条 script 不重复', tItems.length === 4);
t('twice 编号/标题/日期', tItems[0].num === 1460
  && tItems[0].title === 'TWICE WORLD TOUR IN SEOUL CONCERT 안내' && tItems[0].pubDate === '2026-12-20');
const tEvents = twiceNoticeToEvents(tItems, new Date('2026-12-27T00:00:00Z'));
t('twice 只收 NAYEON 活动剩 1 条（MV/生日不进）', tEvents.length === 1);
t('twice 团体活动公告被过滤（只管 NAYEON）', !tEvents.some((e) => e.id === 'auto-twice-notice-1460'));
t('twice NAYEON 活动公告进候选', tEvents.some((e) => e.id === 'auto-twice-notice-1461'));
t('twice 候选 star/id/链接', tEvents[0].star === 'NAYEON'
  && tEvents[0].id === 'auto-twice-notice-1461'
  && tEvents[0].ticket_url === 'https://twice.jype.com/notice/dddd4444?NoticeNumber=1461');
t('twice desc 明说只收 NAYEON', tEvents[0].desc.includes('只收标题含 NAYEON') && tEvents[0].tags.includes('公告待核'));

// --- 故障注入：失败进 errors 不静默、结构异常按失败、翻页部分失败记 partialErrors ---
const realFetch = globalThis.fetch;
const htmlRes = (body, ok = true, status = 200) => ({ ok, status, text: async () => body });
try {
  globalThis.fetch = async () => htmlRes('', false, 500);
  const r1 = await collectSource(fetchAespaJapan);
  t('aespa 整源失败进 errors', r1.entry.errors.length > 0 && r1.items.length === 0);
  const r2 = await collectSource(fetchTwiceNotice);
  t('twice 整源失败进 errors', r2.entry.errors.length > 0 && r2.items.length === 0);

  globalThis.fetch = async () => htmlRes('<html>维护中</html>');
  const r3 = await collectSource(fetchAespaJapan);
  t('aespa 结构异常按失败告警', r3.entry.errors.length > 0);
  const r4 = await collectSource(fetchTwiceNotice);
  t('twice 解析为空按失败告警', r4.entry.errors.length > 0);

  // aespa 第 1 页最旧在窗口内 → 翻第 2 页失败记 partialErrors，候选照常
  const recent = new Date(Date.now() - 5 * 86400000);
  const recentStr = recent.toISOString().slice(0, 10).replaceAll('-', '.');
  const page1 = `<ul class="newslist"><li><span class="postdate wf">${recentStr}</span>`
    + '<a href="https://aespa-official.jp/news/dometour2027-general2/">2027 aespa LIVE TOUR 一般先行受付</a></li></ul>';
  globalThis.fetch = async (url) => String(url).includes('/page/2/')
    ? htmlRes('', false, 503) : htmlRes(page1);
  const r5 = await collectSource(fetchAespaJapan);
  t('aespa 翻页失败记 partialErrors', r5.entry.partialErrors.some((pe) => pe.star === 'aespa'));
  t('aespa 部分失败候选照常 errors 空', r5.items.length === 1 && r5.entry.errors.length === 0);
} finally {
  globalThis.fetch = realFetch;
}

console.log(`${n - f}/${n} passed`);
process.exit(f ? 1 : 0);
