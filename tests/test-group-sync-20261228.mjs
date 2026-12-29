// 全站团体筛选同步（2026-12-28）：白名单六组 IVE/i-dle/KiiiKiii/IU/aespa/NAYEON，
// TWICE 团体移除、FanHub 成员行删「只看團體」。逐处守：首页/活动/搜索/侧栏(visibleStars)、
// 日历(CAL_ARTISTS)、FanHub 筛选(fan-spots)、发帖选团体(fanhub-submit)、关注(profile-cloud)、目录(catalog)。
import {currentCache} from './support/snapshot.mjs';
import fs from 'node:fs';
const rd = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name); };
const SIX = ['IVE', 'i-dle', 'KiiiKiii', 'IU', 'aespa', 'NAYEON'];
const idx = rd('index.html'), fan = rd('assets/fan-spots.js'), sub = rd('assets/fanhub-submit.js'),
  pc = rd('assets/profile-cloud.js'), cat = rd('assets/catalog.mjs'), lang = rd('assets/ui-v2-language.js'), sw = rd('sw.js');

// 首页/活动/搜索/侧栏共用 visibleStars 白名单
t('ARTIST_WHITELIST 六组同序', idx.includes(`const ARTIST_WHITELIST = ['IVE','i-dle','KiiiKiii','IU','aespa','NAYEON'];`));
t('visibleStars 只回白名单', /function visibleStars\(\)\{\s*return ARTIST_WHITELIST\.map/.test(idx));
t('stars 硬编码六组', SIX.every(n => idx.includes(`name:'${n}'`)));
t('日历 CAL_ARTISTS 复用白名单', idx.includes('const CAL_ARTISTS = [...ARTIST_WHITELIST];'));
// FanHub 筛选
const fanKeys = [...fan.match(/const FAN_GROUP_MEMBERS=\{([^}]*)\}/)[1].matchAll(/(?:'([^']+)'|(\w+)):/g)].map(m => m[1] || m[2]);
t('FanHub 团体行六组同序', JSON.stringify(fanKeys) === JSON.stringify(SIX));
t('FanHub 删只看團體', !fan.includes('只看團體') && !fan.includes('__group'));
t('语言包删只看團體死条目', !lang.includes('"只看團體"'));
// 发帖选团体
const subKeys = [...sub.match(/const FAN_GROUPS=\{([^}]*)\}/)[1].matchAll(/(?:'([^']+)'|(\w+)):/g)].map(m => m[1] || m[2]);
t('发帖选团体六组同序', JSON.stringify(subKeys) === JSON.stringify(SIX));
// 成员名单齐（solo 为空）
t('i-dle/KiiiKiii 成员已补', fan.includes("'i-dle':['美延','Minnie','小娟','雨琦','舒華']") && fan.includes("KiiiKiii:['Leesol','Sui','Jiyu','Haum','Kya']"));
// 关注
t('关注 PC_ARTISTS 六组', pc.includes("[{id:'ive',name:'IVE'},{id:'i-dle',name:'i-dle'},{id:'kiiikiii',name:'KiiiKiii'},{id:'iu',name:'IU'},{id:'aespa',name:'aespa'},{id:'nayeon',name:'NAYEON'}]"));
// 目录 followable
t('catalog followable 六组', cat.includes("['ive','i-dle','kiiikiii','iu','aespa','nayeon']"));
// TWICE 只剩数据映射/来源注释，不进筛选名单
t('筛选名单无 TWICE', ![fan, sub, pc, cat].some(s => /TWICE/.test(s)));
t('FanHub 成员行改成員', fan.includes("t('成員')") && !fan.includes('全部成員'));
t('语言包成員条目', lang.includes('"成員":["成员", "Members", "멤버"]') && !lang.includes('全部成員'));
t('SW 快取版本', currentCache(sw));
console.log(`\n${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
