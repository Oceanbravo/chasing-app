// Berriz 三家接源（2026-12-27）：i-dle/KiiiKiii/IU 配置、groups 记录、待核通知 star 前缀。
import { readFileSync } from 'node:fs';
import { formatMessage, partialErrorsOf, formatPartialLines } from '../scripts/notify-pending.mjs';
import { collectSource, fetchBerrizNotices, fetchBerrizCalendar } from '../scripts/fetch-events.mjs';
let n = 0, f = 0;
const t = (name, ok) => { n++; if (!ok) { f++; console.log('FAIL', name); } };
const src = readFileSync(new URL('../scripts/fetch-events.mjs', import.meta.url), 'utf8');
t('团配置四席', src.includes("{ star: 'IVE', id: 7, slug: 'IVE' }")
  && src.includes("{ star: 'i-dle', id: 17, slug: 'i-dle', calendar: false }")
  && src.includes("{ star: 'KiiiKiii', id: 2, slug: 'kiiikiii' }")
  && src.includes("{ star: 'IU', id: 5, slug: 'iu', calendarTypes: ['CONCERT', 'FANSIGN', 'EVENT'] }"));
t('GENERIC 含三家 URL', src.includes('BERRIZ_GROUPS.flatMap'));
t('候选 id 格式不变', src.includes('auto-berriz-${n.communityNoticeId}') && src.includes('auto-berriz-cal-${e.id}'));
t('按团隔离失败', src.includes('failures.length === BERRIZ_GROUPS.length'));
const groups = JSON.parse(readFileSync(new URL('../data/groups.json', import.meta.url), 'utf8')).groups;
const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
t('groups 四团', ['ive', 'i-dle', 'kiiikiii', 'iu'].every((id) => byId[id]));
t('i-dle 五成员', byId['i-dle'].members.length === 5 && byId['i-dle'].members[0].name === '美延');
t('KiiiKiii 五成员', byId.kiiikiii.members.length === 5 && byId.kiiikiii.members[0].name === 'Leesol');
t('IU 单人', byId.iu.members.length === 1);
t('Berriz 链接', byId['i-dle'].links.berriz === 'https://berriz.in/en/i-dle'
  && byId.kiiikiii.links.berriz === 'https://berriz.in/en/kiiikiii'
  && byId.iu.links.berriz === 'https://berriz.in/en/iu');
const msg = formatMessage([{ id: 'x', star: 'IU', date: '2027-01-16', title: 'Bangkok', tags: [] }], false, 1);
t('Slack 待核带 star 前缀', msg.includes('[IU] 2027-01-16 Bangkok'));
// 部分失败不静默（2026-12-27 复核退回项）：单团/详情/单月失败记 partialErrors，
// 其他团候选不受影响、整批不作废；四团全失败仍走 warn 作废路径。
const realFetch = globalThis.fetch;
const jsonRes = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });
const notice = (id, title) => ({ communityNoticeId: id, title, reservedAt: new Date().toISOString() });
try {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/community/5/notices')) return jsonRes({}, false, 500); // IU 整团失败
    if (u.endsWith('/community/7/notices')) return jsonRes({ data: { contents: [notice(9001, 'IVE CONCERT 2027-02-01')] } });
    if (u.endsWith('/community/17/notices')) return jsonRes({ data: { contents: [notice(9002, 'i-dle FAN MEETING 2027-02-02')] } });
    if (u.includes('/community/17/notices/9002')) return jsonRes({}, false, 503); // 详情失败
    if (u.endsWith('/community/2/notices')) return jsonRes({ data: { contents: [] } });
    if (u.includes('/community/7/notices/9001')) return jsonRes({ data: { communityNotice: { body: '<p>2027-02-01 concert</p>' } } });
    throw new Error('unexpected ' + u);
  };
  const r1 = await collectSource(fetchBerrizNotices);
  t('单团失败记 partialErrors', r1.entry.partialErrors.some(pe => pe.star === 'IU' && pe.kind === '公告'));
  t('详情失败记 partialErrors', r1.entry.partialErrors.some(pe => pe.star === 'i-dle' && pe.kind === '公告' && pe.error.includes('9002')));
  t('其他团候选不受影响', r1.items.some(e => e.star === 'IVE') && r1.items.some(e => e.star === 'i-dle'));
  t('部分失败整批不作废(errors 空)', r1.entry.errors.length === 0);

  let iuCalCalls = 0;
  const future = new Date(Date.now() + 10 * 86400000).toISOString();
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('communityId=5')) { iuCalCalls++; if (iuCalCalls === 1) return jsonRes({}, false, 500); return jsonRes({ data: [] }); }
    if (u.includes('communityId=7')) return jsonRes({ data: [{ id: 'cal1', title: 'IVE CONCERT', type: 'CONCERT', startDate: future, isAllDay: true, visibility: { publishAt: new Date().toISOString() } }] });
    return jsonRes({ data: [] });
  };
  const r2 = await collectSource(fetchBerrizCalendar);
  t('单月日历失败记 partialErrors', r2.entry.partialErrors.some(pe => pe.star === 'IU' && pe.kind === '日历'));
  t('日历其他团候选不受影响', r2.items.some(e => e.star === 'IVE') && r2.entry.errors.length === 0);

  globalThis.fetch = async () => jsonRes({}, false, 500);
  const r3 = await collectSource(fetchBerrizNotices);
  t('四团全失败走 warn 作废', r3.entry.errors.length > 0 && r3.items.length === 0 && r3.entry.partialErrors.length === 4);
} finally { globalThis.fetch = realFetch; }
const peState = { sources: { fetchBerrizNotices: { status: 'partial', partialErrors: [{ star: 'IU', kind: '公告', error: 'HTTP 500' }] } } };
t('notify 读 partialErrors', partialErrorsOf(peState).length === 1);
t('Slack 部分失败行', formatPartialLines(partialErrorsOf(peState)).join('\n').includes('[IU] 公告：HTTP 500'));
t('待核消息合并部分失败', formatMessage([{ id: 'x', star: 'IVE', date: '2027-02-01', title: 'C', tags: [] }], false, 1, partialErrorsOf(peState)).includes('数据源部分失败'));
console.log(`${n - f}/${n} PASS`);
process.exit(f ? 1 : 0);
