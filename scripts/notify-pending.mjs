// No shared, durable delivery store is authorised. The CLI reports HOLD and
// never posts. Only the isolated tests supply a store and a mock transport.
// The data pair is a projection of confirmed receipts, not the delivery lock.
import { createHash } from 'node:crypto';
import { publish } from './publish-events.mjs';
import { checkQueueForGit } from './pipeline-integrity.mjs';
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
  const failed = partials.some(pe => pe.kind === 'source-failed');
  const header = failed ? '⚠ CHASING 数据源失败/部分失败（其余来源照常，failed 源本轮无候选）：'
    : '⚠ CHASING 数据源部分失败（其余团候选照常，整批未作废）：';
  return [header, ...lines];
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

// Hash a single logical revision. Do not key on queue order, run ID, clock,
// webhook, localised copy or other members of the same collection batch.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}
export function deliveryId(kind, row) {
  return createHash('sha256').update(JSON.stringify(['chasing-review-v1', kind, canonical(row)])).digest('hex');
}

// A claim must be durable and exclusive BEFORE invoking the transport.
// A missing acknowledgement (including process death) leaves the claim in
// place indefinitely. No timer, HTTP status or new runner may clear it.
async function deliver(item, adapter) {
  const key = deliveryId(item.kind, item.row);
  try {
    const prior = await adapter.claim(key);
    if (prior === 'confirmed') return true;
    if (prior === 'claimed') {
      const signal = AbortSignal.timeout(15000);
      const timeout = new Promise(resolve => signal.addEventListener('abort', () => resolve('unknown'), { once: true }));
      const result = await Promise.race([adapter.send({ key, text: item.text, signal }), timeout]);
      if (!signal.aborted && result === 'confirmed' && await adapter.confirm(key) === true) return true;
    }
  } catch {
    // Never log a URL, token, provider response, row or transport error.
  }
  console.warn('::warning::DELIVERY_UNKNOWN review required ' + key);
  return false;
}

export async function notify(state, adapter) {
  const { fresh, firstRun, total } = pendingToNotify(state);
  const partials = partialErrorsOf(state);
  const old = new Set(state.notifiedPartialErrorKeys || []);
  // The existing projection omits source. A key collision cannot be
  // acknowledged safely without a schema decision.
  const groups = new Map();
  for (const row of partials) {
    const key = partialKey(row);
    if (groups.has(key)) groups.set(key, null);
    else groups.set(key, row);
  }
  if ([...groups.values()].includes(null)) console.warn('::warning::DELIVERY_HOLD ambiguous partial key');
  const newErrors = [...groups.values()].filter(pe => pe && !old.has(partialKey(pe)));
  const pending = new Set(state.notifiedPendingIds || []);
  const current = new Set(partials.map(partialKey));
  const confirmed = new Set([...old].filter(key => current.has(key)));
  let changed = confirmed.size !== old.size;
  if (fresh.length || newErrors.length) {
    if (typeof adapter?.claim !== 'function' || typeof adapter?.confirm !== 'function' ||
        typeof adapter?.send !== 'function') {
      console.warn('::warning::DELIVERY_HOLD no approved store. Pending=' + fresh.length + ' errors=' + newErrors.length);
    } else {
      for (const row of fresh) {
        if (await deliver({ kind: 'pending', row, text: formatMessage([row], firstRun, total) }, adapter)) {
          pending.add(row.id);
          changed = true;
        }
      }
      for (const row of newErrors) {
        if (await deliver({ kind: 'partial', row, text: formatPartialLines([row]).join('\n') }, adapter)) {
          confirmed.add(partialKey(row));
          changed = true;
        }
      }
    }
  }
  if (!changed) return false;
  if (pending.size) state.notifiedPendingIds = [...pending].filter(id => state.pendingReview?.some(e => e.id === id));
  state.notifiedPartialErrorKeys = [...confirmed];
  return true;
}

export async function processQueue(collected, adapter) {
  if (!collected || !Number.isFinite(Date.parse(collected))) throw Error('MISSING_COLLECTION_RECEIPT');
  await publish(path.join(ROOT, 'data', 'events.json'), STATE_PATH, async (events, state) => {
    if (Date.parse(collected) < Date.parse(events.updatedAt)) throw Error('STALE_COLLECTION');
    checkQueueForGit(state.pendingReview ?? []);
    if (!await notify(state, adapter)) return events;
    return { ...events, updatedAt: collected, autoFetchedAt: collected };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // This workflow has no durable receipt backend. Check the locked pair
  // without advancing the collection clock or attempting a network delivery.
  publish(path.join(ROOT,'data','events.json'),STATE_PATH,async (events,state)=>{
    checkQueueForGit(state.pendingReview ?? []);
    await notify(structuredClone(state));
    return events;
  }).catch(e => {
    console.error('[notify-pending] STOP', e.code || e.message);
    process.exitCode = 1;
  });
}
