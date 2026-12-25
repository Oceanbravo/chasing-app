// 待核通知 + 海报公告候选（2026-12-25 北京签售漏报修复）
import { readFileSync } from 'node:fs';
import { pendingToNotify, formatMessage } from '../scripts/notify-pending.mjs';

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'ok' : 'FAIL'} - ${name}`); };

const state = {
  pendingReview: [
    { id: 'a', date: '2027-01-23', title: '北京签售', tags: ['签售会'] },
    { id: 'b', date: '2026-12-25', title: '海报公告', tags: ['海报待读'] },
    { id: 'c', date: '2027-02-01', title: '已通知过的', tags: [] },
  ],
  notifiedPendingIds: ['c'],
};
const r = pendingToNotify(state);
t('只挑未通知的', r.fresh.map(e => e.id).join() === 'a,b' && !r.firstRun && r.total === 3);

const first = pendingToNotify({ pendingReview: state.pendingReview });
t('首次运行全量积压', first.fresh.length === 3 && first.firstRun);

t('空队列不通知', pendingToNotify({ pendingReview: [], notifiedPendingIds: [] }).fresh.length === 0);
t('坏 state 不崩', pendingToNotify(null).fresh.length === 0);

const msg = formatMessage(r.fresh, false, 3);
t('消息含新增数与标题', msg.includes('新增 2 条') && msg.includes('北京签售'));
t('海报条目标注占位日期', msg.includes('海报待读，日期为公告日占位'));
t('首次消息写积压', formatMessage(first.fresh, true, 3).includes('积压 3 条'));

const many = Array.from({ length: 25 }, (_, i) => ({ id: 'x' + i, date: '2027-01-01', title: 't' + i, tags: [] }));
t('超过 20 条截断并说明', formatMessage(many, false, 25).includes('另有 5 条'));

const fetchSrc = readFileSync(new URL('../scripts/fetch-events.mjs', import.meta.url), 'utf8');
t('海报公告生成待核候选而非跳过', fetchSrc.includes("extraTags: ['海报待读']") && fetchSrc.includes('/<img[\\s>]/i.test(bodyHtml)'));
t('无图无日期仍跳过', fetchSrc.includes('if (!/<img[\\s>]/i.test(bodyHtml)) continue;'));

const wf = readFileSync(new URL('../.github/workflows/update-events.yml', import.meta.url), 'utf8');
t('workflow 在提交前跑通知', wf.indexOf('notify-pending.mjs') > wf.indexOf('fetch-events.mjs')
  && wf.indexOf('notify-pending.mjs') < wf.indexOf('publish-checked.sh'));
t('webhook 走 secret 不写死', wf.includes('SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}'));

const curated = JSON.parse(readFileSync(new URL('../data/curated-events.json', import.meta.url), 'utf8'));
const bj = curated.events.find(e => e.id === 'ive-fansign-yizhiyu-beijing-0123');
t('北京签售已进 curated', !!bj && bj.date === '2027-01-23' && bj.city === '北京');
t('北京节点齐全', bj.nodes.length === 3 && bj.nodes[0].end === '2027-01-01 16:00');
t('REI 不参与写明', bj.desc.includes('REI 不參與線下簽名'));
t('价格未核不编', !bj.price);

const st = JSON.parse(readFileSync(new URL('../data/state.json', import.meta.url), 'utf8'));
t('已核实的北京待核已清', !st.pendingReview.some(e => e.id === 'auto-berriz-cal-6b2c7546f4f3b6eb341a2323'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
