// 待核队列 Slack 通知（2026-12-25 北京签售漏报教训）：
// 管线抓到的新条目进 state.pendingReview 后无人知晓 = 静默积压。
// 本脚本在 fetch-events 之后、publish-checked 之前运行：
// 把未通知过的待核条目发到 Slack（SLACK_WEBHOOK_URL，Actions secret），
// 成功后把 id 记进 state.notifiedPendingIds，随双档一起提交。
// 失败/未配置 webhook 只记日志、退出码 0，不阻断发布，下轮重试。
// 首次运行（无 notifiedPendingIds）发的是现有积压清单，之后只发新增。
// 数据源部分失败（state.sources.*.partialErrors，2026-12-27 复核退回项）走同一
// Slack 出口：与待核通知合并发送，无待核时单独发送；按 star|kind|error 去重，
// 同一失败只告警一次，恢复后清除记录、再犯重新告警。绝不静默。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_PATH = path.join(ROOT, 'data', 'state.json');

export function pendingToNotify(state) {
  const pending = Array.isArray(state?.pendingReview) ? state.pendingReview : [];
  const notified = new Set(Array.isArray(state?.notifiedPendingIds) ? state.notifiedPendingIds : []);
  return {
    fresh: pending.filter(e => e && typeof e.id === 'string' && !notified.has(e.id)),
    firstRun: !Array.isArray(state?.notifiedPendingIds),
    total: pending.length,
  };
}

export function partialErrorsOf(state) {
  const out = [];
  for (const [name, r] of Object.entries(state?.sources || {})) {
    for (const pe of Array.isArray(r?.partialErrors) ? r.partialErrors : [])
      if (pe && pe.star && pe.kind) out.push({ source: name, star: pe.star, kind: pe.kind, error: String(pe.error || '') });
    // 整源 failed 同样告警（2026-12-29 fetchIveSite failed 只进 errors、Slack 无声教训）：
    // fetch-events 已镜像进 partialErrors，这里兜底旧 state/漏镜像，按同一 key 去重不双报。
    if (r?.status === 'failed' && !out.some(pe => pe.source === name && pe.kind === 'source-failed'))
      out.push({ source: name, star: name, kind: 'source-failed', error: (Array.isArray(r.errors) ? r.errors.join('; ') : '').slice(0, 240) || 'failed' });
  }
  return out;
}
export const partialKey = (pe) => `${pe.star}|${pe.kind}|${pe.error}`;
export function formatPartialLines(partials) {
  if (!partials.length) return [];
  const lines = partials.slice(0, 10).map(pe => `• [${pe.star}] ${pe.kind}：${pe.error}`);
  if (partials.length > 10) lines.push(`…另有 ${partials.length - 10} 条，见 data/state.json sources`);
  return ['⚠ CHASING 数据源失败/部分失败（其余来源照常，failed 源本轮无候选）：', ...lines];
}

export function formatMessage(fresh, firstRun, total, partials = []) {
  const head = firstRun
    ? `CHASING 待核队列积压 ${total} 条（首次通知，含历史积压），人工核实后写 curated 才上站：`
    : `CHASING 待核队列新增 ${fresh.length} 条（共 ${total} 条待核），人工核实后写 curated 才上站：`;
  const lines = fresh.slice(0, 20).map(e => {
    const poster = Array.isArray(e.tags) && e.tags.includes('海报待读') ? '［海报待读，日期为公告日占位］' : '';
    return `• ${e.star ? `[${e.star}] ` : ''}${e.date || '日期未明'} ${e.title || e.id}${poster}`;
  });
  if (fresh.length > 20) lines.push(`…另有 ${fresh.length - 20} 条，见 data/state.json pendingReview`);
  return [head, ...lines, ...formatPartialLines(partials)].join('\n');
}

async function main() {
  const webhook = process.env.SLACK_WEBHOOK_URL;
  const state = JSON.parse(await readFile(STATE_PATH, 'utf8'));
  const { fresh, firstRun, total } = pendingToNotify(state);
  const partials = partialErrorsOf(state);
  const partialKeys = partials.map(partialKey);
  const notifiedPartial = new Set(Array.isArray(state.notifiedPartialErrorKeys) ? state.notifiedPartialErrorKeys : []);
  const freshPartials = partials.filter(pe => !notifiedPartial.has(partialKey(pe)));
  if (!fresh.length && !freshPartials.length) {
    // 失败已恢复：清掉旧告警记录，再犯时重新告警。
    if (notifiedPartial.size && partialKeys.join('\n') !== [...notifiedPartial].join('\n')) {
      state.notifiedPartialErrorKeys = partialKeys;
      await writeFile(STATE_PATH, JSON.stringify(state, null, 2) + '\n');
    }
    console.log('[notify-pending] 无新增待核、无新数据源部分失败，不通知。');
    return;
  }
  if (!webhook) {
    console.log(`[notify-pending] 有 ${fresh.length} 条未通知待核、${freshPartials.length} 条数据源部分失败，但未配置 SLACK_WEBHOOK_URL secret，跳过（下轮重试）。`);
    return;
  }
  const text = fresh.length
    ? formatMessage(fresh, firstRun, total, freshPartials)
    : formatPartialLines(freshPartials).join('\n');
  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (e) {
    console.log(`[notify-pending] Slack 发送失败（${e.message}），不标记已通知，下轮重试。`);
    return;
  }
  const notified = new Set(Array.isArray(state.notifiedPendingIds) ? state.notifiedPendingIds : []);
  for (const e of fresh) notified.add(e.id);
  // 只保留仍在待核队列里的 id，避免名单无限增长；已核实上站的自动清掉。
  const pendingIds = new Set((state.pendingReview || []).map(e => e.id));
  state.notifiedPendingIds = [...notified].filter(id => pendingIds.has(id));
  state.notifiedPartialErrorKeys = partialKeys;
  await writeFile(STATE_PATH, JSON.stringify(state, null, 2) + '\n');
  console.log(`[notify-pending] 已通知 ${fresh.length} 条待核、${freshPartials.length} 条数据源部分失败到 Slack。`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.log('[notify-pending] 异常跳过：', e.message); });
}
