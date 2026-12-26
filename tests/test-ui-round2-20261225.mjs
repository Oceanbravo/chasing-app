// UI 第二輪（2026-12-25）：詳情結構化、首頁空狀態、FanHub 目錄行、報料隊列、SQL 草稿未執行。
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const idx = rd('index.html'), css = rd('assets/layout.css'), hub = rd('assets/fan-spots.js');
const tips = rd('assets/event-tips.js'), sql = rd('docs/event-tips.sql'), sw = rd('sw.js');
const events = JSON.parse(rd('data/events.json')).events;
const curated = JSON.parse(rd('data/curated-events.json')).events;
const founder = JSON.parse(rd('data/founder-approved.json')).events.map(e => e.legacy);

t('詳情無折疊區、無五問重複塊',
  !idx.includes('class="ui-v2-detail-fold"') && !idx.includes('${renderStage1FiveQuestions(ev)}')
  && idx.includes('detail-title-block') && idx.includes('距見面'));
t('來源行只在骨架出現一次的接線',
  (idx.match(/data-skel="source"/g) || []).length === 1);
t('行程校驗接受 steps 字串或字串陣列',
  idx.includes("const stepsOk = e.steps == null || typeof e.steps === 'string' || strings(e.steps);")
  && idx.includes('stepsOk && strings(e.tags)'));
t('東京國立兩場結構化且 curated 對賬',
  ['auto-ivejp-OF10449-2027-07-03', 'auto-ivejp-OF10449-2027-07-04'].every(id => {
    const a = events.find(e => e.id === id), b = curated.find(e => e.id === id);
    return a && b && JSON.stringify(a) === JSON.stringify(b)
      && a.nodes.length === 3 && a.price.official.includes('14,800') && Array.isArray(a.steps);
  }));
t('其餘 events 內容未新增 price 物件',
  events.filter(e => !e.id.includes('OF10449')).every(e => e.price == null || typeof e.price !== 'object'));
t('首頁空藝人保留即將舉行 0 場',
  idx.includes("uiT('即將舉行')") && idx.includes('{ count: 0 }')
  && idx.includes('此藝人目前沒有已核活動。'));
t('全部藝人下拉資料驅動含 NAYEON 且雙向同步',
  idx.includes("push('NAYEON')") && idx.includes('function pickStarFromSelect()')
  && idx.includes('syncStarSelect();') && idx.includes('renderHomeChrome();'));
t('FanHub 目錄行只要標題、去掉英文 folio',
  hub.includes('fan-post-title') && hub.includes('fan-post-row')
  && !idx.includes('05 / FAN GOODS') && !idx.includes('02 / TIMELINE'));
t('設定頁不恢復帳號表單',
  !idx.includes('id="cloudEmail"') && !idx.includes('id="uiV2Account"')
  && idx.includes('id="profileFollows"'));
t('報料表單文字＋來源連結必填、隊列不上站',
  idx.includes('id="tipBody"') && idx.includes('id="tipSource"')
  && tips.includes("status: 'pending'") && tips.includes('不會自動上站')
  && !tips.includes('service_role') && !tips.includes('sb_secret_'));
t('SQL 草稿只建新表、不改現有表權限',
  sql.includes('create table if not exists public.event_tips')
  && !sql.includes('alter table public.posts') && !sql.includes('alter table public.profiles')
  && sql.includes("status = 'pending'") && sql.includes('本輪禁止執行'));
t('詳情當前輪藍線其餘灰線',
  css.includes('.detail-round.is-current{border-left-color:var(--blue)}')
  && css.includes('border-left:3px solid var(--line)'));
t('SW v47 含 event-tips.js', sw.includes("'chasing-v47'") && sw.includes('./assets/event-tips.js'));
t('簽核 5 筆未改', founder.length === 5);

const fakeWindow = {};
new Function('window', 'document', tips)(fakeWindow, undefined);
const L = fakeWindow.ChasingEventTipsLogic;
t('來源連結必填且須 https',
  L.tipValidate({ body: '東京場加場？', sourceUrl: '' }).ok === false
  && L.tipValidate({ body: '東京場加場？', sourceUrl: 'http://example.com' }).ok === false
  && L.tipValidate({ body: '東京場加場？', sourceUrl: 'https://ive-official.jp/x' }).ok === true);
t('一小時超過 5 筆限流',
  L.tipRateOk(Array.from({ length: 5 }, (_, i) => ({ createdAt: new Date().toISOString() }))) === false
  && L.tipRateOk([]) === true);
t('通過標註由 @昵稱 提供線索',
  /提供/.test(L.tipCreditLine('Mina')));

const skel = idx.split('/* DETAIL-SKELETON-START */')[1].split('/* DETAIL-SKELETON-END */')[0];
const uiT = s => s, escapeHtml = s => String(s ?? ''), displayText = v => String(v ?? ''), safeUrl = u => u;
const api = new Function('uiT', 'escapeHtml', 'displayText', 'safeUrl',
  `${skel}; return { renderDetailSkeleton, parseDeadlineCandidates };`)(uiT, escapeHtml, displayText, safeUrl);
const tokyo = events.find(e => e.id === 'auto-ivejp-OF10449-2027-07-03');
const tokyoHtml = api.renderDetailSkeleton(tokyo);
t('東京國立下一節點讀 applyEnd，抽選輪不漏截止',
  api.parseDeadlineCandidates(tokyo).some(n => n.date === '2027-01-07' && n.time === '23:59')
  && tokyoHtml.includes('2026-12-23 18:00–2027-01-07 23:59')
  && tokyoHtml.includes('官方未公布'));
t('東京國立 05 只出編號步驟，不重複清單',
  tokyoHtml.includes('detail-steps') && !tokyoHtml.includes('detail-docs')
  && (tokyoHtml.match(/全電子票/g) || []).length === 1);
t('詳情不再重複演出藝人塊',
  !rd('assets/ui-v2-coordination.js').includes('ui-v2-performers'));
const hello = events.find(e => e.id === 'ive-fansign-hellolive-1227');
const helloHtml = api.renderDetailSkeleton(hello);
t('HelloLive 既有 nodes 不編結果入金官方未公布',
  helloHtml.includes('應募截止') && !helloHtml.includes('結果／入金'));

console.log(`\n${n - f}/${n}`);
process.exit(f ? 1 : 0);
