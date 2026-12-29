// 離線策略 B＋C（D015，2026-12-02）：公共快取只放公開資源。
// 快取版本由 chasing-v2 升為 chasing-v3，因為快取策略有變（新增私人請求排除規則）；
// 舊版 chasing-v2 由 activate 事件按 chasing-v\d+ 規則自動清除。
const CACHE_NAME = 'chasing-v84'; // HOLD artifact exclusion on PR #113 (v83): precached events/venues/catalog/index changed (4 HOLD events removed from precache payload), bump to v84; v81/v82/v83 are old caches deleted on activate after verify, never reuse/downgrade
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
  './assets/catalog.mjs','./assets/founder-approved.mjs','./data-layer/adapter.mjs','./data-layer/multi-artist.mjs','./data-layer/registry.mjs',
  './assets/r04.css',
  './assets/r04-integration.js',
  './assets/ui-v2-language.js',
  './assets/ui-v2-contract.js',
  './assets/ui-v2-coordination.css',
  './assets/ui-v2-coordination.js',
  './assets/venue-map.js',
  './assets/venue-map.css',
  './assets/travel.js',
  './assets/travel.css',
  './assets/fan-spots.js',
  './assets/fanhub-submit.js',
  './assets/cloud-favorites.js',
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
  './data/events.json',
  './data/groups.json',
  './data/venues.json',
  './data/fan-spots.json',
  './data/stage1-supplement.json'
];
const PRECACHE_ASSETS = [...CORE_ASSETS, ...DATA_ASSETS];

// 離線就緒驗證：快取必須含全部預快取資源，且 events.json 可解析、
// events 為非空陣列。數據不完整時 ready=false，絕不宣稱就緒。
async function verifyOfflineReady() {
  const missing = [];
  let eventCount = 0;
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const url of PRECACHE_ASSETS) {
      if (!(await cache.match(url))) missing.push(url);
    }
    const ev = await cache.match('./data/events.json');
    if (ev) {
      try {
        const data = await ev.clone().json();
        if (data && Array.isArray(data.events)) eventCount = data.events.length;
        if (!eventCount) missing.push('./data/events.json (empty events)');
      } catch { missing.push('./data/events.json (unparseable)'); }
    }
  } catch { missing.push('(cache unreadable)'); }
  return { type: 'CHASING_OFFLINE_READY', ready: missing.length === 0, cache: CACHE_NAME, eventCount, missing };
}

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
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
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const responses = [];
    for (const url of PRECACHE_ASSETS) {
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (!res || !res.ok) throw new Error('core asset failed: ' + url + ' ' + (res && res.status));
      // 數據載荷驗證：events 必須可解析且非空，否則整批放棄、保留舊版，
      // 絕不把空活動快照當成可離線就緒的新版啟用。
      if (url === './data/events.json') {
        let data = null;
        try { data = await res.clone().json(); } catch {}
        if (!data || !Array.isArray(data.events) || data.events.length === 0) {
          throw new Error('events payload invalid/empty, refusing atomic upgrade');
        }
      }
      responses.push([url, res]);
    }
    const cache = await caches.open(CACHE_NAME);
    try {
      for (const [url, res] of responses) await cache.put(url, res);
      // 寫入後逐一回讀驗證，缺一即整批回退。
      for (const url of PRECACHE_ASSETS) {
        if (!(await cache.match(url))) throw new Error('precache asset missing after put: ' + url);
      }
    } catch (err) {
      await caches.delete(CACHE_NAME).catch(() => {});
      throw err;
    }
  })().catch(async (err) => {
    // 抓取階段失敗時新 cache 可能尚未建立；確保不留半成品新 cache。
    await caches.delete(CACHE_NAME).catch(() => {});
    throw err;
  }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 啟用前再驗新 cache 完整；不完整就不刪舊 cache、不接管頁面。
    const cache = await caches.open(CACHE_NAME);
    for (const url of PRECACHE_ASSETS) {
      if (!(await cache.match(url))) throw new Error('refusing to activate incomplete cache, missing: ' + url);
    }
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
  // 開票節點不允許離線回退。
  if (url.pathname.endsWith('/data/tickets.json') || url.pathname.endsWith('/data/founder-approved.json')) { event.respondWith(fetch(req,{cache:'no-store'})); return; }

  // 頁面與共享行程優先從網路獲取，離線時使用最近快取。
  // 注意：快取時間不在 SW 記錄，由頁面在 localStorage（chasing-events-cached-at）
  // 記錄上次成功抓到 events.json 的時間並顯示給使用者。
  if (req.mode === 'navigate' || url.pathname.endsWith('/data/events.json') || url.pathname.endsWith('/data/groups.json') || url.pathname.endsWith('/data/venues.json') || url.pathname.endsWith('/data/fan-spots.json') || url.pathname.endsWith('/data/stage1-supplement.json')) {
    const isHome = req.mode === 'navigate' &&
      (url.pathname === new URL('./', self.registration.scope).pathname ||
       url.pathname === new URL('index.html', self.registration.scope).pathname);
    // 規範化快取鍵：根路徑與子路徑部署、帶 query 的數據請求都命中
    // 預快取的 scope 相對鍵，不依賴首次載入時的完整 URL。
    const dataKey = DATA_ASSETS.find((a) => url.pathname.endsWith(a.slice(1)));
    const cacheRequest = isHome ? './index.html' : (dataKey || req);
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      // 標識網路失敗時的舊回應，避免頁面誤將快取時間刷新。
      async function fallback(failure) {
        const cached = await cache.match(cacheRequest);
        if (!cached || isHome) return cached || failure;
        const headers = new Headers(cached.headers);
        headers.set('X-Chasing-Stale','1');
        return new Response(cached.body, { headers });
      }
      try {
        const response = await fetch(req, { cache: 'no-cache' });
        if (response.ok) {
          await cache.put(cacheRequest, response.clone()).catch(() => {});
          return response;
        }
        if (response.status < 500) return response;
        return fallback(response);
      } catch {
        return fallback(Response.error());
      }
    })());
    return;
  }

  // 靜態資源優先讀快取。能走到這裡的只剩同源公開靜態資源：
  // 私人請求已在上方顯式排除，跨域請求亦已放行，絕不會被寫入快取。
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => {
          if (req.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
    })
  );
});
