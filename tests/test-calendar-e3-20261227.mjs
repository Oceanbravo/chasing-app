// 日历 E3 改版（2026-12-27）：抽出 index.html 日历区块 + 纯函数依赖，
// 用最小 DOM stub 真跑 renderCalendar，断言 Week/Month/点日期/空状态/筛选/水印。
import { readFileSync } from 'node:fs';
import assert from 'node:assert';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../assets/layout.css', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

function extract(startMarker, endMarker) {
  const a = html.indexOf(startMarker);
  const b = html.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, `extract ${startMarker}`);
  return html.slice(a, b);
}
function extractFn(name) {
  const a = html.indexOf(`function ${name}(`);
  assert.ok(a >= 0, `fn ${name}`);
  let depth = 0, i = html.indexOf('{', a);
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}' && --depth === 0) return html.slice(a, i + 1);
  }
  throw new Error(name);
}

const els = {};
function makeEl(id) {
  return els[id] ??= {
    id, innerHTML: '', textContent: '', hidden: false,
    attrs: {}, classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    focus() {},
  };
}
const modeBtns = ['week', 'month'].map(m => {
  const el = makeEl('mode-' + m);
  el.attrs['data-cal-mode'] = m;
  el.classList = { _s: new Set(), toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); } };
  return el;
});
globalThis.document = {
  documentElement: { lang: 'zh-Hant' },
  getElementById: makeEl,
  querySelectorAll: sel => sel === '[data-cal-mode]' ? modeBtns : [],
  querySelector: () => null,
};
globalThis.window = globalThis;
globalThis.uiT = (s, vars) => vars ? s.replace('{count}', vars.count) : s;
globalThis.escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
globalThis.displayText = v => v;
globalThis.REMOVED_EVENT_IDS = new Set();
globalThis.parseDeadlineCandidates = () => [null];
globalThis.deadlineTs = () => null;
let filterStar = '';
globalThis.eventMatchesStarFilter = ev => !filterStar || ev.star === filterStar;
globalThis.eventArtistKey = ev => ev.star || '';
globalThis.homeArtistLabel = () => filterStar;
globalThis.ChasingDatabase = { events: [
  { id: 'a', date: '2026-12-29', time: '13:00 KST', star: 'IVE', title: '事前录制一', city: '一山' },
  { id: 'b', date: '2026-12-29', time: '15:00 KST', star: 'IVE', title: '事前录制二', city: '一山' },
  { id: 'c', date: '2026-12-31', time: '未公布', star: 'aespa', title: '跨年舞台', city: '首尔' },
]};

const code = [
  extractFn('parseSafeDate'), extractFn('safeDateSep'), extractFn('shanghaiToday'),
  extractFn('weekdayLabel'), extractFn('fmtDate'), extractFn('fmtDateWeekday'),
  extractFn('eventShortTitle'), extractFn('eventTimeLabel'), extractFn('eventClockMinutes'),
  extractFn('compareEventsForList'),
  extract('/* ---------- 日历（E3 改版', '/* ---------- 举报 ---------- */'),
  'globalThis.__cal = { renderCalendar, setCalMode, selectCalDay, shiftCalendar, calendarToday, getMode: () => calMode };',
].join('\n');
eval(code);
const cal = globalThis.__cal;
let passed = 0;
const ok = (cond, name) => { assert.ok(cond, name); passed++; };

// Week：选 2026-12-29（周二），一周条周一 28 至周日 01-03
cal.selectCalDay('2026-12-29');
ok(els.calBigDay.textContent === 29 || els.calBigDay.textContent === '29', '大日期 29');
ok(els.calWeekStrip.hidden === false && els.calGrid.hidden === true, 'Week 显示一周条');
ok((els.calWeekStrip.innerHTML.match(/cal-week-cell/g) || []).length === 7, '一周条 7 格');
ok(els.calWeekStrip.innerHTML.includes("selectCalDay('2026-12-28')"), '周一 12-28');
ok(els.calWeekStrip.innerHTML.includes("selectCalDay('2027-01-03')"), '周日 01-03 跨月');
ok(els.calWeekStrip.innerHTML.includes('is-sel') && els.calWeekStrip.innerHTML.includes('cal-dot'), '选中蓝底+圆点');
ok(els.calSide.innerHTML.includes('事前录制一') && els.calSide.innerHTML.includes('13:00')
  && els.calSide.innerHTML.includes('<time title="') && els.calSide.innerHTML.includes('（週二）'), '当日事件列真数据+星期title接线');
ok(els.calSide.innerHTML.includes('data-open-detail="a"'), '点事件进详情');
ok(els.calWatermark.hidden === true, '选全部不显示水印');

// 空状态
cal.selectCalDay('2026-12-30');
ok(els.calSide.innerHTML.includes('這一天暫無行程'), '空状态明说无行程');

// 翻周
cal.selectCalDay('2026-12-29'); cal.shiftCalendar(1);
ok(els.calWeekStrip.innerHTML.includes("selectCalDay('2027-01-04')"), '翻到下一周');
cal.shiftCalendar(-1);
ok(els.calWeekStrip.innerHTML.includes("selectCalDay('2026-12-28')"), '翻回上一周');

// Month：月历格 + 点日期
cal.setCalMode('month');
ok(els.calGrid.hidden === false && els.calWeekStrip.hidden === true, 'Month 显示月历格');
ok((els.calGrid.innerHTML.match(/cal-day/g) || []).length >= 31, '12 月 31 格');
ok(modeBtns[1].classList._s.has('is-on') && modeBtns[1].attrs['aria-selected'] === 'true', 'Month 标签选中态');
cal.selectCalDay('2026-12-31');
ok(els.calSide.innerHTML.includes('跨年舞台'), 'Month 点日期出事件列');
cal.shiftCalendar(1);
ok(els.calLabel.textContent.includes('2027') && els.calGrid.innerHTML.includes("selectCalDay('2027-01-31')"), '翻月到 2027-01');

// 艺人筛选 + 水印
filterStar = 'IVE';
cal.setCalMode('week'); cal.selectCalDay('2026-12-31');
ok(els.calSide.innerHTML.includes('這一天暫無行程'), '筛选 IVE 后 aespa 日为空');
ok(els.calWatermark.hidden === false && els.calWatermark.textContent === 'IVE', '单选艺人显示水印');
filterStar = '';

// 回到今天
cal.calendarToday();
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
ok(els.calWeekStrip.innerHTML.includes(`selectCalDay('${today}')`)
  && html.includes('let calCursor = calFromStr(shanghaiToday())'), '回到今天+calCursor初值上海口径');

// 静态契约：Week/Month 英文标签、+ 报料接现有入口、无齿轮、选中色、SW 升版
ok(html.includes('data-cal-mode="week"') && html.includes('>Week<') && html.includes('>Month<'), 'Week/Month 英文标签');
ok(html.includes('cal-tip-btn" data-tip-event=""'), '+ 报料接现有报料入口');
ok(!html.includes('⚙'), '无齿轮按钮');
ok(css.includes('.cal-day.is-sel{background:#567ACE;color:#fff'), '选中蓝底白字');
ok(css.includes('.cal-day.is-today:not(.is-sel){outline:1px solid #567ACE'), '今天蓝细框');
ok(css.includes('white-space:nowrap') && css.includes('#page-calendar .day-event time')
  && css.includes('border-left:3px solid #567ACE!important')
  && css.includes('border-left-color:#8FA8C4!important')
  && css.includes('max-width:42%;overflow:hidden;text-overflow:ellipsis')
  && css.includes('#page-calendar .day-event b{min-width:0}'), '时间列不换行+蓝左框!important压过减线规则+长标签省略');
ok(/chasing-v54/.test(sw), 'SW 缓存升 v54');

console.log(`test-calendar-e3-20261227: ${passed} passed`);
