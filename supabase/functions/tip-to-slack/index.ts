// CHASING 报料线索 Slack 转发（2026-12-25）
// Database Webhook：event_tips INSERT → 本函数。只转发 pending。
// 密钥只从环境变量读取：TIP_WEBHOOK_SECRET、SLACK_WEBHOOK_URL。
// 日志不得输出上述两个变量的值。

const BODY_LIMIT = 500;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function clipBody(body) {
  const text = String(body ?? "");
  return text.length > BODY_LIMIT ? text.slice(0, BODY_LIMIT) : text;
}

function buildSlackText(record) {
  const nickname = String(record?.nickname ?? "").trim() || "（無暱稱）";
  const body = clipBody(record?.body);
  const sourceUrl = String(record?.source_url ?? "").trim();
  const eventId = record?.event_id == null ? "" : String(record.event_id).trim();
  const createdAt = String(record?.created_at ?? "").trim();
  const lines = [
    "新線索待審",
    "暱稱：" + nickname,
    "內容：" + body,
    "來源：" + sourceUrl,
  ];
  if (eventId) lines.push("event_id：" + eventId);
  lines.push("提交時間：" + createdAt);
  return lines.join("\n");
}

function readEnv(name) {
  try {
    return Deno.env.get(name) ?? "";
  } catch (_) {
    return "";
  }
}

async function handleTipToSlack(req, deps = {}) {
  const envGet = deps.envGet ?? readEnv;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? ((...args) => console.error(...args));

  if (req.method !== "POST") {
    return jsonResponse(405, { error: "method_not_allowed" });
  }

  const expected = String(envGet("TIP_WEBHOOK_SECRET") ?? "");
  const got = req.headers.get("x-tip-secret") ?? "";
  if (!expected || got !== expected) {
    return jsonResponse(401, { error: "unauthorized" });
  }

  let payload;
  try {
    payload = await req.json();
  } catch (_) {
    return jsonResponse(400, { error: "invalid_json" });
  }

  const record = payload && payload.record;
  if (!payload || payload.type !== "INSERT" || !record || typeof record !== "object") {
    return jsonResponse(200, { ignored: true, reason: "not_insert" });
  }

  if (record.status !== "pending") {
    return jsonResponse(200, { ignored: true, reason: "not_pending" });
  }

  const slackUrl = String(envGet("SLACK_WEBHOOK_URL") ?? "");
  if (!slackUrl) {
    log("tip-to-slack missing slack webhook config");
    return jsonResponse(500, { error: "misconfigured" });
  }

  const text = buildSlackText(record);
  let slackRes;
  try {
    slackRes = await fetchImpl(slackUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch (_) {
    log("tip-to-slack slack request failed");
    return jsonResponse(502, { error: "slack_unreachable" });
  }

  if (!slackRes || slackRes.status !== 200) {
    const status = slackRes && typeof slackRes.status === "number" ? slackRes.status : 0;
    log("tip-to-slack slack status", status);
    return jsonResponse(502, { error: "slack_failed", status });
  }

  return jsonResponse(200, { ok: true });
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve((req) => handleTipToSlack(req));
}
