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
    const reserve = request.url === 'https://quota.invalid/reserve';
    const trip = request.url === 'https://quota.invalid/trip';
    if (request.method !== 'POST' || request.body ||
        !(reserve || trip || request.url === 'https://quota.invalid/finish'))
      return new Response(null,{status:400});
    try {
      const result = this.storage.transactionSync(() => {
        const sql = this.storage.sql;
        const {slot,bucket,used,circuit,ticket,stamp} =
          sql.exec('SELECT slot,bucket,used,circuit,ticket,stamp FROM transit_budget').one();
        const ms = Date.now();
        const today = day(ms);
        if (slot !== 1 || typeof bucket !== 'string' || bucket.length !== 10 ||
            new Date(bucket+'T00:00:00Z').toISOString().slice(0,10) !== bucket || bucket > today ||
            !Number.isSafeInteger(stamp) || stamp < 0 || stamp > ms || day(stamp) !== bucket ||
            !Number.isSafeInteger(used) || used < 0 || used > DAILY_LIMIT) throw Error();
        // One durable unresolved attempt closes admission even if completion
        // is lost. Never clear it by clock, restart or local day rollover.
        if (!reserve) {
          if (circuit !== 'pending' || !ticket || request.headers.get('x-ticket') !== ticket) throw Error();
          const update = sql.exec(
            "UPDATE transit_budget SET circuit=?,ticket='',stamp=?,bucket=?,used=? WHERE slot=1 AND circuit='pending' AND ticket=?",
            trip ? 'blocked' : 'idle',ms,today,bucket === today ? used : 0,ticket);
          if (update.rowsWritten !== 1) throw Error();
          return {done:true};
        }
        if (circuit === 'pending' || circuit === 'blocked') return null;
        if (circuit !== 'idle' || ticket !== '') throw Error();
        const count = bucket === today ? used : 0;
        if (count === DAILY_LIMIT) return null;
        const id = crypto.randomUUID();
        const update = sql.exec(
          "UPDATE transit_budget SET bucket=?,used=?,ticket=?,stamp=?,circuit='pending' WHERE slot=1 AND circuit='idle' AND bucket=? AND used=?",
          today,count+1,id,ms,bucket,used);
        if (update.rowsWritten !== 1) throw Error();
        return {bucket:today,id,ms};
      });
      await this.storage.sync();
      return result ? Response.json(result) : new Response(null,{status:429});
    } catch { return new Response(null,{status:503}); }
  }
}

async function reserve(namespace) {
  const stub = namespace.getByName('transit-first-app-v1');
  const response = await stub.fetch(new Request('https://quota.invalid/reserve',{method:'POST'}));
  if (response.status === 429) return null;
  if (response.status !== 200 || response.redirected) throw Error();
  const {bucket,id,ms} = await response.json();
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) ||
      !Number.isSafeInteger(ms) || day(ms) !== bucket) throw Error();
  return {bucket,ms,async finish(trip) {
    const ack = await stub.fetch(new Request('https://quota.invalid/'+(trip?'trip':'finish'),
      {method:'POST',headers:{'x-ticket':id}}));
    if (ack.status !== 200 || ack.redirected || (await ack.json()).done !== true) throw Error();
  }};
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
        const attempt = await reserve(env.TRANSIT_BUDGET);
        if (!attempt) return reply(429);
        const {bucket,ms} = attempt;
        if (!active || day(Date.now()) !== bucket || Date.now() < ms) {
          await attempt.finish(false); // no dispatch
          return reply(503);
        }
        let limited = false, received = false;
        const route = createKakaoReferenceAdapter({
          enabled:true,restKey:env.KAKAO_REST_KEY,timeoutMs,
          async fetchImpl(url,options) {
            if (!active || sent || Date.now() < ms || day(Date.now()) !== bucket || !url.startsWith(endpoint+'?') ||
                options.method !== 'GET' || options.redirect !== 'error') throw Error();
            sent = true;
            const response = await transport(url,{...options,signal:controller.signal});
            received = true;
            limited = response.status === 429;
            // Feed other error statuses through the pinned adapter's bounded
            // error decoder too. They can never become a successful route.
            if (![200,400,429].includes(response.status))
              return new Response(response.body,{status:400,headers:response.headers});
            return response;
          }
        });
        const result = await route({city:'SEOUL',fromId,toId});
        const trip = limited || result?.reason === 'QUOTA_OR_RATE_LIMIT';
        // An ambiguous timeout or unreadable response leaves the persisted pending fence intact.
        if (!trip && (!active || result?.reason === 'TIMEOUT' ||
            (received && result?.reason === 'UNVERIFIED_OR_NETWORK_FAILURE'))) return reply(503);
        await attempt.finish(trip);
        if (trip || !sent || !active || result?.status !== 'REFERENCE_ONLY') return reply(503);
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
