// 存檔標明（2026-12-21 創始人批准：標明＋逐批二核，不清空）專項回歸。
// 集合對賬見 K-存檔標明.md＋L-標明復核.md＋M-退回修改.md：B 旗標 94－下架/舊筆 2
// －簽售已改對 2－簽售 API 一致 7（含 L1 withmuu-1114/applemusic-1129）
// －已修文案/已明示口徑/非推定 7 ＝ 76（L2 ASEA/PUBG-1202 頭部標回）。逐批二核完成一筆，
// 應同時拿掉該筆 archiveNote 並更新本檔集合，不要只改一邊。
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dedupe} from '../scripts/fetch-events.mjs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0; const t = (name, c, x='') => { n++; console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`); if (!c) f++; };
const doc = JSON.parse(rd('data/events.json')), curated = JSON.parse(rd('data/curated-events.json'));
const legacy = JSON.parse(rd('data/founder-approved.json')).events.map(e => e.legacy);
const all = [...doc.events, ...legacy], by = id => all.find(e => e.id === id), idx = rd('index.html');
const EXPECTED = {
 "fansign-date": [
  "ive-fansign-applemusic-0302",
  "ive-fansign-applemusic-0315",
  "ive-fansign-beatroad-0314",
  "ive-fansign-idolshop-0123",
  "ive-fansign-jingdong-0525",
  "ive-fansign-k-monstar-0110",
  "ive-fansign-k-monstar-0909",
  "ive-fansign-kmstation-0412",
  "ive-fansign-kmstation-0420",
  "ive-fansign-kmstation-0529",
  "ive-fansign-kmstation-0530",
  "ive-fansign-ktown4u-0504",
  "ive-fansign-ktown4u-0626",
  "ive-fansign-makestar-0117",
  "ive-fansign-makestar-0301",
  "ive-fansign-makestar-0502",
  "ive-fansign-musickorea-0228",
  "ive-fansign-musickorea-0605",
  "ive-fansign-nymusic-0307",
  "ive-fansign-withmuu-0307",
  "ive-fansign-withmuu-0501",
  "ive-fansign-withmuu-0627",
  "ive-fansign-withmuu-0711",
  "ive-fansign-yetimall-0902"
 ],
 "music-venue": [
  "ive-inkigayo-0301",
  "ive-inkigayo-0308",
  "ive-inkigayo-1025",
  "ive-inkigayo-1101",
  "ive-mcountdown-0226",
  "ive-mcountdown-1022",
  "ive-mcountdown-1029",
  "ive-musicbank-0227",
  "ive-musicbank-0306",
  "ive-musicbank-1023",
  "ive-musicbank-1030",
  "ive-musiccore-0228",
  "ive-musiccore-0307",
  "ive-musiccore-1024",
  "ive-musiccore-1031"
 ],
 "music-venue-time": [
  "ive-inkigayo-0215",
  "ive-mcountdown-0212",
  "ive-mcountdown-0305",
  "ive-musicbank-0213",
  "ive-musiccore-0214"
 ],
 "single": [
  "ive-asea-2027-vote",
  "ive-clippers-0325",
  "ive-gda-0110",
  "ive-gstar-1122",
  "ive-mama-1120",
  "ive-mbgf-1213",
  "ive-mma-1115",
  "ive-pubg-1202"
 ],
 "tour-wikipedia": [
  "ive-tour-auckland-0620",
  "ive-tour-austin-0729",
  "ive-tour-hk-0904",
  "ive-tour-hk-0905",
  "ive-tour-hk-0906",
  "ive-tour-kl-0404",
  "ive-tour-la-0801",
  "ive-tour-macao-0523",
  "ive-tour-macao-0524",
  "ive-tour-manila-0425",
  "ive-tour-melbourne-0616",
  "ive-tour-montreal-0723",
  "ive-tour-newark-0725",
  "ive-tour-oakland-0804",
  "ive-tour-osaka-0418",
  "ive-tour-osaka-0419",
  "ive-tour-seattle-0807",
  "ive-tour-sg-0509",
  "ive-tour-sydney-0613",
  "ive-tour-taipei-0911",
  "ive-tour-taipei-0912",
  "ive-tour-taipei-0913",
  "ive-tour-tokyo-0624",
  "ive-tour-toronto-0721",
  "ive-tour-vancouver-0809"
 ]
};
const noted = all.filter(e => e.archiveNote);
t('標註恰 77 筆（簽售24/巡演25/打歌場館15/打歌場館+時刻5/單筆8）',
  noted.length === 77 && Object.entries(EXPECTED).every(([k, ids]) =>
    JSON.stringify(noted.filter(e => e.archiveNote.kind === k).map(e => e.id).sort()) === JSON.stringify(ids)),
  String(noted.length));
t('每筆 kind+人話小字齊全、明說過去存檔、不說成假活動',
  noted.every(e => e.archiveNote.text.startsWith('過去存檔') && e.archiveNote.text.length >= 20
    && !/假活動|捏造|造假/.test(e.archiveNote.text)));
t('未來 17 場零誤標（SBS 館別等已在文案處理，不重複）',
  all.filter(e => e.date >= '2026-12-21').length === 17
  && all.filter(e => e.date >= '2026-12-21').every(e => !e.archiveNote));
t('已改對/API 一致簽售 9 筆不標（L1 含 withmuu-1114/applemusic-1129，時刻仍未公布）、UNITED/DDP 不標',
  ['ive-fansign-applemusic-1023','ive-fansign-ktown4u-1030','ive-fansign-makestar-1025',
   'ive-fansign-musickorea-1101','ive-fansign-yizhiyu-1123','ive-fansign-hellolive-1128',
   'ive-fansign-xingqianju-1203','ive-fansign-withmuu-1114','ive-fansign-applemusic-1129',
   'ive-pubg-united-1211','ive-ddp-1026']
   .every(id => by(id) && !by(id).archiveNote)
  && ['ive-fansign-withmuu-1114','ive-fansign-applemusic-1129'].every(id => by(id).time === '未公布'));
t('10 月打歌批只標場館（時刻與 Berriz API 一致）、早期批場館+時刻',
  by('ive-inkigayo-1101').archiveNote.kind === 'music-venue'
  && !by('ive-mcountdown-1022').archiveNote.text.includes('常規時段')
  && by('ive-mcountdown-0212').archiveNote.kind === 'music-venue-time');
t('單筆硬傷文案對題（MAMA 衝突不當定論/G-STAR 慣例/MMA 官方帖沒寫/台北補註/主場推定）',
  by('ive-mama-1120').archiveNote.text.includes('別當定論')
  && by('ive-gstar-1122').archiveNote.text.includes('慣例推定')
  && by('ive-mma-1115').archiveNote.text.includes('官方帖沒有寫')
  && by('ive-gda-0110').archiveNote.text.includes('補註')
  && by('ive-clippers-0325').archiveNote.text.includes('主場推定'));
t('curated 與 events 標註逐筆等值（77 筆全在人工檔）',
  noted.every(e => JSON.stringify(curated.events.find(c => c.id === e.id)) === JSON.stringify(e)));
t('管線不洗標註：dedupe 人工優先，同 id auto 無標註版被丟、欄位原樣通過',
  (() => { const c = curated.events.filter(e => e.archiveNote);
    const ghost = c.map(e => ({id: e.id, date: e.date, title: e.title, star: e.star}));
    const out = dedupe(c, ghost);
    return out.length === 77 && out.every(e => e.archiveNote?.text); })());
t('詳情渲染：頭部下小字、escapeHtml、無標註不渲染',
  idx.includes('data-archive-note=') && idx.includes('escapeHtml(ev.archiveNote.text)')
  && idx.includes("ev.archiveNote?.text ?") && idx.includes('.archive-note{'));
t('eventDigests 7 筆未受影響、state SHA 對齊、總數 159（events 154＋簽核 5）',
  all.length === 159
  && Object.entries(JSON.parse(idx.match(/const eventDigests = (\{[^}]+\});/)[1]))
       .every(([id, d]) => createHash('sha256').update(JSON.stringify(by(id))).digest('hex') === d)
  && JSON.parse(rd('data/state.json')).eventsSHA256
       === createHash('sha256').update(readFileSync(new URL('data/events.json', R))).digest('hex'));
t('L2 頭部標註：ASEA 媒體引述未直核、PUBG-1202 韓媒引述+官方直播頁，desc 原文保留',
  by('ive-asea-2027-vote').archiveNote.text.includes('媒體引述')
  && by('ive-asea-2027-vote').archiveNote.text.includes('沒直核到官方頁')
  && by('ive-asea-2027-vote').desc.includes('媒體引述組委會公告')
  && by('ive-pubg-1202').archiveNote.text.includes('韓媒引述 KRAFTON')
  && by('ive-pubg-1202').archiveNote.text.includes('官方直播頁')
  && by('ive-pubg-1202').desc.includes('KRAFTON 發布（韓媒引述）'));
t('L3 DDP 補官方原帖（至 11/22、18:00-22:30 每 30 分鐘、DDP 유구전시장；無戶外/免費斷言）',
  by('ive-ddp-1026').time === '18:00-22:30' && by('ive-ddp-1026').location === 'DDP 유구전시장'
  && by('ive-ddp-1026').desc.includes('2026-11-22') && by('ive-ddp-1026').desc.includes('每 30 分鐘一場')
  && !/戶外|户外|免費|免费/.test(JSON.stringify(by('ive-ddp-1026').guide))
  && JSON.stringify(curated.events.find(c => c.id === 'ive-ddp-1026')) === JSON.stringify(by('ive-ddp-1026')));
t('L4 G-STAR 錯模板清淨（guide/route 無電視播出/現場觀覽票騙局），BEXCO 推定標註保留',
  !/电视播出|電視播出|现场观览票|播出安排|播出时间/.test(JSON.stringify(by('ive-gstar-1122')))
  && by('ive-gstar-1122').archiveNote.text.includes('慣例推定')
  && JSON.stringify(curated.events.find(c => c.id === 'ive-gstar-1122')) === JSON.stringify(by('ive-gstar-1122')));
t('L5 文案三小修（官方帖和日曆/官方帖沒有寫/同一來源），舊說法全站標註清零',
  noted.filter(e => e.archiveNote.kind === 'music-venue').every(e => e.archiveNote.text.includes('官方帖和日曆沒有逐場寫明'))
  && noted.filter(e => e.archiveNote.kind === 'fansign-date').every(e => e.archiveNote.text.includes('同一來源曾有兩場差一天'))
  && noted.every(e => !/同批曾有|不在存檔的官方帖|推定，官方沒有逐場/.test(e.archiveNote.text)));
console.log(`\n${n-f}/${n} PASS`); process.exit(f ? 1 : 0);
