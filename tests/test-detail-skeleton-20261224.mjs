// 詳情骨架／空分区不渲染／下一截止節點／兩源抓取接線（2026-12-24）
import { readFileSync } from 'node:fs';
import { fetchIveSite, fetchStarship, partitionAuto } from '../scripts/fetch-events.mjs';

const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const idx = rd('index.html');
const fetchSrc = rd('scripts/fetch-events.mjs');
const events = JSON.parse(rd('data/events.json')).events;
const founder = JSON.parse(rd('data/founder-approved.json')).events.map(e => e.legacy);
const all = [...events, ...founder];

t('159 筆：HelloLive 與東京國立兩場可帶骨架欄，其餘舊筆仍無 timezone/nodes',
  events.length === 154 && all.length === 159
  && events.filter(e => e.id !== 'ive-fansign-hellolive-1227' && !e.id.includes('OF10449'))
    .every(e => !('timezone' in e) && !('nodes' in e) && !('spots' in e))
  && events.some(e => e.id === 'ive-fansign-hellolive-1227' && Array.isArray(e.nodes) && e.nodes.length === 4)
  && events.filter(e => e.id.includes('OF10449')).every(e => Array.isArray(e.nodes) && e.nodes.length === 3 && e.price && Array.isArray(e.steps)));

t('IVE 官网失败不再写成连不上也属正常／静默跳过',
  fetchSrc.includes('按 failed 告警，不记为无更新')
  && !fetchSrc.includes('本环境连不上该站也属正常'));
t('Starship 改走 /api/boards，不再把 GraphQL 当现行入口',
  fetchSrc.includes("STARSHIP_BOARDS = 'https://www.starship-ent.com/api/boards'")
  && fetchSrc.includes('/api/boards?category=notice')
  && !fetchSrc.includes('listBoard(category: $category'));
t('warn 保留真实错误，不再截成第一段',
  fetchSrc.includes("args.map((a) => String(a)).join(' ')"));
t('新 auto 仍只进 pending，不直接发布',
  (() => { const r = partitionAuto([{ id: 'auto-new-x' }], new Set()); return r.publish.length === 0 && r.pending[0].id === 'auto-new-x'; })());

const skel = idx.split('/* DETAIL-SKELETON-START */')[1].split('/* DETAIL-SKELETON-END */')[0];
const uiT = s => s, escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const displayText = v => String(v ?? '');
const safeUrl = u => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : '#');
const api = new Function('uiT', 'escapeHtml', 'displayText', 'safeUrl',
  `${skel}; return { renderDetailSkeleton, officialEntryHtml, pickNextDeadlineBar, parseDeadlineCandidates, renderNextDeadlineBar };`)
  (uiT, escapeHtml, displayText, safeUrl);

const emptyEv = { id: 'empty-1', title: '空資料活動', date: '2027-01-01', star: 'IVE' };
const emptyHtml = api.renderDetailSkeleton(emptyEv);
t('空資料九區全不渲染', emptyHtml === '', emptyHtml);
t('official_url 为空不渲染官方入口、不出现搜索页',
  api.officialEntryHtml(emptyEv) === ''
  && api.officialEntryHtml({ official_url: '' }) === ''
  && !api.renderDetailSkeleton({ ...emptyEv, official_url: '' }).includes('官方入口')
  && !idx.includes('google.com/search'));

const filled = {
  id: 'filled-1', title: '有資料活動', date: '2027-02-01', star: 'IVE',
  status: 'verified', timezone: '未知',
  eligibility: '會員可申請',
  deadline: '序號登記至 2027-01-15 18:00',
  price: { official: '全席指定 1,000 日圓（含稅）' },
  official_url: 'https://ive-official.jp/mob/news/newsShw.php?site=DIVE&cd=OF10449',
  documents: ['護照'],
  transport: ['地鐵'],
  steps: ['先申請再付款'],
  nodes: [{ round: 1, name: '先行', eligibility: '會員', applyStart: '2027-01-01 18:00', applyEnd: '2027-01-15 18:00', resultPay: '官方未公布', timezone: '官方未明示时区' }],
  source: '官方源', verifiedAt: '2026-12-23',
  spots: [{ name: '不應顯示' }], reminders: [1], votes: [1], fanhubTopicId: 'x',
};
const filledHtml = api.renderDetailSkeleton(filled);
const order = ['status', 'eligibility', 'price', 'official', 'steps', 'source']
  .map(k => filledHtml.indexOf(`data-skel="${k}"`));
t('有資料分区按固定顺序渲染', order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), filledHtml);
t('未知费用不渲染、不出现未知占位',
  !api.renderDetailSkeleton({ ...filled, price: '未知' }).includes('data-skel="price"')
  && !filledHtml.includes('未知'));
t('旧条目无结构化数据只降级一段文字',
  (() => {
    const html = api.renderDetailSkeleton({ id: 'legacy-1', title: '舊條目', date: '2027-03-01', desc: '只出現一次的說明', official_url: '', eligibility: '不應再重複' });
    return html.includes('只出現一次的說明') && (html.match(/只出現一次的說明/g) || []).length === 1 && !html.includes('不應再重複');
  })());
t('预留 spots/reminders/votes/fanhubTopicId 不显示',
  !filledHtml.includes('不應顯示') && !filledHtml.includes('fanhubTopicId') && !filledHtml.includes('data-skel="spots"'));
t('official_url 有值才出现官方入口按钮',
  filledHtml.includes('href="https://ive-official.jp/mob/news/newsShw.php?site=DIVE&amp;cd=OF10449"')
  || filledHtml.includes('href="https://ive-official.jp/mob/news/newsShw.php?site=DIVE&cd=OF10449"'));
t('官方入口为墨黑按钮并显示域名',
  filledHtml.includes('detail-official-btn') && filledHtml.includes('ive-official.jp'));

const barHit = api.pickNextDeadlineBar(all, '2026-12-24');
t('首页下一截止取未来活动最近节点',
  !!barHit && barHit.node.date >= '2026-12-24' && !!barHit.ev.title && !!barHit.node.name,
  barHit ? `${barHit.ev.id} ${barHit.node.date} ${barHit.node.time} ${barHit.node.timezone}` : 'none');
t('没有可解析截止则整条不显示', api.pickNextDeadlineBar([{ id: 'x', title: '无截止', date: '2027-01-01' }], '2026-12-24') == null);

const artistKey = ev => {
  const title = `${ev && ev.shortTitle || ''} ${ev && ev.title || ''}`;
  if (ev && ev.star === 'TWICE' && /NAYEON/i.test(title)) return 'NAYEON';
  return ev && ev.star || '';
};
const artistPool = name => all.filter(e => artistKey(e) === name);
const todayBar = '2026-12-25';
const allHit = api.pickNextDeadlineBar(all, todayBar);
const iveHit = api.pickNextDeadlineBar(artistPool('IVE'), todayBar);
const aespaHit = api.pickNextDeadlineBar(artistPool('aespa'), todayBar);
const nayeonHit = api.pickNextDeadlineBar(artistPool('NAYEON'), todayBar);
const twiceHit = api.pickNextDeadlineBar(artistPool('TWICE'), todayBar);
t('全部：全站最近截止是 NAYEON 序號登記',
  !!allHit && allHit.ev.id === 'nayeon-mg-tokyo-20270123' && allHit.node.date === '2026-12-25' && allHit.node.time === '18:00',
  allHit ? `${allHit.ev.id} ${allHit.node.date} ${allHit.node.time}` : 'none');
t('IVE：只看 IVE 未來截止，取 HelloLive 應募',
  !!iveHit && iveHit.ev.id === 'ive-fansign-hellolive-1227' && iveHit.node.date === '2026-12-25',
  iveHit ? `${iveHit.ev.id} ${iveHit.node.date} ${iveHit.node.time}` : 'none');
t('aespa：無未來截止則不取票根', aespaHit == null, aespaHit ? aespaHit.ev.id : '');
t('NAYEON：只看 NAYEON 截止',
  !!nayeonHit && nayeonHit.ev.id === 'nayeon-mg-tokyo-20270123',
  nayeonHit ? nayeonHit.ev.id : 'none');
t('TWICE：無對應已核活動則不取票根', twiceHit == null && artistPool('TWICE').length === 0);
t('未知時區不算倒計時', idx.includes("if(offset == null) return null;")
  && idx.includes("if(ts == null) return '';")
  && !idx.includes("escapeHtml(hit.node.timezone)"));

t('首页有下一截止节点容器且无数据时 hidden',
  idx.includes('id="nextDeadlineBar"') && idx.includes('renderNextDeadlineBar')
  && idx.includes('homeDeadlinePool()'));
t('详情接入九区骨架', idx.includes('renderDetailSkeleton(ev)'));

console.log('\n--- live source probe ---');
const ive = await fetchIveSite();
t('IVE 官网本地实跑返回数组', Array.isArray(ive), String(ive && ive.length));
const starship = await fetchStarship();
t('Starship 本地实跑返回数组', Array.isArray(starship), String(starship && starship.length));
console.log('IVE_SITE_ITEMS', JSON.stringify(ive.slice(0, 3)));
console.log('STARSHIP_ITEMS', JSON.stringify(starship.slice(0, 3)));

console.log(`\n${n - f}/${n} PASS`);
process.exit(f ? 1 : 0);
