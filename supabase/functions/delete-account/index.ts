// Verify the caller, but do not mutate data until the deletion contract is available.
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
  if (!supabaseUrl || !anonKey) return jsonResponse(500, { error: "not_configured" });

  // 1) 使用当前用户的 JWT 向 Auth 验证身份，只允许删除自己。
  let userRes;
  try {
    userRes = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: anonKey,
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

  // An Auth DELETE acknowledgement cannot prove Storage cleanup or finality.
  // No durable job or write barrier exists in this schema.
  return jsonResponse(503, { error: "deletion_unavailable" });
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve((req) => handleDeleteAccount(req));
}
