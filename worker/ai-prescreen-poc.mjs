// CHASING Workers AI POC — 管线候选预筛分类 + 翻译草稿
// 状态：POC，未部署、未合并 main，等 Founder 批准。
//
// 设计铁律：
// 1. 只产出「建议」，永不自动上站；候选仍进待核 + Slack 人工确认。
// 2. 只用 Workers Free 免费额度（10,000 Neurons/天，00:00 UTC 重置）。
//    Free 超额时 Cloudflare 直接报错、不扣费；本代码捕获一切 AI 错误并
//    降级为 fallback 标记进待核，绝不重试（重试只会再烧额度），绝不升 Paid。
// 3. 接口必须带 Bearer token（env.AI_POC_TOKEN），未配置 token 时 fail closed，
//    防止公开端点被刷爆免费额度。
// 4. 输入长度/批量/max_tokens 全部封顶，单请求 Neurons 估算有软上限守卫。

export const MODEL = '@cf/meta/llama-3.2-3b-instruct';
// 官方 Neurons 价（2026-12-23 定价页）：4625 / M input tokens，30475 / M output tokens。
const NEURONS_PER_M_INPUT = 4625;
const NEURONS_PER_M_OUTPUT = 30475;

export const WHITELIST = ['IVE', 'i-dle', 'KiiiKiii', 'IU', 'aespa', 'NAYEON'];
export const CATEGORIES = [
  'concert', 'fanmeeting', 'fansign', 'ticketing', 'broadcast',
  'popup', 'merch', 'notice', 'other', 'not_event',
];

const MAX_TITLE_CHARS = 300;
const MAX_BODY_CHARS = 1500;
const MAX_BATCH = 20;
const MAX_TRANSLATE_CHARS = 2000;
const DEFAULT_DAILY_SOFT_CAP = 8000; // 留 2000 余量给同账号其他用途

// ---- Neurons 估算（粗估：中日韩约 1 字 1 token，其余约 4 字 1 token）----
export function estimateTokens(text) {
  let tokens = 0;
  for (const ch of String(text ?? '')) {
    tokens += ch.codePointAt(0) > 0x2e7f ? 1 : 0.25;
  }
  return Math.ceil(tokens);
}
export function estimateNeurons(inputText, maxOutputTokens) {
  return Math.ceil(
    (estimateTokens(inputText) * NEURONS_PER_M_INPUT) / 1e6 +
    (maxOutputTokens * NEURONS_PER_M_OUTPUT) / 1e6,
  );
}

// ---- 每日软上限守卫（isolate 内存计数；多 isolate 下只是近似，
// 真正的硬上限是 Cloudflare Free 的 10,000/天，超额报错不扣费）----
let budgetDay = '';
let budgetUsed = 0;
export function budgetCheck(estimated, env = {}, now = new Date()) {
  const cap = Math.min(Number(env.AI_DAILY_SOFT_CAP) || DEFAULT_DAILY_SOFT_CAP, DEFAULT_DAILY_SOFT_CAP); // env 写错也不能突破 8000
  const day = now.toISOString().slice(0, 10); // UTC 日，与官方重置对齐
  if (day !== budgetDay) { budgetDay = day; budgetUsed = 0; }
  if (budgetUsed + estimated > cap) {
    return { ok: false, used: budgetUsed, cap, estimated };
  }
  budgetUsed += estimated;
  return { ok: true, used: budgetUsed, cap, estimated };
}
export function _resetBudgetForTests() { budgetDay = ''; budgetUsed = 0; }

// ---- 规则预筛（零额度）：明显非活动直接判，省 AI 调用 ----
const EVENT_HINTS = /concert|fan ?meeting|fan-?con|fansign|ticket|tour|live|showcase|popup|pop-up|공연|콘서트|팬미팅|팬사인|티켓|ライブ|コンサート|ファンミ|チケット|演唱会|見面會|见面会|簽售|签售|售票|抽選|抽选/i;
const NOISE_HINTS = /birthday|生日|생일|誕生日|anniversary|debut anniversary|mv teaser|concept photo|track ?list|album release|comeback|回歸|回归|カムバック/i;

export function rulePrescreen(candidate) {
  const text = `${String(candidate?.title ?? '').slice(0, MAX_TITLE_CHARS)} ${String(candidate?.body ?? '').slice(0, MAX_BODY_CHARS)}`;
  const artist = WHITELIST.find((a) =>
    new RegExp(`(^|[^a-z])${a.replace('-', '\\-')}([^a-z]|$)`, 'i').test(text)) ?? null;
  if (NOISE_HINTS.test(text) && !EVENT_HINTS.test(text)) {
    return { is_event: false, artist, category: 'not_event', confidence: 0.7, source: 'rule' };
  }
  if (EVENT_HINTS.test(text)) {
    return { is_event: true, artist, category: 'other', confidence: 0.5, source: 'rule' };
  }
  return null; // 规则判不了，交给 AI
}

// ---- AI 分类：严格 JSON + schema 校验，校验不过一律降级 ----
export function buildClassifyPrompt(candidates) {
  const list = candidates.map((c, i) =>
    `${i}. title: ${String(c.title ?? '').slice(0, MAX_TITLE_CHARS)}\n   body: ${String(c.body ?? '').slice(0, MAX_BODY_CHARS)}`,
  ).join('\n');
  return [
    'You classify K-pop announcement candidates for an offline-events guide.',
    `Whitelist artists: ${WHITELIST.join(', ')} (member solo activities count as their group; NAYEON is solo).`,
    `Categories: ${CATEGORIES.join(', ')}.`,
    'Reply with ONLY a JSON array, one object per candidate, no markdown:',
    '[{"index":0,"is_event":true,"artist":"IVE"|null,"category":"concert","confidence":0.0-1.0}]',
    'is_event means an offline event fans can attend or a ticketing step for one.',
    'Album releases, MVs, birthdays, greetings are not_event.',
    '',
    list,
  ].join('\n');
}

export function parseClassifyOutput(raw, count) {
  let text = typeof raw === 'string' ? raw : (raw?.response ?? '');
  text = String(text).replace(/```(?:json)?/gi, '').trim();
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  let arr;
  try { arr = JSON.parse(text.slice(start, end + 1)); } catch { return null; }
  if (!Array.isArray(arr)) return null;
  const out = new Array(count).fill(null);
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const i = Number(item.index);
    if (!Number.isInteger(i) || i < 0 || i >= count) continue;
    out[i] = {
      is_event: item.is_event === true,
      artist: WHITELIST.includes(item.artist) ? item.artist : null,
      category: CATEGORIES.includes(item.category) ? item.category : 'other',
      confidence: Math.min(1, Math.max(0, Number(item.confidence) || 0)),
      source: 'workers-ai',
    };
  }
  return out.some(Boolean) ? out : null;
}

async function runAI(env, prompt, maxTokens) {
  if (!env?.AI?.run) throw new Error('AI binding missing');
  const budget = budgetCheck(estimateNeurons(prompt, maxTokens), env);
  if (!budget.ok) {
    const err = new Error('daily soft cap reached');
    err.code = 'SOFT_CAP';
    throw err;
  }
  // 不重试：失败即降级。Free 超额（error 3036）也走这里，不扣费。
  return env.AI.run(MODEL, {
    messages: [{ role: 'user', content: prompt }],
    max_tokens: maxTokens,
    temperature: 0,
  });
}

export async function prescreen(candidates, env) {
  const all = Array.isArray(candidates) ? candidates : [];
  const batch = all.slice(0, MAX_BATCH);
  const truncated = all.length > MAX_BATCH;
  const results = batch.map((c) => rulePrescreen(c));
  const needAI = results.map((r, i) => (r ? -1 : i)).filter((i) => i >= 0);
  let degraded = false;
  let degradeReason = null;
  if (needAI.length) {
    try {
      const prompt = buildClassifyPrompt(needAI.map((i) => batch[i]));
      const raw = await runAI(env, prompt, 60 * needAI.length);
      const parsed = parseClassifyOutput(raw, needAI.length);
      if (!parsed) throw new Error('unparseable AI output');
      needAI.forEach((origIdx, k) => {
        results[origIdx] = parsed[k] ?? {
          is_event: false, artist: null, category: 'other', confidence: 0, source: 'fallback',
        };
      });
    } catch (err) {
      degraded = true;
      degradeReason = err?.code === 'SOFT_CAP' ? 'soft_cap' : 'ai_error';
      // 降级：全部标 other + 低置信，进待核人工看，绝不丢弃、绝不自动上站
      for (const i of needAI) {
        results[i] = { is_event: false, artist: null, category: 'other', confidence: 0, source: 'fallback' };
      }
    }
  }
  return { results, degraded, degrade_reason: degradeReason, model: MODEL, needs_review: true, auto_publish: false, total: all.length, truncated };
}

// ---- 翻译草稿：永远标 draft + needs_review，人工/强模型复核后才可上站 ----
const TARGET_LANGS = { 'zh-Hant': 'Traditional Chinese', 'zh-Hans': 'Simplified Chinese', en: 'English', ja: 'Japanese', ko: 'Korean' };

export async function translateDraft({ text, target } = {}, env) {
  const original = String(text ?? '');
  const src = original.slice(0, MAX_TRANSLATE_CHARS);
  const inputTruncated = original.length > MAX_TRANSLATE_CHARS;
  const lang = TARGET_LANGS[target];
  if (!src.trim() || !lang) {
    return { ok: false, error: 'text and valid target (zh-Hant/zh-Hans/en/ja/ko) required' };
  }
  const prompt = `Translate the following K-pop event announcement into ${lang}. ` +
    'Keep artist names, venue names, dates and prices unchanged. Output only the translation.\n\n' + src;
  try {
    const raw = await runAI(env, prompt, Math.min(1200, estimateTokens(src) * 2 + 100));
    const out = String(typeof raw === 'string' ? raw : (raw?.response ?? '')).trim();
    if (!out) throw new Error('empty AI output');
    return { ok: true, draft: true, needs_review: true, target, text: out, input_truncated: inputTruncated, model: MODEL };
  } catch (err) {
    // 降级：回原文 + 标记未翻译，前端/管线按原文走，不显示假译文
    return {
      ok: true, draft: true, needs_review: true, degraded: true,
      degrade_reason: err?.code === 'SOFT_CAP' ? 'soft_cap' : 'ai_error',
      target, text: null, untranslated: true, input_truncated: inputTruncated, model: MODEL,
    };
  }
}

// ---- HTTP handler（并入现有 Worker 时在 fetch 里按路径分发）----
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export async function handleAIPoc(request, env) {
  // fail closed：没配 token 就不开放，防止公开端点刷爆免费额度
  if (!env?.AI_POC_TOKEN || String(env.AI_POC_TOKEN).trim().length < 16) return json({ ok: false, error: 'not configured' }, 503);
  if (request.headers.get('authorization') !== `Bearer ${env.AI_POC_TOKEN}`) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
  if (Number(request.headers.get('content-length')) > 200_000) return json({ ok: false, error: 'body too large' }, 413);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid json' }, 400); }
  const path = new URL(request.url).pathname;
  if (path.endsWith('/api/ai/prescreen')) {
    if (!Array.isArray(body?.candidates) || !body.candidates.length) {
      return json({ ok: false, error: 'candidates[] required' }, 400);
    }
    return json({ ok: true, ...(await prescreen(body.candidates, env)) });
  }
  if (path.endsWith('/api/ai/translate-draft')) {
    const r = await translateDraft(body, env);
    return json(r, r.ok ? 200 : 400);
  }
  return json({ ok: false, error: 'unknown path' }, 404);
}
