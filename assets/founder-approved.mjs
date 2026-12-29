// 創始人限定簽核公開台帳（程式側明示，不信任資料檔自報）。
// 2026-12-20 17:11 簽核範圍原為 5 筆；2026-12-30 founder 決定其中 4 筆
// 維持 HOLD：簽核不撤銷、不改寫，原 ID／來源紀錄／歷史 ICS UID 只保存在
// 私有證據倉的留存包，不進公開候選倉／公開產物（2026-12-30 R02 遷移）。
// 公開台帳因此只剩已放行的 NAYEON 1 筆；HOLD 身份只以 ID 雜湊守衛，
// 公開產物不含 HOLD 原 ID、UID 或任何活動欄位。同一份守衛供列表、
// 票務、日曆 ICS、離線恢復與發布構建共用，避免各處名單漂移。
import { validateEvent } from '../data-layer/multi-artist.mjs';

export const FOUNDER_DECISION = Object.freeze({
  decisionId: 'FOUNDER-20261220-AESPA-NAYEON',
  decidedBy: 'founder',
  decidedAt: '2026-12-20T17:11:00+08:00',
  scope: 'public',
});

// HOLD 身份守衛：FNV-1a 64-bit ID 雜湊（僅作身份比對，不是安全邊界；
// 原 ID 與雜湊的對照只在來源層／私有證據）。含拆筆前的舊收藏／連結
// 別名 1 個，舊身份解析為 HOLD 佔位，不顯示內容、不遷移到公開 ID。
export const FOUNDER_HOLD_COUNT = 4;
export const HOLD_EVENT_ID_HASHES = Object.freeze([
  '22af50e10e78fdd8',
  'f082b580c891adb1',
  '17fd1e6a65156a01',
  '14c6d5462f0bf10a',
  'f0902589939ecacd', // 拆筆前舊別名身份
]);
const HOLD_HASH_SET = new Set(HOLD_EVENT_ID_HASHES);

// 四場標題／短標題／來源 URL／票務 URL 的文字指紋（正規化：小寫＋空白
// 摺疊；雙 32 位多項式滾動雜湊＋長度，公開產物不含原文）。只按 ID／UID
// 檢測會漏出「只有標題或只有來源 URL」的產物，故構建、SW 與頁面快取
// 清理共用這份指紋做子字串檢測（與 sw.js 鏡像一致，測試逐字比對）。
export const HOLD_TEXT_FINGERPRINTS = Object.freeze([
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
].map((f) => Object.freeze(f)));

export function normalizeHoldText(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ');
}

// 文字是否含任一 HOLD 標題／來源 URL 指紋（子字串，滾動雜湊）。
// h1 低 16 位布爾預篩、命中才查表，避免逐窗 Map 查詢拖慢 SW 守衛。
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
export function textHasHoldFingerprint(text) {
  if (!text) return false;
  const t = normalizeHoldText(text);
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

// 文字是否含 HOLD 身份 token（原 ID 或 UID 的 @ 前 token，含 -/_ 後綴前綴）。
export function textHasHoldIdentity(text) {
  if (!text) return false;
  const tokens = String(text).match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) || [];
  for (const token of tokens) {
    for (const len of [29, 43]) {
      if (token.length === len && isHoldEventId(token)) return true;
      if (token.length > len && (token[len] === '-' || token[len] === '_')
        && isHoldEventId(token.slice(0, len))) return true;
    }
  }
  return false;
}

export function textHasHoldContent(text) {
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

export function holdEventIdHash(id) {
  if (typeof id !== 'string' || !id) return '';
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(id)) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

export function isHoldEventId(id) {
  return HOLD_HASH_SET.has(holdEventIdHash(id));
}

// 供 index.html 經典腳本與其他經典資產共用同一份守衛（模組載入後設定）。
globalThis.ChasingHold = Object.freeze({
  isHoldEventId,
  holdEventIdHash,
  textHasHoldContent,
  count: FOUNDER_HOLD_COUNT,
});

// decisionId → 公開放行 eventId（連同顯示列 star／date，防同 id 換內容）。
// HOLD 4 筆不在此台帳：它們不是被撤簽，而是暫緩公開；往公開檔塞入
// HOLD 列或任何額外列，整份簽核檔不採用。
export const FOUNDER_LEDGER = Object.freeze({
  'nayeon-mg-tokyo-20270123': Object.freeze({ star: 'TWICE', date: '2027-01-23' }),
});

const sameProof = (p) => p && Object.keys(FOUNDER_DECISION).every((k) => p[k] === FOUNDER_DECISION[k]);

// 整份校驗公開簽核檔；合格回傳內部活動陣列（仍須經 updatePublicCatalog
// 的 ALLOW＋台帳閘門），不合格回傳 null。
export function validateFounderApproved(data) {
  if (!data || typeof data !== 'object' || !sameProof(data) || !Array.isArray(data.events)) return null;
  const ids = data.events.map((e) => e?.eventId);
  if (ids.length !== Object.keys(FOUNDER_LEDGER).length
    || new Set(ids).size !== ids.length
    || !ids.every((id) => Object.hasOwn(FOUNDER_LEDGER, id))
    || ids.some((id) => isHoldEventId(id))) return null;
  for (const e of data.events) {
    const row = e.legacy;
    if (e.admission !== 'ALLOW' || !sameProof(e.admissionProof) || !validateEvent(e).ok) return null;
    // 顯示列本身不帶 admission（離線恢復會把併後陣列當公開快照重驗）。
    if (!row || typeof row !== 'object' || row.id !== e.eventId
      || 'admission' in row || 'admissionProof' in row
      || row.star !== FOUNDER_LEDGER[e.eventId].star
      || row.date !== FOUNDER_LEDGER[e.eventId].date
      || typeof row.title !== 'string' || !row.title.trim()) return null;
  }
  return data.events;
}

// UI 投影：solo 活動以成員所屬團歸頁／篩選（僅供顯示歸屬，內部資料仍 solo，
// 不宣稱全團出演；與 data-layer filterByFollowed 同原則）。
export function uiArtistIds(event, artists) {
  const ids = [...(event.artistIds ?? [])];
  for (const memberId of event.memberIds ?? []) {
    const owner = (artists ?? []).find((a) => (a.members ?? []).some((m) => m.id === memberId));
    if (owner && !ids.includes(owner.id)) ids.push(owner.id);
  }
  return ids;
}

// 污染快取實際移除（R02 P0-2）：fetch 攔截擋回應不夠，人工預置或舊版
// 留下的 Cache Storage 條目仍可被 caches.match 直接讀出。頁面每次載入
// 本模組即掃描全部快取：events 污染條目就地改寫為去 HOLD 的乾淨快照；
// 其他文字條目（舊簽核 5 筆、ICS、index 等）刪除後嘗試以網路乾淨版
// 回填同一鍵，抓不到乾淨版就保持刪除（移除優先於可用性）。只處理
// 同源條目；二進位條目不掃描。回傳計數供驗證，不宣稱遠端清除：
// 一直離線、從未收到新版頁面／SW 的客戶端不會執行這段程式。
export async function purgePollutedCaches(cacheStorage, fetchFn, baseUrl) {
  const result = { scanned: 0, healed: 0, purged: 0, backfilled: 0, caches: [] };
  const storage = cacheStorage || globalThis.caches;
  if (!storage || typeof storage.keys !== 'function') return result;
  const doFetch = fetchFn || (typeof fetch === 'function' ? fetch : null);
  const origin = (() => {
    try { return new URL(baseUrl || globalThis.location?.href || '').origin; } catch { return null; }
  })();
  for (const name of await storage.keys()) {
    let cache;
    try { cache = await storage.open(name); } catch { continue; }
    if (!cache || typeof cache.keys !== 'function') continue;
    let keys = [];
    try { keys = await cache.keys(); } catch { continue; }
    for (const key of keys) {
      const keyUrl = String(key?.url || key);
      let pathname = keyUrl;
      try {
        const u = new URL(keyUrl, baseUrl || globalThis.location?.href);
        if (origin && u.origin !== origin) continue;
        pathname = u.pathname;
      } catch { /* 相對鍵照字面判斷 */ }
      let raw;
      try { raw = await cache.match(key); } catch { continue; }
      if (!raw) continue;
      result.scanned++;
      const type = raw.headers?.get?.('content-type') || '';
      const textLike = /^(text\/|application\/(json|javascript|xml|manifest\+json))/.test(type)
        || /(\.html?|\.json|\.m?js|\.css|\.ics|\.webmanifest|\.txt|\.xml|\/)$/i.test(pathname);
      if (!textLike) continue;
      let text = null;
      try { text = await raw.clone().text(); } catch { continue; }
      if (!textHasHoldContent(text)) continue;
      if (pathname.endsWith('/data/events.json')) {
        let healed = null;
        try {
          const data = JSON.parse(text);
          const kept = (data.events || []).filter((e) => !(e && isHoldEventId(e.id)));
          if (kept.length) {
            const cleanText = JSON.stringify({ ...data, events: kept });
            if (!textHasHoldContent(cleanText)) {
              healed = new Response(cleanText, {
                status: 200, headers: { 'Content-Type': 'application/json' },
              });
            }
          }
        } catch { healed = null; }
        if (healed) {
          await cache.put(key, healed).catch(() => {});
          result.healed++;
          continue;
        }
      }
      await cache.delete(key).catch(() => {});
      result.purged++;
      // 回填乾淨版：向網路重抓同一 URL，過守衛才寫回同一鍵。
      if (doFetch) {
        try {
          const res = await doFetch(keyUrl, { cache: 'no-store' });
          if (res && res.ok) {
            const body = await res.clone().text();
            if (!textHasHoldContent(body)) {
              await cache.put(key, res).catch(() => {});
              result.backfilled++;
            }
          }
        } catch { /* 離線／503：保持刪除，不回填污染 */ }
      }
    }
    result.caches.push(name);
  }
  return result;
}

// 頁面載入自動清理（Node／構建環境無 caches 時不執行）。
if (typeof globalThis.caches !== 'undefined'
  && typeof globalThis.location !== 'undefined'
  && /^https?:$/.test(globalThis.location.protocol || '')) {
  globalThis.__CHASING_CACHE_PURGE__ = purgePollutedCaches().catch(() => null);
}
