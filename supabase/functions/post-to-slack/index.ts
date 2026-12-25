// CHASING FanHub 新帖 Slack 通知（2026-12-25）：先發後管，管理員一鍵下架。
// Database Webhook: posts INSERT → 本函数。只通知 published；pending/closed/rejected 忽略。
// 复用 TIP_WEBHOOK_SECRET（header x-tip-secret）与 SLACK_BOT_TOKEN/SLACK_CHANNEL_ID，
// 无 bot 时退回 SLACK_WEBHOOK_URL 纯文本（无按钮）。密钥只从环境变量读，日志不输出值。

const BODY_LIMIT = 500;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function clip(text, limit) {
  const s = String(text ?? "");
  return s.length > limit ? s.slice(0, limit) : s;
}

function parsePostBody(raw) {
  if (raw && typeof raw === "object") return raw;
  try { return JSON.parse(String(raw ?? "")); } catch (_) { return {}; }
}

export async function handlePostToSlack(req, deps = {}) {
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
  if (payload?.type !== "INSERT" || record.status !== "published") {
    return jsonResponse(200, { ok: true, ignored: true });
  }

  const inner = parsePostBody(record.body);
  if (inner.reportType === "checkin" || inner.reportType === "comment") return jsonResponse(200, { ok: true, ignored: true });
  const lines = [
    "FanHub 新帖（已上站）",
    `暱稱：${clip(inner.nickname || "粉絲", 60)}`,
    `標題：${clip(record.title || "", 120)}`,
    `內容：${clip(inner.description || "", BODY_LIMIT)}`,
  ];
  if (record.meet_where) lines.push(`地點：${clip(record.meet_where, 160)}`);
  if (inner.sourceUrl) lines.push(`原帖：${clip(inner.sourceUrl, 600)}`);
  if (inner.imageUrl) lines.push("附圖：有");
  lines.push(`活動：${clip(record.star_id || inner.eventId || "", 160)}`);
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
                { type: "button", text: { type: "plain_text", text: "保留" }, style: "primary", action_id: "post_keep", value: String(record.id) },
                { type: "button", text: { type: "plain_text", text: "下架" }, style: "danger", action_id: "post_takedown", value: String(record.id) },
              ],
            },
          ],
        }),
      });
    } catch (_) {
      log("post-to-slack bot unreachable");
      return jsonResponse(502, { error: "slack_unreachable" });
    }
    const data = await res.json().catch(() => ({}));
    if (!res || res.status !== 200 || data.ok !== true) {
      log("post-to-slack bot status", res?.status ?? 0, data.error ?? "");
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
    log("post-to-slack webhook unreachable");
    return jsonResponse(502, { error: "slack_unreachable" });
  }
  if (!res || res.status !== 200) {
    log("post-to-slack webhook status", res?.status ?? 0);
    return jsonResponse(502, { error: "slack_failed" });
  }
  return jsonResponse(200, { ok: true, via: "webhook" });
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve((req) => handlePostToSlack(req));
}
