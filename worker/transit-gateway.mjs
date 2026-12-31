// Server-only fixture gate. No default route, global fetch fallback or provisioning.
export const DAILY_LIMIT = 100;
const points = ['seoul-station-area', 'olympic-park-area'];
const endpoint = 'https://dapi.kakao.com/v2/routing/publictraffic';
const unknown = {dateSpecific:false, date:'UNKNOWN', lastService:'UNKNOWN', onwardFeasibility:'UNKNOWN'};
const day = ms => new Date(ms + 9 * 3600000).toISOString().slice(0,10);
const reply = (status, routes) => Response.json({
  ...unknown, status:routes ? 'REFERENCE_ONLY' : 'UNKNOWN', ...(routes ? {routes} : {})
}, {status, headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});

// SQLite-backed Durable Object. A missing table/row is never treated as a new day.
export class TransitBudget {
  constructor(ctx) { this.storage = ctx.storage; }
  async fetch(request) {
    if (request.method !== 'POST' || request.url !== 'https://quota.invalid/reserve' || request.body)
      return new Response(null,{status:400});
    try {
      const result = this.storage.transactionSync(() => {
        const sql = this.storage.sql;
        const {slot,bucket,used} = sql.exec('SELECT slot,bucket,used FROM transit_budget').one();
        const today = day(Date.now());
        if (slot !== 1 || typeof bucket !== 'string' || bucket.length !== 10 ||
            new Date(bucket+'T00:00:00Z').toISOString().slice(0,10) !== bucket || bucket > today ||
            !Number.isSafeInteger(used) || used < 0 || used > DAILY_LIMIT) throw Error();
        const count = bucket === today ? used : 0;
        if (count === DAILY_LIMIT) return null;
        const update = sql.exec('UPDATE transit_budget SET bucket=?, used=? WHERE slot=1 AND bucket=? AND used=?',
          today,count+1,bucket,used);
        if (update.rowsWritten !== 1) throw Error();
        return today;
      });
      await this.storage.sync();
      return result ? new Response(result) : new Response(null,{status:429});
    } catch { return new Response(null,{status:503}); }
  }
}

async function reserve(namespace) {
  const stub = namespace.getByName('transit-first-app-v1');
  const response = await stub.fetch(new Request('https://quota.invalid/reserve',{method:'POST'}));
  if (response.status === 429) return null;
  if (response.status !== 200 || response.redirected) throw Error();
  const bucket = await response.text();
  if (bucket !== day(Date.now())) throw Error();
  return bucket;
}

function project(result) {
  if (result?.status !== 'REFERENCE_ONLY' || result.dateSpecific !== false ||
      !Array.isArray(result.routes) || !result.routes.length || result.routes.length > 100) throw Error();
  // Only numeric estimates. No arbitrary strings from the provider, adapter or environment.
  return result.routes.map(({estimatedDurationSeconds,estimatedTransfers}) => {
    if (!Number.isSafeInteger(estimatedDurationSeconds) || estimatedDurationSeconds < 1 ||
        estimatedDurationSeconds > 86400 || !Number.isSafeInteger(estimatedTransfers) ||
        estimatedTransfers < 0 || estimatedTransfers > 100) throw Error();
    return {estimatedDurationSeconds,estimatedTransfers};
  });
}

export function createTransitGateway({createKakaoReferenceAdapter,transport,timeoutMs=5000}={}) {
  return async function handle(request,env) {
    let timer;
    try {
      if (env?.TRANSIT_ENABLED !== 'true' || typeof env.KAKAO_REST_KEY !== 'string' ||
          !/^[a-zA-Z0-9_-]{20,128}$/.test(env.KAKAO_REST_KEY) ||
          typeof createKakaoReferenceAdapter !== 'function' || typeof transport !== 'function' ||
          !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 8000) return reply(503);
      const u = new URL(request.url);
      if (request.method !== 'GET' || request.body || u.protocol !== 'https:' ||
          u.pathname !== '/api/transit/reference' || u.hash || u.username || u.password) return reply(400);
      const fromId = u.searchParams.get('fromId'), toId = u.searchParams.get('toId');
      if (!points.includes(fromId) || !points.includes(toId) || fromId === toId ||
          u.search !== '?fromId='+fromId+'&toId='+toId) return reply(400);

      let active = true, sent = false;
      const controller = new AbortController();
      const operation = async () => {
        const bucket = await reserve(env.TRANSIT_BUDGET);
        if (!active) return reply(503);
        if (!bucket) return reply(429);
        const route = createKakaoReferenceAdapter({
          enabled:true,restKey:env.KAKAO_REST_KEY,timeoutMs,
          fetchImpl(url,options) {
            if (!active || sent || day(Date.now()) !== bucket || !url.startsWith(endpoint+'?') ||
                options.method !== 'GET' || options.redirect !== 'error') throw Error();
            sent = true;
            return transport(url,{...options,signal:controller.signal});
          }
        });
        const result = await route({city:'SEOUL',fromId,toId});
        if (!sent || !active || result?.status !== 'REFERENCE_ONLY') return reply(503);
        return reply(200,project(result));
      };
      try {
        return await Promise.race([operation(),new Promise(resolve=>{
          timer=setTimeout(()=>{active=false;controller.abort();resolve(reply(503))},timeoutMs);
        })]);
      } finally { active=false; clearTimeout(timer); }
    } catch { return reply(503); }
  };
}
