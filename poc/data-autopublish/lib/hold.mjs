// Reused public HOLD hashes/fingerprints from the verified release code. No original IDs or private evidence.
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

