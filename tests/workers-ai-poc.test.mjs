// Workers AI POC 测试 — 全部 mock AI binding，不打真实 Cloudflare、不烧额度。
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  prescreen, translateDraft, handleAIPoc, rulePrescreen,
  parseClassifyOutput, estimateNeurons, _resetBudgetForTests,
} from '../worker/ai-prescreen-poc.mjs';

beforeEach(() => _resetBudgetForTests());

const mockAI = (response) => ({ AI: { run: async () => ({ response }) } });
const failingAI = (msg) => ({ AI: { run: async () => { throw new Error(msg); } } });

test('规则预筛：生日帖判 not_event，不调 AI', async () => {
  let called = false;
  const env = { AI: { run: async () => { called = true; return { response: '[]' }; } } };
  const r = await prescreen([{ title: 'IVE 安俞真生日快乐', body: '' }], env);
  assert.equal(called, false);
  assert.equal(r.results[0].category, 'not_event');
  assert.equal(r.degraded, false);
});

test('AI 分类：合法 JSON 正常解析，白名单外艺人归 null', async () => {
  // 只有第二项进 AI（第一项规则命中），AI 回的 index 0 对应第二项
  const env = mockAI('[{"index":0,"is_event":true,"artist":"BLACKPINK","category":"concert","confidence":0.8}]');
  const r = await prescreen([
    { title: '签售会招募公告', body: '详情见内文' },
    { title: '某团体活动', body: '详情见内文' },
  ], env);
  // 第一项含「签售」被规则命中走 rule；第二项走 AI
  assert.equal(r.results[1].artist, null);
  assert.equal(r.results[1].source, 'workers-ai');
  assert.equal(r.degraded, false);
});

test('AI 输出不可解析 → 降级 fallback，不丢候选', async () => {
  const r = await prescreen([{ title: '神秘公告', body: '敬请期待' }], mockAI('抱歉我不知道'));
  assert.equal(r.degraded, true);
  assert.equal(r.results[0].source, 'fallback');
  assert.equal(r.results[0].category, 'other');
});

test('免费额度超额报错（3036）→ 降级不抛错、不重试', async () => {
  let calls = 0;
  const env = { AI: { run: async () => { calls++; throw new Error('3036: daily limit'); } } };
  const r = await prescreen([{ title: '神秘公告', body: '敬请期待' }], env);
  assert.equal(calls, 1);
  assert.equal(r.degraded, true);
  assert.equal(r.degrade_reason, 'ai_error');
});

test('每日软上限：超 cap 后不再调 AI，直接降级 soft_cap', async () => {
  const env = { ...mockAI('[{"index":0,"is_event":false,"artist":null,"category":"notice","confidence":0.5}]'), AI_DAILY_SOFT_CAP: '1' };
  const r = await prescreen([{ title: '神秘公告', body: '敬请期待' }], env);
  assert.equal(r.degraded, true);
  assert.equal(r.degrade_reason, 'soft_cap');
});

test('翻译草稿：标 draft + needs_review', async () => {
  const r = await translateDraft({ text: 'IVE 팬사인회 안내', target: 'zh-Hant' }, mockAI('IVE 簽售會公告'));
  assert.equal(r.ok, true);
  assert.equal(r.draft, true);
  assert.equal(r.needs_review, true);
  assert.equal(r.text, 'IVE 簽售會公告');
});

test('翻译失败 → 回原文并标 untranslated，不给假译文', async () => {
  const r = await translateDraft({ text: 'IVE 팬사인회 안내', target: 'en' }, failingAI('3036'));
  assert.equal(r.degraded, true);
  assert.equal(r.untranslated, true);
  assert.equal(r.text, null); // 降级不回截断原文，防冒充译文
});

test('翻译参数非法 → ok:false', async () => {
  const r = await translateDraft({ text: 'x', target: 'fr' }, mockAI('x'));
  assert.equal(r.ok, false);
});

test('HTTP：未配 token fail closed 503', async () => {
  const req = new Request('https://x.dev/api/ai/prescreen', { method: 'POST', body: '{}' });
  const res = await handleAIPoc(req, {});
  assert.equal(res.status, 503);
});

test('HTTP：token 不对 401；对了正常返回', async () => {
  const env = { AI_POC_TOKEN: 'secret-secret-secret', ...mockAI('[{"index":0,"is_event":false,"artist":null,"category":"notice","confidence":0.6}]') };
  const bad = new Request('https://x.dev/api/ai/prescreen', {
    method: 'POST', headers: { authorization: 'Bearer wrong' },
    body: JSON.stringify({ candidates: [{ title: '公告', body: '内容' }] }),
  });
  assert.equal((await handleAIPoc(bad, env)).status, 401);
  const good = new Request('https://x.dev/api/ai/prescreen', {
    method: 'POST', headers: { authorization: 'Bearer secret-secret-secret' },
    body: JSON.stringify({ candidates: [{ title: '公告', body: '内容' }] }),
  });
  const res = await handleAIPoc(good, env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.results.length, 1);
});

test('Neurons 估算量级：短分类个位数到十几', () => {
  const n = estimateNeurons('x'.repeat(2000), 120);
  assert.ok(n > 0 && n < 30, `got ${n}`);
});

test('parseClassifyOutput：markdown 包裹也能解析，越界 index 忽略', () => {
  const out = parseClassifyOutput('```json\n[{"index":5,"is_event":true,"artist":"IU","category":"concert","confidence":1},{"index":0,"is_event":true,"artist":"IU","category":"concert","confidence":0.9}]\n```', 1);
  assert.equal(out[0].artist, 'IU');
});

test('退回P1：超20条显式 truncated+total，不静默丢', async () => {
  const many = Array.from({length:25},(_,i)=>({title:'公告'+i,body:'x'}));
  const r = await prescreen(many, mockAI('[]'));
  assert.equal(r.truncated, true); assert.equal(r.total, 25);
  assert.equal(r.auto_publish, false); assert.equal(r.needs_review, true);
});
test('退回P2：软上限 env 超大值被封顶 8000', async () => {
  const env={...mockAI('[{"index":0,"is_event":false,"artist":null,"category":"notice","confidence":0.5}]'),AI_DAILY_SOFT_CAP:'999999'};
  // 连续满批直到软上限拦截（每批约205 Neurons，50批必拦）
  let degraded=false;
  for(let k=0;k<60 && !degraded;k++){
    const batch=Array.from({length:20},()=>({title:'공'.repeat(300),body:'공'.repeat(1500)}));
    const r=await prescreen(batch,env); degraded=r.degraded;
  }
  assert.equal(degraded,true);
});
test('退回P2：翻译超2000字降级 text=null 且标 input_truncated', async () => {
  const r=await translateDraft({text:'공'.repeat(3000),target:'en'},failingAI('3036'));
  assert.equal(r.text,null); assert.equal(r.input_truncated,true);
});
