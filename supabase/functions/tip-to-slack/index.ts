// CHASING 报料线索 Slack 转发 v2（2026-12-25）：带通过/拒绝按钮。
// Database Webhook: event_tips INSERT → 本函数。只转发 pending。
// 有 SLACK_BOT_TOKEN + SLACK_CHANNEL_ID 时用 chat.postMessage 发按钮消息；
// 否则退回 SLACK_WEBHOOK_URL 纯文本。密钥只从环境变量读，日志不输出值。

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

export async function handleTipToSlack(req, deps = {}) {
  const envGet = deps.envGet ?? ((name) => Deno.env.get(name) ?? "");
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? ((...args) => console.error(...args));

  if (req.method !== "POST") return jsonResponse(405, { error: "method_not_allowed" });

  const expected = String(envGet("TIP_WEBHOOK_SECRET") ?? "");
  const got = req.headers.get("x-tip-secret") ?? "";
  if (!expected || got !== expected) return jsonResponse(401, { error: "unauthorized" });

  let payload;
  try { payload = await req.json(); } catch (_) { return jsonResponse(400, { error: "bad_json" }); }
  const record = payload?.record ?? {};
  if (payload?.type !== "INSERT" || record.status !== "pending") {
    return jsonResponse(200, { ok: true, ignored: true });
  }

  const lines = [
    "新線索待審",
    `暱稱：${record.nickname ?? ""}`,
    `內容：${clipBody(record.body)}`,
    `來源：${record.source_url ?? ""}`,
  ];
  if (record.event_id) lines.push(`活動：${record.event_id}`);
  lines.push(`提交時間：${record.created_at ?? ""}`);
  const text = lines.join("\n");

  const botToken = String(envGet("SLACK_BOT_TOKEN") ?? "");
  const channelId = String(envGet("SLACK_CHANNEL_ID") ?? "");
  if (botToken && channelId && record.id) {
    let res;
    try {
      res = await fetchImpl("https://slack.com/api/chat.postMessage", {
        method: "POST",
        headers: { authorization: `Bearer ${botToken}`, "content-type": "application/json" },
        body: JSON.stringify({
          channel: channelId,
          text,
          blocks: [
            { type: "section", text: { type: "mrkdwn", text } },
            {
              type: "actions",
              elements: [
                { type: "button", text: { type: "plain_text", text: "通過" }, style: "primary", action_id: "tip_approve", value: String(record.id) },
                { type: "button", text: { type: "plain_text", text: "拒絕" }, style: "danger", action_id: "tip_reject", value: String(record.id) },
              ],
            },
          ],
        }),
      });
    } catch (_) {
      log("tip-to-slack bot unreachable");
      return jsonResponse(502, { error: "slack_unreachable" });
    }
    const data = await res.json().catch(() => ({}));
    if (!res || res.status !== 200 || data.ok !== true) {
      log("tip-to-slack bot status", res?.status ?? 0, data.error ?? "");
      return jsonResponse(502, { error: "slack_failed" });
    }
    return jsonResponse(200, { ok: true, via: "bot" });
  }

  const webhookUrl = String(envGet("SLACK_WEBHOOK_URL") ?? "");
  if (!webhookUrl) return jsonResponse(500, { error: "not_configured" });
  let res;
  try {
    res = await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch (_) {
    log("tip-to-slack webhook unreachable");
    return jsonResponse(502, { error: "slack_unreachable" });
  }
  if (!res || res.status !== 200) {
    log("tip-to-slack webhook status", res?.status ?? 0);
    return jsonResponse(502, { error: "slack_failed" });
  }
  return jsonResponse(200, { ok: true, via: "webhook" });
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve((req) => handleTipToSlack(req));
}
