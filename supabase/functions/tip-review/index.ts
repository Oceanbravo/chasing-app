// CHASING 报料 Slack 按钮审核（2026-12-25）
// Slack Interactivity 请求 → 验签名 → 改 event_tips 状态 → 回写原消息。
// 密钥只从环境变量读：SLACK_SIGNING_SECRET；SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 为平台默认注入。
// 日志不得输出任何密钥值。

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function handleTipReview(req, deps = {}) {
  const envGet = deps.envGet ?? ((name) => Deno.env.get(name) ?? "");
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? ((...args) => console.error(...args));
  const nowSec = deps.nowSec ?? Math.floor(Date.now() / 1000);

  if (req.method !== "POST") return jsonResponse(405, { error: "method_not_allowed" });

  const signingSecret = String(envGet("SLACK_SIGNING_SECRET") ?? "");
  const timestamp = req.headers.get("x-slack-request-timestamp") ?? "";
  const signature = req.headers.get("x-slack-signature") ?? "";
  const rawBody = await req.text();

  if (!signingSecret || !timestamp || !signature) return jsonResponse(401, { error: "unauthorized" });
  if (Math.abs(nowSec - Number(timestamp)) > 300) return jsonResponse(401, { error: "stale_request" });
  const expected = "v0=" + (await hmacHex(signingSecret, `v0:${timestamp}:${rawBody}`));
  if (!timingSafeEqual(expected, signature)) return jsonResponse(401, { error: "bad_signature" });

  let payload;
  try {
    payload = JSON.parse(new URLSearchParams(rawBody).get("payload") ?? "");
  } catch (_) {
    return jsonResponse(400, { error: "bad_payload" });
  }
  const replyEphemeral = async (text) => {
    if (!payload?.response_url) return;
    try {
      await fetchImpl(payload.response_url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ response_type: "ephemeral", replace_original: false, text }),
      });
    } catch (_) { log("tip-review response_url failed"); }
  };
  const adminIds = String(envGet("SLACK_ADMIN_USER_IDS") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (adminIds.length && !adminIds.includes(String(payload?.user?.id ?? ""))) {
    log("tip-review not_admin", String(payload?.user?.id ?? ""));
    await replyEphemeral("⚠️ 下架未執行：你的 Slack 帳號不在 SLACK_ADMIN_USER_IDS 名單內。");
    return jsonResponse(200, { ok: false, error: "not_admin" });
  }
  const action = payload?.actions?.[0];
  const tipId = String(action?.value ?? "");
  const isPost = action?.action_id === "post_takedown" || action?.action_id === "post_keep";
  const decision = action?.action_id === "tip_approve" ? "approved"
    : action?.action_id === "tip_reject" ? "rejected"
    : action?.action_id === "post_takedown" ? "rejected"
    : action?.action_id === "post_keep" ? "keep" : "";
  if (!decision || !/^[0-9a-f-]{36}$/i.test(tipId)) {
    log("tip-review bad_action", String(action?.action_id ?? ""));
    await replyEphemeral(`⚠️ 未執行：不認識的按鈕動作 ${String(action?.action_id ?? "(空)")}，請重新部署 tip-review 最新版。`);
    return jsonResponse(200, { ok: false, error: "bad_action" });
  }
  const who = payload?.user?.username ? `@${payload.user.username}` : "管理員";
  if (decision === "keep") {
    if (payload?.response_url) {
      try {
        await fetchImpl(payload.response_url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ replace_original: true, text: `已保留 ✅（${who}）帖子 ${tipId.slice(0, 8)}` }),
        });
      } catch (_) { log("tip-review response_url failed"); }
    }
    return jsonResponse(200, { ok: true, changed: false, kept: true });
  }

  const supabaseUrl = String(envGet("SUPABASE_URL") ?? "").replace(/\/$/, "");
  const serviceKey = String(envGet("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  if (!supabaseUrl || !serviceKey) {
    await replyEphemeral("⚠️ 下架未執行：函數缺少 SUPABASE_URL / SERVICE_ROLE_KEY 設定。");
    return jsonResponse(200, { ok: false, error: "not_configured" });
  }

  let patchRes;
  try {
    patchRes = await fetchImpl(
      isPost ? `${supabaseUrl}/rest/v1/posts?id=eq.${tipId}&status=eq.published`
        : `${supabaseUrl}/rest/v1/event_tips?id=eq.${tipId}&status=eq.pending`,
      {
        method: "PATCH",
        headers: {
          apikey: serviceKey,
          authorization: `Bearer ${serviceKey}`,
          "content-type": "application/json",
          prefer: "return=representation",
        },
        body: JSON.stringify(isPost ? { status: decision } : { status: decision, reviewed_at: new Date(nowSec * 1000).toISOString() }),
      },
    );
  } catch (_) {
    log("tip-review patch unreachable");
    await replyEphemeral("⚠️ 下架未執行：連不上資料庫，請稍後再點一次。");
    return jsonResponse(200, { ok: false, error: "db_unreachable" });
  }
  if (!patchRes || patchRes.status !== 200) {
    log("tip-review patch status", patchRes?.status ?? 0);
    await replyEphemeral(`⚠️ 下架未執行：資料庫回 ${patchRes?.status ?? 0}，去 Supabase → Edge Functions → tip-review → Logs 看原因。`);
    return jsonResponse(200, { ok: false, error: "db_failed" });
  }
  const rows = await patchRes.json().catch(() => []);
  const changed = Array.isArray(rows) && rows.length > 0;
  const label = isPost ? "已下架 ❌" : decision === "approved" ? "已通過 ✅" : "已拒絕 ❌";
  const noun = isPost ? "帖子" : "線索";
  const text = changed ? `${label}（${who}）${noun} ${tipId.slice(0, 8)}` : `這條已被處理過，狀態未改（${who}）`;

  if (payload?.response_url) {
    try {
      await fetchImpl(payload.response_url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ replace_original: true, text }),
      });
    } catch (_) {
      log("tip-review response_url failed");
    }
  }
  return jsonResponse(200, { ok: true, changed });
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve((req) => handleTipReview(req));
}
