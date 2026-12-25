// 报料线索 Slack 转发（2026-12-25）：本地 mock fetch，不发真实网络请求。
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const R = new URL('../', import.meta.url);
const rd = (p) => readFileSync(new URL(p, R), 'utf8');
let n = 0, f = 0;
const t = (name, c, x = '') => {
  n++;
  console.log(`${c ? 'PASS' : 'FAIL'} ${name}${c ? '' : ' :: ' + x}`);
  if (!c) f++;
};

const src = rd('supabase/functions/tip-to-slack/index.ts');
const docs = rd('docs/tip-slack-setup.md');
const SECRET = 'test-tip-secret-not-real';
const SLACK = 'https://example.invalid/slack-mock';

t('函数源码不含真实 Slack webhook 或密钥值',
  !/hooks\.slack\.com\/services\/[A-Za-z0-9]/.test(src)
  && !src.includes('TIP_WEBHOOK_SECRET=')
  && src.includes('x-tip-secret')
  && src.includes('TIP_WEBHOOK_SECRET')
  && src.includes('SLACK_WEBHOOK_URL'));
t('日志语句不拼接密钥或 webhook URL 变量值',
  !/console\.(log|error|warn|info)\([^)]*SLACK_WEBHOOK_URL/.test(src)
  && !/console\.(log|error|warn|info)\([^)]*TIP_WEBHOOK_SECRET/.test(src)
  && !/log\([^)]*slackUrl/.test(src)
  && !/log\([^)]*expected/.test(src));
t('部署说明只用占位符',
  docs.includes('<SLACK_WEBHOOK_URL>')
  && docs.includes('<TIP_WEBHOOK_SECRET>')
  && docs.includes('Verify JWT')
  && docs.includes('x-tip-secret')
  && docs.includes('event_tips')
  && !/hooks\.slack\.com\/services\/[A-Za-z0-9]/.test(docs));
t('本轮不改前端、数据、event_tips 权限草稿',
  rd('assets/event-tips.js').includes("status: 'pending'")
  && rd('docs/event-tips.sql').includes('grant insert on public.event_tips to authenticated')
  && !rd('docs/event-tips.sql').includes('tip-to-slack'));

function adaptTipToSlack(source) {
  return source
    .replace('export async function handleTipToSlack', 'async function handleTipToSlack')
    .replace(/if \(typeof Deno !== "undefined" && typeof Deno\.serve === "function"\) \{\n  Deno\.serve\(\(req\) => handleTipToSlack\(req\)\);\n\}\n?/, '')
    .replace(/function readEnv\(name\) \{\n  try \{\n    return Deno\.env\.get\(name\) \?\? "";\n  \} catch \(_\) \{\n    return "";\n  \}\n\}\n\n/, 'function readEnv() { return ""; }\n\n')
    + '\nexport { handleTipToSlack };\n';
}

const adapted = adaptTipToSlack(src);
const dir = mkdtempSync(join(tmpdir(), 'tip-to-slack-'));
const adaptedPath = join(dir, 'tip-to-slack.adapted.mjs');
writeFileSync(adaptedPath, adapted);

const checkAdapted = spawnSync(process.execPath, ['--check', adaptedPath], { encoding: 'utf8' });
t('node --check 适配后的函数文件', checkAdapted.status === 0, checkAdapted.stderr || checkAdapted.stdout);
const checkTest = spawnSync(process.execPath, ['--check', new URL('./test-tip-to-slack.mjs', import.meta.url).pathname], { encoding: 'utf8' });
t('node --check 本测试文件', checkTest.status === 0, checkTest.stderr || checkTest.stdout);

const { handleTipToSlack } = await import(pathToFileURL(adaptedPath).href);

function envMap(extra = {}) {
  const map = {
    TIP_WEBHOOK_SECRET: SECRET,
    SLACK_WEBHOOK_URL: SLACK,
    ...extra,
  };
  return (name) => map[name] ?? '';
}

function insertPayload(record) {
  return {
    type: 'INSERT',
    table: 'event_tips',
    schema: 'public',
    record,
    old_record: null,
  };
}

function makeReq({ method = 'POST', secret = SECRET, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (secret != null) headers['x-tip-secret'] = secret;
  return new Request('https://example.invalid/functions/v1/tip-to-slack', {
    method,
    headers,
    body: body == null ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
}

const pending = {
  nickname: 'Mina',
  body: '东京场可能加场，官方页有更新。',
  source_url: 'https://ive-official.jp/news/example',
  event_id: 'auto-ivejp-OF10449-2027-07-03',
  status: 'pending',
  created_at: '2026-12-25T10:00:00.000Z',
};

{
  const calls = [];
  const logs = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response('ok', { status: 200 });
  };
  const res = await handleTipToSlack(makeReq({ body: insertPayload(pending) }), {
    envGet: envMap(),
    fetchImpl,
    log: (...args) => logs.push(args.map(String).join(' ')),
  });
  const posted = calls[0] && JSON.parse(calls[0].init.body);
  const text = posted && posted.text;
  t('正常转发：POST Slack JSON {text}，含标题/昵称/内容/来源/event_id/时间',
    res.status === 200
    && calls.length === 1
    && calls[0].url === SLACK
    && calls[0].init.method === 'POST'
    && posted && Object.keys(posted).join() === 'text'
    && text.includes('新線索待審')
    && text.includes('Mina')
    && text.includes('东京场可能加场，官方页有更新。')
    && text.includes('https://ive-official.jp/news/example')
    && text.includes('auto-ivejp-OF10449-2027-07-03')
    && text.includes('2026-12-25T10:00:00.000Z'),
    JSON.stringify({ status: res.status, calls: calls.length, text }));
  t('正常转发日志不含密钥或 webhook URL',
    logs.every((line) => !line.includes(SECRET) && !line.includes(SLACK)));
}

{
  const longBody = '甲'.repeat(520);
  const calls = [];
  const res = await handleTipToSlack(makeReq({
    body: insertPayload({ ...pending, body: longBody, event_id: null }),
  }), {
    envGet: envMap(),
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response('ok', { status: 200 });
    },
    log: () => {},
  });
  const text = JSON.parse(calls[0].init.body).text;
  t('内容截断 500 字，无 event_id 时不写该行',
    res.status === 200
    && text.includes('甲'.repeat(500))
    && !text.includes('甲'.repeat(501))
    && !text.includes('event_id：'));
}

{
  let called = 0;
  const res = await handleTipToSlack(makeReq({
    secret: 'wrong-secret',
    body: insertPayload(pending),
  }), {
    envGet: envMap(),
    fetchImpl: async () => {
      called++;
      return new Response('ok', { status: 200 });
    },
    log: () => {},
  });
  t('secret 错误返回 401 且不转发', res.status === 401 && called === 0);
}

{
  let called = 0;
  const res = await handleTipToSlack(makeReq({
    secret: null,
    body: insertPayload(pending),
  }), {
    envGet: envMap(),
    fetchImpl: async () => {
      called++;
      return new Response('ok', { status: 200 });
    },
    log: () => {},
  });
  t('缺少 x-tip-secret 返回 401', res.status === 401 && called === 0);
}

{
  let called = 0;
  const res = await handleTipToSlack(makeReq({
    body: insertPayload({ ...pending, status: 'approved' }),
  }), {
    envGet: envMap(),
    fetchImpl: async () => {
      called++;
      return new Response('ok', { status: 200 });
    },
    log: () => {},
  });
  const json = await res.json();
  t('非 pending 直接 200 忽略', res.status === 200 && json.ignored === true && called === 0);
}

{
  const logs = [];
  const res = await handleTipToSlack(makeReq({ body: insertPayload(pending) }), {
    envGet: envMap(),
    fetchImpl: async () => new Response('nope', { status: 500 }),
    log: (...args) => logs.push(args.map(String).join(' ')),
  });
  const json = await res.json();
  t('Slack 非 200 时函数返回 502 并记录状态码',
    res.status === 502 && json.error === 'slack_failed' && logs.some((line) => line.includes('500')));
  t('Slack 失败日志不含 webhook URL 或密钥',
    logs.every((line) => !line.includes(SLACK) && !line.includes(SECRET) && !line.includes('example.invalid')));
}

{
  let called = 0;
  const res = await handleTipToSlack(makeReq({ method: 'GET' }), {
    envGet: envMap(),
    fetchImpl: async () => {
      called++;
      return new Response('ok', { status: 200 });
    },
    log: () => {},
  });
  t('非 POST 拒绝', res.status === 405 && called === 0);
}

t('适配文件仍校验 secret 与 pending',
  adapted.includes('x-tip-secret') && adapted.includes("record.status !== \"pending\""));

if (f) {
  console.log(`FAILED ${f}/${n}`);
  process.exit(1);
}
console.log(`OK ${n}/${n}`);
