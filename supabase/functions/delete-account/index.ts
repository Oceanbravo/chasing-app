// CHASING 注销账号 Edge Function（2026-12-26）
// 仅提交代码供创始人审阅，本任务未部署。
// 流程：前端带当前用户 Bearer JWT 调 POST → 服务端用 SUPABASE_URL + SUPABASE_ANON_KEY 验证用户身份
// → 再用 SUPABASE_SERVICE_ROLE_KEY 删除 auth.users 中对应账号（级联清理依赖外键的表）。
// service role key 只存在于服务端环境变量，绝不进入前端，日志不输出任何密钥或 token。

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "content-type": "application/json; charset=utf-8",
    },
  });
}

export async function handleDeleteAccount(req, deps = {}) {
  const envGet = deps.envGet ?? ((name) => Deno.env.get(name) ?? "");
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? ((...args) => console.error(...args));

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse(405, { error: "method_not_allowed" });

  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return jsonResponse(401, { error: "unauthorized" });

  let payload = {};
  try {
    const text = await req.text();
    payload = text ? JSON.parse(text) : {};
  } catch (_) {
    return jsonResponse(400, { error: "bad_payload" });
  }
  if (payload?.confirm !== "DELETE") {
    return jsonResponse(400, { error: "confirm_required" });
  }

  const supabaseUrl = String(envGet("SUPABASE_URL") ?? "").replace(/\/$/, "");
  const anonKey = String(envGet("SUPABASE_ANON_KEY") ?? "");
  const serviceKey = String(envGet("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  if (!supabaseUrl || !serviceKey) return jsonResponse(500, { error: "not_configured" });

  // 1) 使用当前用户的 JWT 向 Auth 验证身份，只允许删除自己。
  let userRes;
  try {
    userRes = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: anonKey || serviceKey,
        authorization: `Bearer ${token}`,
      },
    });
  } catch (_) {
    log("delete-account auth lookup unreachable");
    return jsonResponse(502, { error: "auth_unreachable" });
  }
  if (!userRes || userRes.status !== 200) {
    return jsonResponse(401, { error: "invalid_session" });
  }
  const user = await userRes.json().catch(() => null);
  const userId = String(user?.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    return jsonResponse(401, { error: "invalid_user" });
  }

  // 2) 使用 service role 删除 auth.users 记录（前端永不接触 service role）。
  let delRes;
  try {
    delRes = await fetchImpl(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: "DELETE",
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
      },
    });
  } catch (_) {
    log("delete-account admin delete unreachable");
    return jsonResponse(502, { error: "delete_unreachable" });
  }
  if (!delRes || (delRes.status !== 200 && delRes.status !== 204)) {
    log("delete-account admin delete status", delRes?.status ?? 0);
    return jsonResponse(502, { error: "delete_failed" });
  }

  return jsonResponse(200, { ok: true, deleted: true });
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve((req) => handleDeleteAccount(req));
}
