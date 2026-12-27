// 已被船舵轮定稿取代（2026-12-27 晚）：Week 删除、只留 Month。
// 完整断言见 test-calendar-wheel-20261227.mjs；本文件只守取代关系。
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.ok(!html.includes('data-cal-mode'), 'Week/Month 切换已删');
assert.ok(html.includes('cal-month-label'), 'Month 整月');
console.log('calendar-e3 superseded ok');
