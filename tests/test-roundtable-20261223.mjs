// 圓桌輪（2026-12-23）冒煙：排序/星期/時區/短名/信任標識/FanHub/160/aespa翻頁＋A線補正（SBS/金唱片/信任14+2，國立兩場後）。
// 執行：node tests/test-roundtable-20261223.mjs ；任何失敗非零退出。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => { n++; console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`); if (!c) f++; };

const idx = rd('index.html'), sw = rd('sw.js'), r04 = rd('assets/r04-integration.js');
const doc = JSON.parse(rd('data/events.json')), curated = JSON.parse(rd('data/curated-events.json'));
const founder = JSON.parse(rd('data/founder-approved.json'));
const all = [...doc.events, ...founder.events.map(e => e.legacy)];
const by = id => all.find(e => e.id === id);
const TODAY = '2026-12-23';

// 抽純函數區塊在 node 跑（stub 顯示層依賴）
const seg = idx.split('function parseSafeDate')[1].split('// ROUNDTABLE-LOGIC-END')[0];
const digests = idx.match(/const eventDigests = (\{[^}]+\});/)[1];
const L = new Function(`
  const window = {}, document = { documentElement: { lang: 'zh-Hant' } };
  const uiT = s => s, displayText = s => s;
  const eventDigests = ${digests};
  const sharedManualVerifiedAt = '2026-12-21';
  function parseSafeDate${seg}
  return { shanghaiToday, weekdayLabel, fmtDateWeekday, eventShortTitle, eventTimeLabel,
           compareEventsForList, trustInfo, trustLine };
`)();

// 總數與未來
t('兩個 ID 集合唯一',
  matchesRoster(all,'combined') && matchesRoster(doc.events,'legacy'));
const sorted = [...all].sort((a, b) => L.compareEventsForList(a, b, TODAY));
const future = sorted.filter(e => e.date >= TODAY), past = sorted.filter(e => e.date < TODAY);
t('未來場逐 ID、過去 142', matchesRoster(future,'upcomingDec23') && past.length === 142, `${future.length}/${past.length}`);
t('未來在前升序、過去在後降序、不混排',
  sorted.slice(0, future.length).every(e => e.date >= TODAY) && sorted.slice(future.length).every(e => e.date < TODAY)
  && future.every((e, i) => i === 0 || future[i - 1].date <= e.date)
  && past.every((e, i) => i === 0 || past[i - 1].date >= e.date),
  sorted.slice(0, future.length).map(e => e.date).join(','));
const shuffled = [...all].reverse().sort((a, b) => L.compareEventsForList(a, b, TODAY));
t('輸入順序反轉結果不變（穩定排序）',
  shuffled.map(e => e.id).join() === sorted.map(e => e.id).join());
t('首頁分段標題＋時間軸日期切換接線',
  idx.includes("sec === 'upcoming' ? '即將舉行' : '過去活動'")
  && r04.includes("timelineDate=days[index]") && r04.includes("showDay(index)"));

// 星期（按活動日期本身，UTC 民用日）
t('星期：2026-12-24 週四、2027-01-29 週五、2027-03-06 週六、2027-04-04 週日',
  L.weekdayLabel('2026-12-24') === '週四' && L.weekdayLabel('2027-01-29') === '週五'
  && L.weekdayLabel('2027-03-06') === '週六' && L.weekdayLabel('2027-04-04') === '週日',
  [L.weekdayLabel('2026-12-24'), L.weekdayLabel('2027-01-29')].join(','));
t('分界以中國日期：2026-12-23T16:30Z 已是上海 12-24',
  L.shanghaiToday(Date.parse('2026-12-23T16:30:00Z')) === '2026-12-24'
  && L.shanghaiToday(Date.parse('2026-12-23T15:30:00Z')) === '2026-12-23');
t('卡片/詳情/日曆帶星期接線',
  (idx.match(/fmtDateWeekday\(ev\.date\)/g) || []).length >= 3 && r04.includes('fmtDateWeekday(ev.date)'));

// 時區標示：明寫才標場館當地，未公布不編
t('KST 明寫標場館當地時間', L.eventTimeLabel(by('ive-encore-0129')).includes('KST')
  && L.eventTimeLabel(by('ive-encore-0129')).includes('場館當地時間'));
t('未公布不編時區', L.eventTimeLabel(by('auto-ivejp-OF10443-2027-01-16')) === '時間未公布');
t('aespa 未明示時區不編 JST', L.eventTimeLabel(by('aespa-20270306-synk-complaexity-japan-tokyo')).includes('官方未明示時區')
  && !L.eventTimeLabel(by('aespa-20270306-synk-complaexity-japan-tokyo')).includes('JST'));

// 短名
const EXPECT_SHORT = {
  'ive-sbs-1224': 'SBS歌謠大戰·IVE出演', 'auto-berriz-2997': 'IVE簽售會（Withmuu）',
  'ive-encore-0129': 'IVE首爾安可演唱會', 'nayeon-mg-tokyo-20270123': 'NAYEON東京粉絲見面會',
  'aespa-20270306-synk-complaexity-japan-tokyo': 'aespa東京巨蛋演唱會',
  'aespa-20270404-synk-complaexity-japan-osaka': 'aespa大阪巨蛋演唱會',
};
t('未來場全有中文短名、抽查準確',
  future.every(e => e.shortTitle && !/[ぁ-ヿ가-힯]/.test(e.shortTitle))
  && Object.entries(EXPECT_SHORT).every(([id, s]) => by(id).shortTitle === s),
  future.map(e => e.shortTitle).join('|'));
t('存量短名逐 ID、無短名回退原題',
  matchesRoster(all.filter(e => e.shortTitle),'shortTitles')
  && L.eventShortTitle({ title: '原題' }) === '原題'
  && L.eventShortTitle(by('ive-encore-0129')) === 'IVE首爾安可演唱會');
t('curated 與 events 短名一致（共有 id）',
  curated.events.every(e => (e.shortTitle || '') === (by(e.id).shortTitle || '')));
t('卡片用短名、詳情保留原題接線',
  idx.includes('displayText(eventShortTitle(ev))')
  && idx.includes('<div class="detail-title">${escapeHtml(displayText(ev.title || eventShortTitle(ev)))}</div>'));

// 信任標識
const arch = all.filter(e => e.archiveNote);
t('存檔未二核逐 ID如實標未二核', matchesRoster(arch,'archives')
  && arch.every(e => L.trustInfo(e).status === '未二核'));
const verifiedDec23 = new Set([
  'ive-sbs-1224','auto-berriz-cal-6b16146202675887c25a5186','ive-encore-0129','ive-encore-0130','ive-encore-0131',
  'auto-ivejp-OF10443-2027-01-16','auto-ivejp-OF10443-2027-01-17','nayeon-mg-tokyo-20270123',
  'auto-ivejp-OF10449-2027-07-03','auto-ivejp-OF10449-2027-07-04',
  'aespa-20270306-synk-complaexity-japan-tokyo','aespa-20270307-synk-complaexity-japan-tokyo',
  'aespa-20270403-synk-complaexity-japan-osaka','aespa-20270404-synk-complaexity-japan-osaka',
]);
const PARTIAL2 = ['auto-berriz-2997', 'auto-berriz-cal-6b1f49f07cf2033aa3c8369c'];
t('未來信任：已核實 15（含 HelloLive 核實日 2026-12-24）／部分 2 待核實',
  future.filter(e => L.trustInfo(e).status === '已核實').length === 15
  && [...verifiedDec23].every(id => {
    const info=L.trustInfo(by(id));
    return info.status==='已核實' && info.source==='官方源' && info.verifiedAt==='2026-12-23';
  })
  && future.filter(e => L.trustInfo(e).status === '人工整理核對').length === 31
  && future.filter(e => L.trustInfo(e).status === '人工整理核對')
    .every(e => L.trustInfo(e).source === '人工整理' && !L.trustInfo(e).verifiedAt)
  && L.trustInfo(by('ive-fansign-hellolive-1227')).source === '官方源'
  && L.trustInfo(by('ive-fansign-hellolive-1227')).status === '已核實'
  && L.trustInfo(by('ive-fansign-hellolive-1227')).verifiedAt === '2026-12-24'
  && PARTIAL2.every(id => L.trustInfo(by(id)).status === '待核實' && !L.trustInfo(by(id)).verifiedAt)
  && L.trustInfo(by('auto-berriz-cal-6b16146202675887c25a5186')).status === '已核實',
  future.map(e => e.id + ':' + L.trustInfo(e).status).join('|'));
t('信任行：已核實標核實日、存量未二核不沾 2026-12-23',
  L.trustLine(by('ive-encore-0129')) === '來源：官方源 · 已核實 · 核實日 2026-12-23'
  && arch.every(e => !L.trustLine(e).includes('2026-12-23'))
  && L.trustLine(by('auto-berriz-2997')).includes('資料更新 2026-12-21'),
  L.trustLine(by('ive-encore-0129')));
t('SBS 館別/紅毯入場/官方站、旁聽截止核不到不寫二手',
  by('ive-sbs-1224').location === 'KINTEX 第1展示場 2·3·4 Hall（紅毯 5 Hall）'
  && by('ive-sbs-1224').steps.includes('紅毯 13:30 KST')
  && by('ive-sbs-1224').steps.includes('入場 14:30–16:20 KST')
  && by('ive-sbs-1224').steps.includes('核不到') && !/12-02|12\/2/.test(by('ive-sbs-1224').steps)
  && by('ive-sbs-1224').official_url === 'https://gayo.sbs.co.kr');
const gda2 = by('auto-berriz-cal-6b16146202675887c25a5186');
t('金唱片 ICT 當地時間卡片標示＋MAISEAT 已開售＋餘票核不到＋官方 URL',
  gda2.time === '18:00 · ICT（河內當地）＝20:00 KST'
  && L.eventTimeLabel(gda2).includes('18:00') && L.eventTimeLabel(gda2).includes('ICT')
  && L.eventTimeLabel(gda2).includes('20:00 KST') && L.eventTimeLabel(gda2).includes('場館當地時間')
  && gda2.desc.includes('MAISEAT') && gda2.desc.includes('2026-12-10 開售')
  && gda2.desc.includes('餘票本站核不到') && !gda2.desc.includes('未核實到官方售票')
  && gda2.official_url === 'https://www.goldendisc.co.kr/ko/about');
t('Withmuu/MBC 維持待核實口徑（場館未公開/待确认）',
  by('auto-berriz-2997').location === '場館官方未公開'
  && by('auto-berriz-cal-6b1f49f07cf2033aa3c8369c').location === '待确认');
t('詳情不再重複掛信任行、首頁列表不掛來源核實尾巴', !idx.includes('class="detail-trust"')
  && r04.includes('r04-trust')
  && !idx.includes('<p class="ev-trust">${escapeHtml(trustLine(ev))}</p>')
  && idx.includes("uiT('待確認')") && idx.includes("uiT('已核')") && idx.includes("uiT('已結束')"));

// aespa 翻頁 12 處
const aespa = all.filter(e => e.star === 'aespa');
const flipCount = aespa.reduce((s, e) => s
  + (e.desc.match(/入金締切已於 2026-12-22 23:59 截止/g) || []).length
  + (e.steps.match(/入金已於 2026-12-22 23:59 截止/g) || []).length
  + (String(e.deadline || '').match(/入金已於 2026-12-22 23:59 截止/g) || []).length, 0);
t('aespa 翻頁 12 處、無催入金、premium/一般先行文案未誤改',
  aespa.length === 4 && flipCount === 12 && aespa.every(e => !JSON.stringify(e).includes('請在締切前')
    && e.desc.includes('プレミアムチケット対象外') && e.steps.includes('premium 升級抽選已宣布')),
  String(flipCount));

// R1：金唱片官方入口真渲染（entryEvidence 精確登記），且不放寬任意域名/路徑
const entrySeg = idx.split('const entryEvidence = new Map([')[1].split(']), venueEvidence')[0];
const entryFn = idx.split('function eventEntry(ev){')[1].split('\nfunction venueSearch')[0];
const E = new Function(`
  const uiT = s => s, escapeHtml = s => String(s), safeUrl = u => u, liveProof = () => false;
  const entryEvidence = new Map([${entrySeg}]);
  function eventEntry(ev){${entryFn}
  return eventEntry;
`)();
const gdaEntry = E(gda2);
t('R1 金唱片詳情入口渲染官方網站連結、無官方入口待核',
  gdaEntry.includes('href="https://www.goldendisc.co.kr/ko/about"')
  && gdaEntry.includes('官方網站') && !gdaEntry.includes('官方入口待核'), gdaEntry);
t('R1 精確登記不放寬：改日期/改路徑/改藝人/任意域名仍待核',
  [{ ...gda2, date: '2027-01-11' },
   { ...gda2, official_url: 'https://www.goldendisc.co.kr/ko/other' },
   { ...gda2, star: 'aespa' },
   { ...gda2, id: 'x', official_url: 'https://example.com/about' }]
    .every(e => E(e).includes('官方入口待核') && !E(e).includes('goldendisc')));
t('SBS 按鈕標籤官方網站（指向官網首頁、非公告頁）',
  idx.includes("link(ev.official_url,'SBS 官方網站')") && !idx.includes('SBS 官方公告'));

// FanHub 保留不砍不隱藏
t('FanHub 頁面/我的入口/投稿入口仍在',
  idx.includes('id="page-fanhub"') && idx.includes("switchPage('fanhub')") && idx.includes('data-fanhub-submit')
  && idx.includes('assets/fanhub-submit.js'));
t('SW 快取版本', currentCache(sw) && !sw.includes("'chasing-v21'") && !sw.includes("'chasing-v19'"));

console.log(`\n${n - f}/${n} PASS`);
process.exit(f ? 1 : 0);
