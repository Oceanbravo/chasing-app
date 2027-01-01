// 離線策略 B＋C（D015，2026-12-02）：公共快取只放公開資源。
// 快取版本由 chasing-v2 升為 chasing-v3，因為快取策略有變（新增私人請求排除規則）；
// 舊版 chasing-v2 由 activate 事件按 chasing-v\d+ 規則自動清除。
const CACHE_NAME = 'chasing-v99'; // Separate integrated catalog and calendar from v87 during install.
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './logo.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  // RC2 離線藝人索引，私人請求仍排除。
  './assets/catalog-v99.mjs','./assets/founder-approved-v99.mjs','./data-layer/adapter-v99.mjs','./data-layer/multi-artist-v99.mjs','./data-layer/registry-v99.mjs',
  './assets/r04.css',
  './assets/r04-integration-v99.js',
  './assets/ui-v2-language.js',
  './assets/ui-v2-contract.js',
  './assets/ui-v2-coordination.css',
  './assets/ui-v2-coordination.js',
  './assets/venue-map.js',
  './assets/venue-map.css',
  './assets/travel.js',
  './assets/travel.css',
  './assets/fan-spots-v99.js',
  './assets/fanhub-submit.js',
  './assets/cloud-favorites-v99.js',
  './assets/profile-cloud.js',
  './assets/event-tips.js',
  './assets/me-settings.js',
  './assets/fan-spots.css',
  './assets/code-entry.css',
  './assets/layout.css'
];
// 動態數據必須與核心資源同批原子預快取（REPAIR-03 根因修復）：
// 首次載入時頁面尚未被 SW 控制，頁面自己的 fetch 不會進快取；
// 若數據只靠 fetch handler 运行时缓存，首次在线后直接离线重开活动归零。
// tickets/founder-approved 刻意不預快取（開票節點不允許離線回退，見 fetch）。
const DATA_ASSETS = [
  './data/releases/v99/events.json',
  './data/groups.json',
  './data/venues.json',
  './data/fan-spots.json',
  './data/stage1-supplement.json'
];
const PRECACHE_ASSETS = [...CORE_ASSETS, ...DATA_ASSETS];
const SHELL = PRECACHE_ASSETS.filter(path=>path!=='./data/releases/v99/events.json');

// HOLD 身份守衛（與 assets/founder-approved.mjs 同一份 ID 雜湊名單，
// 經典 SW 不能 import 模組，故在此鏡像；一致性由
// tests/test-hold-sw-offline-fallback.mjs 逐字比對兩份名單）。
// 公開產物不含 HOLD 原 ID／UID；這裡也只有雜湊。邊界規則（PM11）：
// events.json 檢出 HOLD 列時整列隔離、只回傳／快取去 HOLD 後的乾淨
// 快照；其他文字載荷（index／venues／ICS／簽核檔等）檢出 HOLD 身份
// token 時整份拒絕，不回傳、不寫入新版快取，改回退上次乾淨快取，
// 無乾淨快取時回 503 離線／隔離提示。快取讀取同樣過守衛：已污染的
// events 條目自癒改寫為乾淨版，其他污染條目刪除，絕不原樣回退。
const HOLD_EVENT_ID_HASHES = [
  '22af50e10e78fdd8',
  'f082b580c891adb1',
  '17fd1e6a65156a01',
  '14c6d5462f0bf10a',
  'f0902589939ecacd', // 拆筆前舊別名身份
];
const HOLD_HASH_SET = new Set(HOLD_EVENT_ID_HASHES);
// 現行 HOLD ID 與舊別名的長度（token 預篩，避免逐字雜湊整份文件）。
const HOLD_ID_LENGTHS = [29, 43];

function holdEventIdHash(id) {
  // HOLD ID 為 ASCII；非 ASCII 字串不可能命中名單，直接回空。
  // ASCII 時逐字元雜湊與 founder-approved.mjs 的 UTF-8 版等價。
  if (typeof id !== 'string' || !id) return '';
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < id.length; i++) {
    const b = id.charCodeAt(i);
    if (b > 0x7f) return '';
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

function isHoldEventId(id) {
  return HOLD_HASH_SET.has(holdEventIdHash(id));
}

// 文字載荷是否含 HOLD 身份 token（原 ID，或 UID 形如 <id>@… 時 @ 前的
// token；token 後接 -/_ 後綴時也查前綴）。只認身份，不猜活動欄位。
function textHasHoldIdentity(text) {
  if (!text) return false;
  const tokens = text.match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) || [];
  for (const token of tokens) {
    for (const len of HOLD_ID_LENGTHS) {
      if (token.length === len && isHoldEventId(token)) return true;
      if (token.length > len && (token[len] === '-' || token[len] === '_')
        && isHoldEventId(token.slice(0, len))) return true;
    }
  }
  return false;
}

// 四場標題／來源 URL 文字指紋（鏡像 assets/founder-approved.mjs
// HOLD_TEXT_FINGERPRINTS，測試逐字比對）：只有標題或只有來源 URL 的
// 載荷同樣隔離／清除，不只認 ID。
const HOLD_TEXT_FINGERPRINTS = [
  { len: 10, h1: 'c0260410', h2: 'f62b6b9e' },
  { len: 10, h1: 'c02bf22f', h2: 'f6319bff' },
  { len: 12, h1: '3e43d15c', h2: 'c6f23fda' },
  { len: 12, h1: 'c260b47c', h2: '46ff8e56' },
  { len: 48, h1: '70235f0c', h2: '43ed11c8' },
  { len: 50, h1: '997372d5', h2: '4660967b' },
  { len: 52, h1: '88f7afa0', h2: '5eb70472' },
  { len: 53, h1: '16bee099', h2: 'aff162cd' },
  { len: 54, h1: '1e84d7c6', h2: '2af20570' },
  { len: 54, h1: '218db1a3', h2: '2e41e959' },
  { len: 56, h1: '8a7fa3e0', h2: '2e96d0ac' },
];
const HOLD_FP_GROUPS = (() => {
  const groups = new Map();
  for (const f of HOLD_TEXT_FINGERPRINTS) {
    if (!groups.has(f.len)) {
      let pow1 = 1, pow2 = 1;
      for (let i = 0; i < f.len - 1; i++) { pow1 = Math.imul(pow1, 131); pow2 = Math.imul(pow2, 137); }
      groups.set(f.len, { len: f.len, want: new Map(), prefilter: new Uint8Array(65536), pow1, pow2 });
    }
    const g = groups.get(f.len);
    const h1 = parseInt(f.h1, 16) | 0;
    g.want.set(h1, parseInt(f.h2, 16) | 0);
    g.prefilter[h1 & 0xffff] = 1;
  }
  return [...groups.values()];
})();
// 單趟同時滾動全部長度組；大文字結果 memoize（同一 index／events
// 內容在 install／activate／purge／verify 會被重掃，memo 避免重算）。
const HOLD_CONTENT_MEMO = new Map();
function textHasHoldFingerprint(text) {
  if (!text) return false;
  const t = String(text).toLowerCase().replace(/\s+/g, ' ');
  const states = HOLD_FP_GROUPS.map((g) => ({ g, h1: 0, h2: 0 }));
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i) + 1;
    for (const st of states) {
      const { g } = st;
      if (i >= g.len) {
        const out = t.charCodeAt(i - g.len) + 1;
        st.h1 = (Math.imul(st.h1 - Math.imul(out, g.pow1), 131) + c) | 0;
        st.h2 = (Math.imul(st.h2 - Math.imul(out, g.pow2), 137) + c) | 0;
      } else {
        st.h1 = (Math.imul(st.h1, 131) + c) | 0;
        st.h2 = (Math.imul(st.h2, 137) + c) | 0;
      }
      if (i >= g.len - 1 && g.prefilter[st.h1 & 0xffff] && g.want.get(st.h1) === st.h2) return true;
    }
  }
  return false;
}
function textHasHoldContent(text) {
  if (!text) return false;
  if (text.length > 4096) {
    const hit = HOLD_CONTENT_MEMO.get(text);
    if (hit !== undefined) return hit;
    const result = textHasHoldIdentity(text) || textHasHoldFingerprint(text);
    if (HOLD_CONTENT_MEMO.size >= 8) HOLD_CONTENT_MEMO.clear();
    HOLD_CONTENT_MEMO.set(text, result);
    return result;
  }
  return textHasHoldIdentity(text) || textHasHoldFingerprint(text);
}

function isTextLike(pathHint, response) {
  const type = (response && response.headers && response.headers.get
    && response.headers.get('content-type')) || '';
  if (/^(text\/|application\/(json|javascript|xml|manifest\+json))/.test(type)) return true;
  return /(\.html?|\.json|\.m?js|\.css|\.ics|\.webmanifest|\.txt|\.xml|\/)$/i.test(pathHint || '');
}

async function responseText(response) {
  try {
    if (!response || typeof response.clone !== 'function') return null;
    const copy = response.clone();
    if (!copy || typeof copy.text !== 'function') return null;
    return await copy.text();
  } catch { return null; }
}

function holdQuarantineResponse() {
  return new Response(JSON.stringify({ error: 'hold-quarantined', offline: true }), {
    status: 503,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Chasing-Hold-Quarantined': '1',
      'X-Chasing-Stale': '1',
    },
  });
}

function offlineResponse() {
  return new Response(JSON.stringify({ error: 'offline' }), {
    status: 503,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Chasing-Stale': '1',
    },
  });
}

// events.json 專用：解析後隔離 HOLD 列。乾淨原樣回傳（保留位元組）；
// 有 HOLD 列則回傳去 HOLD 的乾淨快照；解析失敗、去 HOLD 後為空、或
// 列外仍殘留 HOLD 身份 token 時回 null（整份拒絕，交回退邏輯）。
async function guardEventsResponse(response) {
  const text = await responseText(response);
  if (text === null) return response;
  let data = null;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || !Array.isArray(data.events) || data.events.length === 0) return null;
  const kept = data.events.filter((e) => !(e && isHoldEventId(e.id)));
  const quarantined = data.events.length - kept.length;
  if (!quarantined) return textHasHoldContent(text) ? null : response;
  if (!kept.length) return null;
  const cleanText = JSON.stringify({ ...data, events: kept });
  if (textHasHoldContent(cleanText)) return null;
  const headers = new Headers(response.headers || {});
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('etag');
  headers.set('Content-Type', 'application/json');
  headers.set('X-Chasing-Hold-Quarantined', String(quarantined));
  return new Response(cleanText, { status: response.status || 200, headers });
}

// 統一守衛：合格回傳可回傳／可快取的 response（events 可能已被
// 淨化），不合格回 null。二進位資源（圖示等）不掃描。
async function guardResponse(pathHint, response) {
  if (!response) return null;
  if ((pathHint || '').endsWith('/data/releases/v99/events.json') || pathHint === './data/releases/v99/events.json') {
    return guardEventsResponse(response);
  }
  if (!isTextLike(pathHint, response)) return response;
  const text = await responseText(response);
  if (text === null) return response;
  // JS/CSS 程式資產只查身份 token（標題／URL 指紋由構建閘門對全部
  // 產物把關）；HTML/JSON/ICS 等數據載荷查完整指紋。
  const hit = /\.(m?js|css)$/i.test(pathHint || '')
    ? textHasHoldIdentity(text) : textHasHoldContent(text);
  return hit ? null : response;
}

// 快取讀取守衛：污染的 events 條目改寫為乾淨版後回傳；其他污染條目
// 刪除並回 null，讓呼叫端走網路或離線提示，絕不原樣回退污染內容。
async function guardedCacheMatch(cache, key, pathHint) {
  const cached = await cache.match(key);
  if (!cached) return null;
  const guarded = await guardResponse(pathHint, cached);
  if (!guarded) {
    if (typeof cache.delete === 'function') await cache.delete(key).catch(() => {});
    return null;
  }
  if (guarded !== cached && typeof cache.put === 'function') {
    await cache.put(key, guarded.clone()).catch(() => {});
  }
  return guarded;
}

// 污染快取實際移除（R02 P0-2）：fetch 攔截不夠，Cache Storage 條目
// 本身必須刪／改寫，否則 caches.match 仍可直接讀出舊簽核 5 筆或
// 189 筆 events。掃描指定快取（預設全部）的每個條目：events 就地
// 改寫乾淨快照；其他污染文字條目刪除，並嘗試向網路重抓乾淨版回填
// 同一鍵（503／離線／回退污染時保持刪除）。同源限定、二進位不掃。
async function purgePollutedCaches({ onlySuffix = null, backfill = true } = {}) {
  const result = { scanned: 0, healed: 0, purged: 0, backfilled: 0 };
  let names = [];
  try { names = await caches.keys(); } catch { return result; }
  for (const name of names) {
    let cache;
    try { cache = await caches.open(name); } catch { continue; }
    if (!cache || typeof cache.keys !== 'function') continue;
    let keys = [];
    try { keys = await cache.keys(); } catch { continue; }
    for (const key of keys) {
      const keyUrl = String((key && key.url) || key);
      let pathname = keyUrl;
      try {
        const u = new URL(keyUrl, self.registration.scope);
        if (u.origin !== self.location.origin) continue;
        pathname = u.pathname;
      } catch { /* 相對鍵照字面 */ }
      if (onlySuffix && !pathname.endsWith(onlySuffix)) continue;
      let raw;
      try { raw = await cache.match(key); } catch { continue; }
      if (!raw) continue;
      result.scanned++;
      if (!isTextLike(pathname, raw)) continue;
      const text = await responseText(raw);
      const polluted = text !== null && (/\.(m?js|css)$/i.test(pathname)
        ? textHasHoldIdentity(text) : textHasHoldContent(text));
      if (!polluted) continue;
      const guarded = await guardResponse(pathname, raw);
      if (guarded && guarded !== raw) {
        await cache.put(key, guarded.clone()).catch(() => {});
        result.healed++;
        continue;
      }
      if (guarded) continue; // 理論上不會：含 HOLD 內容必被守衛拒或淨化
      await cache.delete(key).catch(() => {});
      result.purged++;
      if (backfill) {
        try {
          const res = await fetch(keyUrl, { cache: 'no-store' });
          if (res && res.ok) {
            const clean = await guardResponse(pathname, res);
            if (clean) {
              await cache.put(key, clean.clone()).catch(() => {});
              result.backfilled++;
            }
          }
        } catch { /* 503／離線：保持刪除 */ }
      }
    }
  }
  return result;
}

// 離線就緒驗證：快取必須含全部預快取資源、全部通過 HOLD 守衛，
// 且 events.json 可解析、events 為非空陣列。數據不完整或含 HOLD
// 身份時 ready=false，絕不宣稱就緒；污染的 events 條目在此自癒
// 改寫為乾淨版，其他污染條目刪除並計入 missing。
async function verifyOfflineReady() {
  // 就緒查詢同時實際清理全部快取的污染條目（不只回報）。
  const purge = await purgePollutedCaches().catch(() => null);
  const missing = [];
  let eventCount = 0;
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const url of PRECACHE_ASSETS) {
      const guarded = await guardedCacheMatch(cache, url, url);
      if (!guarded) { missing.push(url); continue; }
      if (url === './data/releases/v99/events.json') {
        try {
          const data = await guarded.clone().json();
          if (data && Array.isArray(data.events)) eventCount = data.events.length;
          if (!eventCount) missing.push('./data/releases/v99/events.json (empty events)');
        } catch { missing.push('./data/releases/v99/events.json (unparseable)'); }
      }
    }
  } catch { missing.push('(cache unreadable)'); }
  return { type: 'CHASING_OFFLINE_READY', ready: missing.length === 0, cache: CACHE_NAME, eventCount, missing, purge };
}

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if(event.data.type==='CHASING_GENERATION' && event.ports[0]) event.ports[0].postMessage('gen-454d511b828077e5eebf398268f80da739a3bbe2d5a255dd0bf54ec85799bcba');
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data.type === 'CHASING_PURGE_POLLUTED_CACHE') {
    const reply = (msg) => {
      if (event.ports && event.ports[0]) event.ports[0].postMessage(msg);
      else if (event.source) event.source.postMessage(msg);
    };
    const run = purgePollutedCaches().then((purge) => reply({ type: 'CHASING_CACHE_PURGED', cache: CACHE_NAME, purge }));
    if (event.waitUntil) event.waitUntil(run);
  }
  if (event.data.type === 'CHASING_OFFLINE_READY_QUERY') {
    const reply = (msg) => {
      if (event.ports && event.ports[0]) event.ports[0].postMessage(msg);
      else if (event.source) event.source.postMessage(msg);
    };
    if (event.waitUntil) event.waitUntil(verifyOfflineReady().then(reply));
    else verifyOfflineReady().then(reply);
  }
});

// 原子升級：逐一抓取並驗證全部核心資源（HTTP ok）後才寫入新 cache；
// 任一失敗（例如 503）整批放棄、刪掉未完成的新 cache 並讓 install 失敗，
// 舊版 SW 與舊 cache 原封不動繼續服務。install 階段絕不 skipWaiting：
// 新版只在頁面提示後由使用者確認（SKIP_WAITING 訊息）或舊分頁全關後啟用。
// Move already-open legacy windows onto the online reader even if
// atomic offline provisioning fails. Never mark that failed install ready.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // 先實際清理既有全部快取（舊 v81-v85 與人工預置條目），再抓預快取。
    // 即使後續預快取 503 導致升級失敗、舊 SW 未換代，清理的副作用
    // 已落盤：舊快取只剩乾淨 events／乾淨或已刪的簽核條目，舊 SW
    // 離線也取不回 189／5 筆。從未收到本 SW 的離線客戶端不在此列。
    await purgePollutedCaches().catch(() => {});
    const responses = [];
    for (const url of SHELL) {
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if(url==='./'||url==='./index.html'){
        const h=await crypto.subtle.digest('SHA-256',await res.clone().arrayBuffer());
        if(Array.from(new Uint8Array(h),n=>n.toString(16).padStart(2,'0')).join('')!=='2733b6aede88ad2e8f1d9ae0e2d70d9656db21f4853a7f1faaf33e2f68a5375c')throw Error('shell mismatch');
      }
      if (!res || !res.ok) throw new Error('core asset failed: ' + url + ' ' + (res && res.status));
      // HOLD 邊界（PM11）：回退的舊版載荷（例如 189 筆含 4 HOLD 的
      // events）不得原樣進新版快取。events 先隔離 HOLD 列、只快取
      // 乾淨快照；其他文字載荷含 HOLD 身份即整批放棄、保留舊版。
      const guarded = await guardResponse(url, res);
      if (!guarded) throw new Error('hold-quarantined precache asset, refusing atomic upgrade: ' + url);
      // HTTP/1.x 背壓修復：逐資產先 materialize body 再存入，釋放連線，
      // 避免未消費 response 佔滿連線池導致 install 卡在第六資源。
      if (typeof guarded.arrayBuffer === 'function') { const buf = await guarded.arrayBuffer(); responses.push([url, new Response(buf, { status: guarded.status, statusText: guarded.statusText, headers: guarded.headers })]); } else responses.push([url, guarded]);
    }
    const cache = await caches.open(CACHE_NAME);
    try {
      for (const [url, res] of responses) await cache.put(url, res);
      // 寫入後逐一回讀驗證，缺一即整批回退。
      for (const url of SHELL) {
        if (!(await cache.match(url))) throw new Error('precache asset missing after put: ' + url);
      }
    } catch (err) {
      await caches.delete(CACHE_NAME).catch(() => {});
      throw err;
    }
    // A verified copy is optional. Never substitute rows from another release.
    try {
      const key='./data/releases/v99/events.json';
      const res=await fetch(new Request(key,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4000)}));
      if(res.ok&&res.headers.get('Content-Type')?.startsWith('application/json')){
        const hash=await crypto.subtle.digest('SHA-256',await res.clone().arrayBuffer());
        if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')==='5a2289d5afe11b7f7c32d7205a3fcd7771ad628d22df410778f501918eea7160'&&await guardResponse(key,res.clone()))await cache.put(key,res);
      }
    } catch {}
    // Wait for explicit SKIP_WAITING or all previous clients to close.
  })().catch(async (err) => {
    // 抓取階段失敗時新 cache 可能尚未建立；確保不留半成品新 cache。
    await caches.delete(CACHE_NAME).catch(() => {});
    throw err;
  }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 啟用前再驗新 cache 完整且通過 HOLD 守衛；不完整或含 HOLD
    // 身份就不刪舊 cache、不接管頁面，並刪掉污染的新 cache，避免
    // 舊版 SW 的全域 caches.match 撈到它。污染的 events 條目先
    // 自癒為乾淨版再啟用，舊 cache 仍在刪舊步驟才清除。
    const cache = await caches.open(CACHE_NAME);
    for (const url of SHELL) {
      const raw = await cache.match(url);
      if (!raw) throw new Error('refusing to activate incomplete cache, missing: ' + url);
      const guarded = await guardResponse(url, raw);
      if (!guarded) {
        await caches.delete(CACHE_NAME).catch(() => {});
        throw new Error('refusing to activate hold-quarantined cache: ' + url);
      }
      if (guarded !== raw) await cache.put(url, guarded.clone());
    }
    // 啟用時再掃全部快取（含非 chasing 命名的預置快取）實際移除污染
    // 條目，然後才刪舊 chasing-v* 整包。
    await purgePollutedCaches().catch(() => {});
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => /^chasing-v\d+$/.test(k) && k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
    const state = await verifyOfflineReady();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => []);
    for (const c of clients) c.postMessage(state);
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 私人／敏感請求顯式排除，絕不進入公共快取（D015 資料隔離）。
  // 現有的同源檢查已擋掉跨域 Supabase 請求，這裡再加一道防線：同源路徑若帶有
  // auth／token／supabase 等字樣、屬於私人 API（/api/），或請求帶有 Authorization
  // 標頭，一律不攔截、不快取，直接放行給網路處理。私人訊息、Auth 憑證及其他
  // 帳號敏感資料永遠不寫入 Service Worker 快取。
  if (
    req.headers.has('Authorization') ||
    url.pathname.startsWith('/api/') ||
    /(^|[/._?&=-])(supabase|auth|token|password|session|private)([/._?&=-]|$)/i.test(url.pathname + ' ' + url.search)
  ) return;

  if (url.origin !== self.location.origin) return;
  if(url.pathname.endsWith('/data/releases/v99/events.json')||url.pathname.endsWith('/data/events.json')||url.pathname.endsWith('/assets/catalog.mjs')||url.pathname.includes('/calendar/'))return;
  // 開票節點不允許離線回退；回退的舊版簽核檔若含 HOLD 身份，整份
  // 隔離回 503，不把 HOLD 列交給訪客（頁面據此只顯示 legacy）。
  if (url.pathname.endsWith('/data/tickets.json') || url.pathname.endsWith('/data/founder-approved.json')) {
    event.respondWith((async () => {
      // 先實際移除各快取中同路徑的污染條目（預置舊簽核），再走網路。
      const suffix = url.pathname.endsWith('/data/founder-approved.json')
        ? '/data/founder-approved.json' : '/data/tickets.json';
      await purgePollutedCaches({ onlySuffix: suffix }).catch(() => {});
      try {
        const response = await fetch(req, { cache: 'no-store' });
        const guarded = await guardResponse(url.pathname, response);
        return guarded || holdQuarantineResponse();
      } catch {
        return offlineResponse();
      }
    })());
    return;
  }

  // 頁面與共享行程優先從網路獲取，離線時使用最近快取。
  // 注意：快取時間不在 SW 記錄，由頁面在 localStorage（chasing-events-cached-at）
  // 記錄上次成功抓到 events.json 的時間並顯示給使用者。
  if (req.mode === 'navigate' || url.pathname.endsWith('/data/releases/v99/events.json') || url.pathname.endsWith('/data/groups.json') || url.pathname.endsWith('/data/venues.json') || url.pathname.endsWith('/data/fan-spots.json') || url.pathname.endsWith('/data/stage1-supplement.json')) {
    const isHome = req.mode === 'navigate' &&
      (url.pathname === new URL('./', self.registration.scope).pathname ||
       url.pathname === new URL('index.html', self.registration.scope).pathname);
    // 規範化快取鍵：根路徑與子路徑部署、帶 query 的數據請求都命中
    // 預快取的 scope 相對鍵，不依賴首次載入時的完整 URL。
    if(isHome){
      event.respondWith(caches.open(CACHE_NAME).then(cache=>cache.match('./index.html')).then(r=>r||offlineResponse()));
      return;
    }
    const dataKey = DATA_ASSETS.find((a) => url.pathname.endsWith(a.slice(1)));
    const cacheRequest = isHome ? './index.html' : (dataKey || req);
    event.respondWith((async () => {
      // 數據請求先實際清理各快取同路徑污染條目（events 就地淨化）。
      if (dataKey) await purgePollutedCaches({ onlySuffix: dataKey.slice(1) }).catch(() => {});
      const cache = await caches.open(CACHE_NAME);
      const pathHint = isHome ? './index.html' : (dataKey || url.pathname);
      // 標識網路失敗時的舊回應，避免頁面誤將快取時間刷新。回退只用
      // 通過 HOLD 守衛的乾淨快取；污染條目已被 guardedCacheMatch
      // 淨化或刪除，無乾淨快取時回原失敗或 503 隔離／離線提示。
      async function fallback(failure) {
        const cached = await guardedCacheMatch(cache, cacheRequest, pathHint);
        if (!cached) return failure;
        if (isHome) return cached;
        const headers = new Headers(cached.headers);
        headers.set('X-Chasing-Stale','1');
        return new Response(cached.body, { status: cached.status || 200, headers });
      }
      try {
        const response = await fetch(req, { cache: 'no-cache' });
        // HOLD 邊界（PM11）：200 回退載荷也先過守衛。events 隔離
        // HOLD 列後回傳並快取乾淨版；其他載荷含 HOLD 身份則不回傳、
        // 不寫快取，保留上次乾淨資料走 stale 回退。
        const guarded = await guardResponse(pathHint, response);
        if (!guarded) return fallback(holdQuarantineResponse());
        if (guarded.ok) {
          await cache.put(cacheRequest, guarded.clone()).catch(() => {});
          return guarded;
        }
        if (guarded.status < 500) return guarded;
        return fallback(guarded);
      } catch {
        return fallback(offlineResponse());
      }
    })());
    return;
  }

  // 靜態資源優先讀快取。能走到這裡的只剩同源公開靜態資源：
  // 私人請求已在上方顯式排除，跨域請求亦已放行，絕不會被寫入快取。
  // 只讀新版快取（不全域 caches.match，避免撈到舊版污染條目），
  // 快取與網路回應都先過 HOLD 守衛才回傳／寫入（ICS 等文字載荷
  // 含 HOLD UID 即整份隔離回 503，不進訪客響應或新版快取）。
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await guardedCacheMatch(cache, req, url.pathname);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      const guarded = await guardResponse(url.pathname, res);
      if (!guarded) return holdQuarantineResponse();
      if (guarded.ok) await cache.put(req, guarded.clone()).catch(() => {});
      return guarded;
    } catch {
      if (req.mode === 'navigate') {
        const home = await guardedCacheMatch(cache, './index.html', './index.html');
        if (home) return home;
      }
      return offlineResponse();
    }
  })());
});
