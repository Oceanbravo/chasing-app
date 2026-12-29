// 日历船舵轮（2026-12-27 定稿）：Month 整月/艺人多选/跨月/.ics/Week 已删/901 船舵
import {currentCache} from './support/snapshot.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../assets/layout.css', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
let n = 0; const t = (name, cond) => { assert.ok(cond, name); n++; };

t('Week 已删', !html.includes('data-cal-mode') && !html.includes('calWeekStrip') && !html.includes('setCalMode'));
t('Month 标签+ics 按钮', html.includes('cal-month-label') && html.includes('downloadCalIcs()'));
t('日历内报料+已去掉', !/cal-tip-btn/.test(html));
t('报料保留其他入口', (html.match(/data-tip-event/g) || []).length >= 2);
t('901 注释', html.includes('901 编码 = 9 个内齿'));
t('9 齿规格', html.includes('i<9') && html.includes('x="47.2" y="19.6" width="5.6" height="7"'));
t('星号非五角星', html.includes('calWheelSvg') && !html.includes('M50 45.2'));
t('色带根治透明无模糊', !css.includes('rgba(20,27,38,.05)') && !css.includes('rgba(244,241,234,.55)') && (css.match(/backdrop-filter:none/g)||[]).length>=4);
t('板块微色差', css.includes('rgba(35,51,77,.55)') && css.includes('rgba(86,122,206,.07)'));
t('选中方块滑动', css.includes('.cal-sel-hl') && css.includes('#567ACE') && css.includes('.34s'));
t('按住放大', css.includes('.cal-wheel.is-pressing{transform:scale(1.4)'));
t('SW 快取版本', currentCache(sw));
t('Kpop水印规则代码', html.includes("calArtists.length===1?calArtists[0]:'Kpop'"));
t('死CSS已清', !css.includes('.cal-mode-switch') && !css.includes('.cal-tip-btn') && !css.includes('#calWeekStrip'));
t('未选默认全选提示', html.includes('cal-artist-hint') && html.includes('未選預設全選'));
t('hl持久节点代码', html.includes('calSelHlEl') && !html.includes("gridHtml='<div class=\"cal-sel-hl\""));
t('翻月转舵', html.includes('animateCalWheel(diff)'));

// 纯函数真跑：抽日历区块
const a = html.indexOf('/* ---------- 日历（船舵轮定稿');
const b = html.indexOf('/* ---------- 举报', a);
assert.ok(a >= 0 && b > a);
const els = {};
let created = 0;
const makeNode = () => ({ innerHTML: '', textContent: '', hidden: false, dataset: {}, style: {}, children: [],
  classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {},
  querySelector: () => null, querySelectorAll: () => [], _h: {}, addEventListener(ev,fn) { (this._h[ev] ??= []).push(fn); },
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
  removeChild(c) { this.children = this.children.filter(x => x !== c); c.parentNode = null; return c; } });
const makeEl = id => els[id] ??= Object.assign(makeNode(), { id });
globalThis.document = { documentElement: { lang: 'zh-Hant', getAttribute: () => 'dark' },
  getElementById: makeEl, createElement: () => { created++; return makeNode(); }, querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = globalThis;
globalThis.localStorage = { _v: {}, getItem(k) { return this._v[k] ?? null; }, setItem(k, v) { this._v[k] = v; } };
globalThis.uiT = (s, vars) => vars ? s.replace('{count}', vars.count) : s;
globalThis.escapeHtml = s => String(s ?? '');
globalThis.displayText = v => v;
globalThis.REMOVED_EVENT_IDS = new Set();
globalThis.parseDeadlineCandidates = () => [null];
globalThis.deadlineTs = () => null;
globalThis.shanghaiToday = () => '2026-12-27';
globalThis.parseSafeDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
globalThis.safeDateSep = s => s;
globalThis.fmtDateWeekday = s => s;
globalThis.eventTimeLabel = ev => ev.time || '';
globalThis.eventShortTitle = ev => ev.shortTitle || ev.title;
globalThis.compareEventsForList = () => 0;
globalThis.eventArtistKey = ev => ev.star || '';
globalThis.ARTIST_WHITELIST = ['IVE','i-dle','KiiiKiii','IU','aespa','NAYEON']; // CAL_ARTISTS 复用全站白名单
globalThis.toast = () => {};
globalThis.requestAnimationFrame = fn => fn(performance.now() + 1000);
globalThis.ChasingDatabase = { events: [
  { id: 'e1', star: 'IVE', shortTitle: '事前录制', date: '2026-12-29', time: '13:00', location: '一山 MBC', city: '高阳', timezone: 'Asia/Seoul', desc: 'd' },
  { id: 'e2', star: 'IU', shortTitle: '悉尼场', date: '2027-02-27', time: '19:30', location: 'Engie Stadium', city: '悉尼', timezone: 'Australia/Sydney' },
  { id: 'e3', star: 'aespa', shortTitle: '东京场', date: '2027-01-15', time: '', location: '东京巨蛋', city: '东京', timezone: 'Asia/Tokyo' },
]};
eval(html.slice(a, b) + ';globalThis.__cal={renderCalendar,toggleCalArtist,selectCalDay,calWheelStep,buildCalIcs,get calArtists(){return calArtists}}');
const {renderCalendar,toggleCalArtist,selectCalDay,calWheelStep,buildCalIcs}=globalThis.__cal;

renderCalendar();
t('未选水印 Kpop', els.calWatermark.textContent==='Kpop' && els.calWatermark.hidden===false);
const hl1 = els.calGrid.children.find(c => c.id === 'calSelHl');
t('hl节点已挂载', !!hl1);
renderCalendar(); selectCalDay('2026-12-29'); calWheelStep(3); calWheelStep(-3); // 含跨月重建
const hl2 = els.calGrid.children.find(c => c.id === 'calSelHl');
t('hl跨render/跨月同节点持久', hl1 === hl2 && created === 1);
selectCalDay('2026-12-27');
t('英文星期年月', els.calWeekday.textContent === 'Sunday' && els.calLabel.textContent === 'December 2026');
t('整月格 MON 表头', els.calGrid.innerHTML.includes('MON') && els.calGrid.innerHTML.includes('SUN'));
t('艺人行六团', ['IVE','i-dle','KiiiKiii','IU','aespa','NAYEON'].every(x => els.calArtistRow.innerHTML.includes(x)));
t('船舵渲染', els.calWheel.innerHTML.includes('<svg'));
t('船舵在截止条右侧', html.indexOf('id="calGrid"')<html.indexOf('cal-deadline-row') && html.indexOf('id="calDeadline"')<html.indexOf('id="calWheel"') && html.indexOf('id="calWheel"')<html.indexOf('id="calSide"'));
t('船舵不在大日期行', !html.slice(html.indexOf('cal-bigdate'),html.indexOf('cal-nav-e3')).includes('calWheel'));
t('船舵放大92px', css.includes('.cal-wheel{width:92px;height:92px') && html.includes('width="92" height="92"'));
t('截止区不被遮', css.includes('padding-right:calc(100%/7 + 52px)'));
t('舵心对齐26号SAT列', css.includes('left:calc(100% * 5.5 / 7)') && css.includes('transform:translate(-50%,-50%)'));
t('船舵不在事件板块底部', !/calSide[\s\S]{0,200}cal-wheel-wrap/.test(html.slice(html.indexOf("document.getElementById('calSide')"))));
t('真角度拖动1:1跟手', html.includes('Math.atan2(e.clientY-cy,e.clientX-cx)') && html.includes('calWheelRot=drag.startRot+drag.total') && html.includes('Math.trunc(drag.total/40)'));
t('松手吸附+角速度惯性', html.includes('Math.round(target/40)') && html.includes('vel*220'));
t('点按左右半边', html.includes('e.clientX>=d.cx?1:-1'));
toggleCalArtist('IVE');
t('单选水印艺人名', els.calWatermark.textContent==='IVE' && els.calWatermark.hidden===false);
toggleCalArtist('IU');
t('多选水印 Kpop', els.calWatermark.textContent==='Kpop' && els.calWatermark.hidden===false);
toggleCalArtist('IU');
t('多选持久化', JSON.parse(localStorage._v['chasing-cal-artists']).includes('IVE'));
selectCalDay('2026-12-29');
t('选中日事件列 IVE', els.calSide.innerHTML.includes('事前录制'));
t('英文 Tuesday', els.calWeekday.textContent === 'Tuesday');
calWheelStep(3); // 12-29 -> 2027-01-01 跨月
t('跨月跳下月', els.calLabel.textContent === 'January 2027' && els.calBigDay.textContent === 1);
calWheelStep(-3);
t('回上月', els.calLabel.textContent === 'December 2026');
const ics = buildCalIcs(ChasingDatabase.events, '2026-12-27');
t('ics 含三场', (ics.match(/BEGIN:VEVENT/g) || []).length === 3);
t('ics 首尔时区转 UTC', ics.includes('DTSTART:20261229T040000Z'));
t('ics 悉尼时区转 UTC', ics.includes('DTSTART:20270227T083000Z'));
t('ics 无时间全天', ics.includes('DTSTART;VALUE=DATE:20270115'));
toggleCalArtist('IVE'); // 取消 -> 全选
t('取消后默认全选', globalThis.__cal.calArtists.length === 0);
t('取消后水印回 Kpop', els.calWatermark.textContent==='Kpop' && els.calWatermark.hidden===false);
// 真模拟船舵手势：连续拖动多格 + 点按右半边
const wh=els.calWheel._h;
t('船舵手势已绑定', !!(wh.pointerdown && wh.pointermove && wh.pointerup));
els.calWheel.getBoundingClientRect=()=>({left:0,top:0,width:92,height:92});
const fire=(ev,x,y)=>wh[ev].forEach(fn=>fn({clientX:x,clientY:y,pointerId:1}));
const pt=deg=>{const a=deg*Math.PI/180;return [46+40*Math.cos(a),46+40*Math.sin(a)];};
const dayBefore=els.calBigDay.textContent+' '+els.calLabel.textContent;
fire('pointerdown',...pt(0));
fire('pointermove',...pt(30)); // 未满40°日期不变、舵已跟转
t('未满40度日期不变', (els.calBigDay.textContent+' '+els.calLabel.textContent)===dayBefore);
t('舵1:1跟手转30度', els.calWheel.innerHTML.includes('rotate(30'));
fire('pointermove',...pt(85)); // 累计85°=满2格
const dayDrag=els.calBigDay.textContent+' '+els.calLabel.textContent;
t('转满40度实时变日期', dayDrag!==dayBefore);
fire('pointerup',...pt(85)); // 松手吸附到80°整格
const dayBeforeTap=els.calBigDay.textContent+' '+els.calLabel.textContent;
fire('pointerdown',60,46); fire('pointerup',60,46);
t('点按右半边转一格', (els.calBigDay.textContent+' '+els.calLabel.textContent)!==dayBeforeTap);
console.log(`calendar-wheel ${n}/${n} ok`);
