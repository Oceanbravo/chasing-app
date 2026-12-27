// Berriz 三家接源（2026-12-27）：i-dle/KiiiKiii/IU 配置、groups 记录、待核通知 star 前缀。
import { readFileSync } from 'node:fs';
import { formatMessage } from '../scripts/notify-pending.mjs';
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
console.log(`${n - f}/${n} PASS`);
process.exit(f ? 1 : 0);
