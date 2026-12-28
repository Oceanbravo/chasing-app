/* CHASING 机票代理（圆桌123第1项，2026-12-28）：Cloudflare Worker /api/flights。
   转发 Kiwi.com 官方免费 MCP（https://mcp.kiwi.com，无 key、无账号）的
   search-flight 工具，防浏览器 CORS、统一裁剪结果、同城同日缓存 1 小时防刷。
   仓库此前无 Worker 代码：本文件为新增，尚未部署。部署步骤见 worker/README.md，
   需 Kamen 本人在 Cloudflare 操作；部署前前端查不到价格会自动降级静态建议。 */

const KIWI_MCP = 'https://mcp.kiwi.com';
const CACHE_SECONDS = 3600;
const MAX_RESULTS = 8;

// 纯函数（测试直接 import）：参数校验、日期格式、MCP 响应解析、结果裁剪。
export function validCity(s) {
  return typeof s === 'string' && s.trim().length >= 1 && s.trim().length <= 60 &&
    !/[<>"'\\\u0000-\u001f]/.test(s);
}
export function validIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function isoToKiwiDate(iso) { // Kiwi departureDate 是 dd/mm/yyyy（2026-12-28 tools/list 实测）
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
export function parseMcpSse(text) {
  // Streamable HTTP 返回 text/event-stream：取最后一条 data: 的 JSON-RPC result。
  let result = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    try {
      const msg = JSON.parse(line.slice(5).trim());
      if (msg && msg.result) result = msg.result;
      if (msg && msg.error) throw new Error('mcp error');
    } catch (e) { if (e.message === 'mcp error') throw e; }
  }
  if (!result) throw new Error('empty mcp response');
  const content = Array.isArray(result.content) ? result.content : [];
  const textItem = content.find(c => c && c.type === 'text' && typeof c.text === 'string');
  if (!textItem) throw new Error('no text content');
  return JSON.parse(textItem.text);
}
export function trimItineraries(data) {
  const list = Array.isArray(data?.itineraries) ? data.itineraries : [];
  return list
    .filter(i => i && Number.isFinite(i.price) && typeof i.bookingUrl === 'string' &&
      i.bookingUrl.startsWith('https://'))
    .sort((a, b) => a.price - b.price)
    .slice(0, MAX_RESULTS)
    .map(i => ({
      price: i.price,
      priceFormatted: typeof i.priceFormatted === 'string' ? i.priceFormatted : String(i.price),
      bookingUrl: i.bookingUrl,
      outbound: leg(i.outbound),
      inbound: i.inbound ? leg(i.inbound) : null,
    }));
}
function leg(l) {
  if (!l || typeof l !== 'object') return null;
  return {
    route: Array.isArray(l.route) ? l.route.filter(x => typeof x === 'string').slice(0, 6) : [],
    departureTime: typeof l.departureTime === 'string' ? l.departureTime : '',
    arrivalTime: typeof l.arrivalTime === 'string' ? l.arrivalTime : '',
    durationSeconds: Number.isFinite(l.durationSeconds) ? l.durationSeconds : null,
    stops: Number.isFinite(l.stops) ? l.stops : null,
  };
}
export function buildKiwiArguments({ from, to, date, returnDate }) {
  const args = {
    flyFrom: from, flyTo: to,
    departureDate: isoToKiwiDate(date),
    currency: 'CNY', locale: 'zh', adults: 1,
  };
  if (returnDate) args.returnDate = isoToKiwiDate(returnDate);
  return args;
}

function json(body, status = 200, cacheable = false) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheable ? `public, max-age=${CACHE_SECONDS}` : 'no-store',
    },
  });
}

export async function handleFlights(request, fetchImpl = fetch) {
  const url = new URL(request.url);
  const from = (url.searchParams.get('from') || '').trim();
  const to = (url.searchParams.get('to') || '').trim();
  const date = url.searchParams.get('date') || '';
  const returnDate = url.searchParams.get('return') || '';
  if (!validCity(from) || !validCity(to) || !validIsoDate(date) ||
      (returnDate && (!validIsoDate(returnDate) || returnDate < date))) {
    return json({ ok: false, error: 'bad_params' }, 400);
  }
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return hit;
  }
  let data;
  try {
    const upstream = await fetchImpl(KIWI_MCP, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'search-flight', arguments: buildKiwiArguments({ from, to, date, returnDate }) },
      }),
    });
    if (!upstream.ok) return json({ ok: false, error: 'upstream_' + upstream.status }, 502);
    data = parseMcpSse(await upstream.text());
  } catch (_) {
    return json({ ok: false, error: 'upstream_failed' }, 502);
  }
  const res = json({
    ok: true, source: 'kiwi.com', currency: data.currency || 'CNY',
    query: { from, to, date, return: returnDate || null },
    itineraries: trimItineraries(data),
  }, 200, true);
  if (cache) await cache.put(cacheKey, res.clone()).catch(() => {});
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/flights') {
      if (request.method !== 'GET') return json({ ok: false, error: 'method' }, 405);
      return handleFlights(request);
    }
    // 其余路径交回现有静态站（Workers Static Assets）；无 ASSETS 绑定时 404，
    // 不冒充已部署。合并进现有 chasing-app Worker 的方法见 worker/README.md。
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('not found', { status: 404 });
  },
};
