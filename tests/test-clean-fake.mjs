// 清假輪（2026-12-21）回歸：對賬、digest、死欄位、演示殘骸、tickets 未動、管線防復活。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dedupe, isQuarantined, isFounderExcluded, partitionAuto, mergePendingReview, FOUNDER_EXCLUDED_IDS} from '../scripts/fetch-events.mjs';
const R = new URL('../', import.meta.url), rd = p => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0; const t = (name, c, x='') => { n++; console.log(`${c?'PASS':'FAIL'} ${name}${c?'':' :: '+x}`); if (!c) f++; };
const doc = JSON.parse(rd('data/events.json')), curated = JSON.parse(rd('data/curated-events.json'));
const founder = JSON.parse(rd('data/founder-approved.json'));
const legacy = founder.events.map(e => e.legacy), all = [...doc.events, ...legacy];
const by = id => all.find(e => e.id === id), idx = rd('index.html');

t('對賬 現行 ID 清單＋簽核 5', matchesRoster(all,'combined') && matchesRoster(doc.events,'legacy') && legacy.length === 5, String(all.length));
t('id 唯一', new Set(all.map(e => e.id.toLowerCase())).size === all.length);
t('隔離 2 筆不在站（events/curated）',
  ['ive-sg-1223','ive-minive-hk-1204'].every(id => !by(id) && !curated.events.some(e => e.id === id)));
t('恢復 3 筆官方口徑：PUBG 兩筆＋ASEA 已中止（3 app、無 Liz、無二手鏈）',
  by('ive-pubg-united-1211').location.includes('Turkcell') && by('ive-pubg-united-1211').official_url.includes('mynewsdesk')
  && by('ive-pubg-1202').official_url.includes('youtube.com') && by('ive-pubg-1202').desc.includes('已結束')
  && by('ive-asea-2027-vote').desc.includes('已中止') && by('ive-asea-2027-vote').desc.includes('Podoal')
  && !by('ive-asea-2027-vote').title.includes('Liz')
  && ['ive-pubg-1202','ive-pubg-united-1211','ive-asea-2027-vote'].every(id => !/soompi|seoulvibes|weibo/.test(JSON.stringify(by(id))) && !(by(id).tags||[]).includes('已官宣')));
t('SBS 館別官方確認（第1展示場 2·3·4 Hall）、NAYEON 全欄過去式、aespa premium、Withmuu 不推定國家',
  by('ive-sbs-1224').location === 'KINTEX 第1展示場 2·3·4 Hall（紅毯 5 Hall）'
  && !by('nayeon-mg-tokyo-20270123').desc.includes('庫存以官方為準')
  && by('nayeon-mg-tokyo-20270123').eligibility.startsWith('購買已截止')
  && all.filter(e=>e.star==='aespa').every(e=>e.desc.includes('プレミアムシート') && e.desc.includes('後日發表'))
  && by('auto-berriz-2997').scope === '待确认');
t('updatedAt 誠實分開：自動時間戳與 updatedAt 一致、人工核實日為 YYYY-MM-DD 且不大於自動日',
  /^\d{4}-\d{2}-\d{2}T/.test(doc.autoFetchedAt) && doc.updatedAt === doc.autoFetchedAt
  && /^\d{4}-\d{2}-\d{2}$/.test(doc.manualVerifiedAt)
  && doc.manualVerifiedAt <= doc.autoFetchedAt.slice(0, 10));
t('groups/文件漏網清：無 Fanclub 資料源/Interpark/mubeat/GMAPS 教程',
  !/Fanclub 資料源|globalinterpark|mubeat\.tv/.test(rd('data/groups.json'))
  && rd('GOOGLE_MAPS_SETUP.md').includes('作廢') && !rd('TODO_LIST.md').includes('已预留 `GMAPS_MODE`')
  && !rd('.github/workflows/update-events.yml').includes('每小时自动更新'));
t('舊設備：快照丟棄只留 id、清假前 events 整份丟、下架名單',
  idx.includes('REMOVED_EVENT_IDS') && idx.includes('收藏只留 id') && idx.includes('staleVersion')
  && !idx.includes('pool.push(item)') && !idx.includes('return current || old'));
t('12/19 已結束不渲染 WithLIVE 死入口（runtime 守衛）', idx.includes("if(ev.date < today) return link(ev.official_url,'日本官方公告')"));
t('catalog 註釋不先斬後奏', rd('assets/catalog.mjs').includes('2026-12-24 創始人確認') && !rd('assets/catalog.mjs').includes('限定簽核（恰 5 筆'));
t('profile nickname No.1 暗坑修', rd('assets/profile-cloud.js').includes("f&&f!=='No.1'?f:''"));
t('Withmuu 官方核實保留：14:00 KST＋應募已截止',
  by('auto-berriz-2997')?.time === '14:00 · KST' && by('auto-berriz-2997').deadline.includes('已截止'));
t('日期修錯 10-24／10-31、inkigayo 15:10',
  by('ive-fansign-applemusic-1023').date === '2026-10-24'
  && by('ive-fansign-ktown4u-1030').date === '2026-10-31'
  && by('ive-inkigayo-1101').time === '15:10（KST）');
const gda = by('auto-berriz-cal-6b16146202675887c25a5186');
t('金唱片河內當地 18:00 ICT（＝20:00 KST）／VEC／頒獎禮非演唱會',
  gda.time === '18:00 · ICT（河內當地）＝20:00 KST' && gda.city === '河內' && gda.location.includes('VEC') && gda.tags.includes('颁奖礼') && !gda.tags.includes('演唱会'));
const mbc = by('auto-berriz-cal-6b1f49f07cf2033aa3c8369c');
t('MBC 中文名＋不編場館', mbc.title.includes('歌謠大祭典') && /待确认/.test(mbc.location));
t('SBS 不暗示還能申請、不寫二手旁聽截止',
  by('ive-sbs-1224').steps.includes('旁聽申請截止官方頁未展示、本站核不到') && !/12\/2|12-02/.test(by('ive-sbs-1224').steps));
t('安可售罄韓媒引述口徑＋KOPIS 欄在',
  ['ive-encore-0129','ive-encore-0130','ive-encore-0131'].every(id =>
    by(id).desc.includes('韓媒引述') && by(id).kopis?.mt20id === 'PF309127'
    && by(id).ticket_url.includes('ticket.melon.com') && by(id).official_url.includes('csoonId=13340')));
t('NAYEON 購買已截止＋登記 12-25 18:00 突出',
  by('nayeon-mg-tokyo-20270123').deadline === '序號登記已截止 2026-12-25 18:00（官方未明示時區），不延期；購買已截止（12-20 23:59）');
t('vote_url 全站零、通用首頁 ticket_url 零',
  all.every(e => !('vote_url' in e))
  && all.every(e => !['https://berriz.in/en/IVE/calendar/','https://berriz.in/en/IVE/notice/'].includes(e.ticket_url)));
t('IG 逐帖深鏈保留 30（31－1 隔離）',
  all.filter(e => /instagram\.com\/(p|reel)\//.test(e.ticket_url || '')).length === 30,
  String(all.filter(e => /instagram\.com\/(p|reel)\//.test(e.ticket_url || '')).length));
t('source 不宣稱每小時／X・IG 自動', !doc.source.includes('每小時由') && doc.source.includes('更新節奏不保證'));

// digest 閘門：7 筆逐筆重算一致（官方深鏈/KOPIS 不被擋）
const digests = JSON.parse(idx.match(/const eventDigests = (\{[^}]+\});/)[1]);
t('eventDigests 7 筆全符現行資料', Object.keys(digests).length === 7
  && Object.entries(digests).every(([id, d]) =>
    createHash('sha256').update(JSON.stringify(by(id))).digest('hex') === d));
// tickets.json 本輪未動：與寫死 reviewedTickets 逐字等值
const reviewed = JSON.parse(idx.match(/const reviewedTickets=(\{.*?\});\nfunction applyTickets/s)[1]);
t('tickets.json 與 reviewedTickets 逐字等值（死節點已知、未動）',
  JSON.stringify(JSON.parse(rd('data/tickets.json'))) === JSON.stringify(reviewed));
t('state.json eventsSHA256 對齊（管線不 STATE_MISMATCH）',
  JSON.parse(rd('data/state.json')).eventsSHA256
    === createHash('sha256').update(readFileSync(new URL('data/events.json', R))).digest('hex'));

// 管線防復活：dedupe 擋隔離、人工覆蓋 auto
const ghost = {id:'ive-sg-1223', date:'2026-12-23', title:'ghost', star:'IVE'};
t('fetch dedupe：隔離 auto 不復活、curated 人工核實明示放行', dedupe([], [ghost]).length === 0 && dedupe([ghost], []).length === 1);
t('指紋擋新 auto- id 重抓（SG/MINIVE 香港），不誤殺同日其他',
  isQuarantined({id:'auto-new-1',date:'2026-12-24',title:'IVE 2027 SEASON GREETINGS Midnight Tea Party'})
  && isQuarantined({id:'auto-new-2',date:'2026-12-04',title:'MINIVE 香港快閃'})
  && !isQuarantined({id:'auto-new-3',date:'2026-12-04',title:'MINIVE 首爾'})
  && dedupe([], [{id:'auto-new-1',date:'2026-12-23',title:'IVE Season Greetings',star:'IVE'}]).length === 0);
t('創始人排除名單：兩個非線下 ID 不進抓取/合併/待核，不整類擋 RELEASE/BROADCAST',
  (()=>{
    const renegade={id:'auto-berriz-cal-6b07a23690ffb213e402bf5d',star:'IVE',title:'THE SQUAD - Renegade (feat. IVE) RELEASE',date:'2026-12-02'};
    const rei={id:'auto-berriz-cal-6b18bbf102675887c25a518c',star:'IVE',title:"Mnet <IDOL'S TABLE> - 레이",date:'2026-12-16'};
    const stage={id:'auto-keep-stage',star:'IVE',title:'인기가요',date:'2026-12-02'};
    const award={id:'auto-keep-award',star:'IVE',title:'MAMA AWARDS',date:'2026-12-16'};
    const generated=[renegade,rei,stage,award].filter(e=>!isQuarantined(e));
    const merged=dedupe([renegade],[rei,stage]);
    const previous=[renegade,rei,stage];
    const kept=[];
    const ids=new Set();
    for (const e of previous)
      if (!isQuarantined(e) && !ids.has(e.id) && e.id.startsWith('auto-')) kept.push(e);
    return isFounderExcluded(renegade) && isFounderExcluded(rei)
      && !isFounderExcluded(stage) && !isQuarantined(stage) && !isQuarantined(award)
      && generated.map(e=>e.id).join()==='auto-keep-stage,auto-keep-award'
      && merged.map(e=>e.id).join()==='auto-keep-stage'
      && mergePendingReview([renegade,rei],[],new Set()).length===0
      && kept.map(e=>e.id).join()==='auto-keep-stage'
      && rd('scripts/fetch-events.mjs').includes('FOUNDER_EXCLUDED_IDS')
      && rd('scripts/fetch-events.mjs').includes('發歌／綜藝非線下活動不上站')
      && rd('scripts/fetch-events.mjs').includes("BERRIZ_CALENDAR_SKIP_TYPES = new Set(['BIRTHDAY', 'DEBUT', 'CELEBRATION'])");
  })());
t('待核33条分流隔离防回流：33个auto id全在名单、管线过滤后不进待核',
  (()=>{const sameShow=['auto-berriz-2850','auto-berriz-2899','auto-berriz-2944','auto-berriz-2977','auto-berriz-3022',
      'auto-berriz-cal-6b1fed2eb5c2dc885c1f8857','auto-berriz-cal-6b1fed67b5c2dc885c1f8858',
      'auto-berriz-cal-6b1fedf4c491db8ed9f1b881','auto-berriz-cal-6b1fee2e7cf2033aa3c836a7',
      'auto-berriz-cal-6b1feea4b5c2dc885c1f8859','auto-berriz-cal-6b1feeb9b5c2dc885c1f885a',
      'auto-berriz-cal-6b1feed1b5c2dc885c1f885b','auto-berriz-3057','auto-berriz-3043',
      'auto-berriz-cal-6b2b32fcf4f3b6eb341a2318','auto-berriz-cal-6b1f4494c491db8ed9f1b837',
      'auto-berriz-cal-6b07cdad5d3c694c0b8510c1','auto-berriz-cal-6aea8f0dcb809b25f3bd013c'];
    const dropped=['auto-berriz-2976','auto-berriz-3042','auto-berriz-3061',
      'auto-berriz-cal-6b165c340bef072de5b2530f','auto-berriz-cal-6b165c600bef072de5b25310',
      'auto-berriz-cal-6b165c7c0bef072de5b25311','auto-berriz-cal-6b165c9a0bef072de5b25312',
      'auto-berriz-2871','auto-berriz-cal-6b0a396deb4db64717988f00','auto-berriz-2998',
      'auto-berriz-cal-6b20a8c57cf2033aa3c836b6','auto-berriz-3003',
      'auto-berriz-cal-6b2201277cf2033aa3c836c6','auto-berriz-cal-6b129ccd719aa89886961eb1',
      'auto-berriz-cal-6af15a4743c3109d984b509a'];
    const ids=[...sameShow,...dropped];
    if (sameShow.length!==18||dropped.length!==15||new Set(ids).size!==33) return false;
    if (!ids.every(id=>FOUNDER_EXCLUDED_IDS.has(id)&&isQuarantined({id}))) return false;
    // 照管线 build 路径：先滤隔离再 partitionAuto，33条一条都不进 publish/pending
    const candidates=ids.map(id=>({id,date:'2027-01-16',title:'回流模拟',star:'IU'}));
    const r=partitionAuto(candidates.filter(e=>!isQuarantined(e)),new Set());
    return r.publish.length===0&&r.pending.length===0
      && mergePendingReview(candidates,[],new Set()).length===0;})());
t('新 auto 未核實進待核不直接發布、既有 id 照常',
  (()=>{const r=partitionAuto([{id:'auto-old'},{id:'auto-brand-new'}], new Set(['auto-old']));
    return r.publish.length===1 && r.pending[0].id==='auto-brand-new';})()
  && rd('scripts/fetch-events.mjs').includes('mergePendingReview(state.pendingReview, pending, knownIds)'));
t('3 筆 auto 修正版在 curated（人工優先）',
  ['auto-berriz-2997','auto-berriz-cal-6b1f49f07cf2033aa3c8369c','auto-berriz-cal-6b16146202675887c25a5186']
    .every(id => JSON.stringify(curated.events.find(e => e.id === id)) === JSON.stringify(by(id))));
const fetchSrc = rd('scripts/fetch-events.mjs');
t('生成器不再寫 vote_url／通用首頁／每小時宣稱',
  !fetchSrc.includes("vote_url: 'https://www.mubeat.tv/'") && fetchSrc.includes('GENERIC_SOURCE_URLS')
  && fetchSrc.includes('QUARANTINED_IDS') && !fetchSrc.includes('每小时由 GitHub Actions 自动更新'));

// 演示殘骸
t('hero 圖與引用全清', !existsSync(new URL('assets/r04-home-hero.jpg', R))
  && ![idx, rd('sw.js'), rd('assets/r04.css'), rd('assets/ui-v2-coordination.css')].some(s => s.includes('r04-home-hero')));
t('演示/假後端本體已刪',
  ['SCRAPE_POOL','VENUE_GEO','VENUE_SPOTS','GMAPS_KEY','mapFrame','renderVotes','renderFanclubs','renderUGC',
   'qrCodeSvg','page-ugc">','page-vote">','id="postModal"','id="qrModal"','Weverse 公告監控','模擬對方同意','BLACKPINK']
    .every(s => !idx.includes(s)));
t('stars 真 3 團無假欄位', idx.includes("name:'IVE'") && !idx.includes('bio:') && !idx.includes('fanclub:'));
t('localStorage 舊欄位清理在 load 路徑＋寫回',
  idx.includes("const LEGACY = ['votes','fanclubs','freebies','goods','threads','users','reviews','ugc','joinedFanclubs','scrapeCount']")
  && idx.includes("DB_VERSION = '2026-12-21-clean-fake-r2'"));
t('暱稱預設空（舊 No.1 視為空）', !idx.includes('value="No.1"') && rd('assets/cloud-favorites.js').includes("placeholder=\"${esc(t('你的暱稱'))}\"")
  && rd('assets/profile-cloud.js').includes("return {use:'',upload:false}"));
t('票務公告無節點整區隱藏', idx.includes('ui-v2-home-tickets" hidden') && idx.includes('shell.hidden = true'));
t('資料日期顯示 updatedAt、不說最新', idx.includes('id="dataUpdatedAt"') && !idx.includes('已重新整理到最新行程'));
t('收藏舊 id 遷移 3/6（本機＋雲端）', idx.includes('EVENT_ID_MIGRATIONS')
  && rd('assets/cloud-favorites.js').includes('migrateEventId'));
t('SW 快取版本', currentCache(rd('sw.js')));
t('deadlineTzLabel 精確匹配不誤標 ACST', idx.includes("t==='Asia/Shanghai'") && idx.includes(String.raw`\bCST\b`) && !idx.includes('Taipei|CST'));

// 第二輪退回 4 項
t('G1 aespa 四場 FC2次入金已截止翻頁（2026-12-23 圓桌輪）＋一般先行 premium 対象外、無催入金話',
  all.filter(e=>e.star==='aespa').length===4 && all.filter(e=>e.star==='aespa').every(e=>
    e.desc.includes('入金締切已於 2026-12-22 23:59 截止') && e.steps.includes('入金已於 2026-12-22 23:59 截止')
    && e.deadline.includes('入金已於 2026-12-22 23:59 截止') && e.desc.includes('プレミアムチケット対象外')
    && !JSON.stringify(e).includes('請在締切前') && !JSON.stringify(e).includes('不適用與否以官網為準'))
  && founder.events.filter(e=>e.legacy.star==='aespa').every(e=>e.sources.some(x=>x.url.includes('premiumseat'))));
t('G3 ASEA 媒體引述口徑＋無 trot 排名頁入口',
  by('ive-asea-2027-vote').desc.includes('媒體引述組委會公告') && by('ive-asea-2027-vote').official_url===''
  && !idx.includes('vote/trot') && !rd('data/curated-events.json').includes('vote/trot'));
t('G4 NAYEON 12-23 有 ONCE 官方店源、JYP 未直核不明言',
  by('nayeon-mg-tokyo-20270123').steps.includes('12-23 傍晚後以郵件陸續發出')
  && !by('nayeon-mg-tokyo-20270123').steps.includes('JYP 店序號在我的頁面')
  && founder.events.find(e=>e.eventId==='nayeon-mg-tokyo-20270123').sources.some(x=>x.url.includes('store.plusmember.jp')));
t('pendingReview 累積去重：失敗輪留舊、同 id 本輪為準、已 curated/隔離清掉',
  (()=>{const a={id:'auto-a',date:'2027-01-01',title:'a'},b={id:'auto-b',date:'2027-01-02',title:'b'};
    return mergePendingReview([a,b],[],new Set()).length===2
      && mergePendingReview([a],[{...a,title:'a2'}],new Set())[0].title==='a2'
      && mergePendingReview([a,b],[],new Set(['auto-a'])).map(e=>e.id).join()==='auto-b'
      && mergePendingReview([{id:'ive-sg-1223',date:'2026-12-23',title:'x'}],[],new Set()).length===0;})());
// N1 退回：非電視 2 筆不得再掛電視模板（Melon 線上聊天／Netflix 劇集）
t('N1 Melon/Netflix 無電視模板殘句、無斷言句、curated 同步',
  [['ive-melon-wave-0210','線上活動，以 Melon 官方公告為準'],
   ['ive-deathgame-0527','以 Netflix 官方公告為準']].every(([id, line]) =>
    !/电视播出|電視播出|播出时间|播出時間|播出安排|现场观览票|現場觀覽票/.test(JSON.stringify(by(id)))
    && JSON.stringify(by(id).guide) === JSON.stringify({checklist:[line], security:[]})
    && JSON.stringify(by(id).route) === JSON.stringify([line])
    && JSON.stringify(curated.events.find(e => e.id === id)) === JSON.stringify(by(id))));
console.log(`\n${n-f}/${n}`); process.exit(f ? 1 : 0);
