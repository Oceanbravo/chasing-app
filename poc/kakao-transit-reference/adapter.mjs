// Isolated server-side reference routing experiment. Never import in browser code.
const ENDPOINT = 'https://dapi.kakao.com/v2/routing/publictraffic';
const MAX_BYTES = 2 * 1024 * 1024;
const PLACES = Object.freeze({
  'seoul-station-area': Object.freeze({ x: 126.9707, y: 37.5547 }),
  'olympic-park-area': Object.freeze({ x: 127.1219, y: 37.5207 }),
});
const getPlace = id => typeof id === 'string' && Object.hasOwn(PLACES, id) ? PLACES[id] : null;
const integer = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
const unknown = reason => Object.freeze({ status: 'UNKNOWN', reason, dateSpecific: false, lastService: 'UNKNOWN', onwardFeasibility: 'UNKNOWN' });
const secretValid = key => typeof key === 'string' && /^[a-zA-Z0-9_-]{20,128}$/.test(key);

async function jsonBounded(response) {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_BYTES) throw Error('SIZE');
  if (!response.body) throw Error('NO_BODY');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let raw = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) { void reader.cancel().catch(() => {}); throw Error('SIZE'); }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    return JSON.parse(raw);
  } finally {
    reader.releaseLock();
  }
}

function summarize(body, now) {
  if (!body || body.status !== 'OK' || !Array.isArray(body.routes) || !body.properties ||
      !integer(body.properties.total, 1, 100) || body.routes.length !== body.properties.total) {
    return unknown('NO_VALID_ROUTES');
  }
  const routes = [];
  for (const item of body.routes) {
    const p = item?.properties;
    if (!p || !integer(p.totalTime, 1, 86400) || !integer(p.totalDistance, 0, 2000000) ||
        !integer(p.transfers, 0, 100) || !Array.isArray(item.steps) || item.steps.length === 0) {
      return unknown('UNVERIFIED_RESPONSE');
    }
    // Do not expose provider route geometry, instructions, stop identifiers or raw response.
    let fare = null;
    if (p.fare && integer(p.fare.value, 0, 1000000)) fare = { amount: p.fare.value, currency: 'KRW' };
    routes.push({ estimatedDurationSeconds: p.totalTime, distanceMetres: p.totalDistance, estimatedTransfers: p.transfers, estimatedFare: fare });
  }
  return {
    status: 'REFERENCE_ONLY',
    provider: 'KAKAO_MAPS',
    queriedAt: new Date(now).toISOString(),
    city: 'SEOUL',
    dateSpecific: false,
    lastService: 'UNKNOWN',
    onwardFeasibility: 'UNKNOWN',
    routes,
  };
}

// Factory confined to server-side, allowlisted public test points. No arbitrary GPS or user input.
// Live use requires an explicit boolean, a server-provided secret, and max 2 calls per instance.
// No production/shared daily quota guarantee is implied by this local smoke-test budget.
export function createKakaoReferenceAdapter({ enabled = false, restKey, fetchImpl = globalThis.fetch, timeoutMs = 8000, now = Date.now } = {}) {
  let remaining = 2;
  return async function referenceRoute(input = {}) {
    if (typeof window !== 'undefined') return unknown('SERVER_ONLY');
    if (!input || typeof input !== 'object' || Array.isArray(input)) return unknown('INVALID_INPUT');
    const allowed = new Set(['city', 'fromId', 'toId', 'date', 'departureTime', 'arrivalTime']);
    if (Object.keys(input).some(k => !allowed.has(k))) return unknown('UNSUPPORTED_INPUT');
    const { city, fromId, toId, date, departureTime, arrivalTime } = input;
    if (city !== 'SEOUL') return unknown('UNSUPPORTED_CITY');
    if (date !== undefined || departureTime !== undefined || arrivalTime !== undefined) return unknown('DATE_SPECIFIC_UNSUPPORTED');
    const a = getPlace(fromId), b = getPlace(toId);
    if (!a || !b || fromId === toId) return unknown('UNVERIFIED_PUBLIC_TEST_POINTS');
    if (enabled !== true || !secretValid(restKey) || typeof fetchImpl !== 'function') return unknown('DISABLED_OR_NO_CREDENTIAL');
    if (!integer(timeoutMs, 1, 30000)) return unknown('INVALID_CONFIGURATION');
    if (remaining <= 0) return unknown('LOCAL_TEST_BUDGET_EXHAUSTED');
    --remaining; // includes attempts/failures; no retries
    const controller = new AbortController();
    const url = new URL(ENDPOINT);
    url.search = new URLSearchParams({ start_x: a.x, start_y: a.y, end_x: b.x, end_y: b.y, input_coord: 'WGS84', output_coord: 'WGS84' });
    let timer;
    const perform = async () => {
      const resp = await fetchImpl(url.toString(), {
        method: 'GET',
        redirect: 'error',
        cache: 'no-store',
        headers: { Authorization: 'KakaoAK ' + restKey, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (resp.status === 429) return unknown('QUOTA_OR_RATE_LIMIT');
      if (resp.status === 401 || resp.status === 403) return unknown('AUTH_OR_PERMISSION');
      if (resp.status !== 200 && resp.status !== 400) return unknown('PROVIDER_UNAVAILABLE');
      const body = await jsonBounded(resp);
      if (resp.status === 400) return unknown(body?.code === -10 ? 'QUOTA_OR_RATE_LIMIT' : 'PROVIDER_REJECTED');
      if (body?.code === -10) return unknown('QUOTA_OR_RATE_LIMIT');
      return summarize(body, now());
    };
    try {
      return await Promise.race([perform(), new Promise(resolve => {
        timer = setTimeout(() => { controller.abort(); resolve(unknown('TIMEOUT')); }, timeoutMs);
      })]);
    } catch {
      // Never return or print exception messages (may include request details).
      return unknown('UNVERIFIED_OR_NETWORK_FAILURE');
    } finally {
      clearTimeout(timer);
    }
  };
}
