// 創始人限定簽核公開台帳（程式側明示，不信任資料檔自報）。
// 2026-12-20 17:11 簽核範圍原為 5 筆；2026-12-30 founder 決定其中 4 筆
// 維持 HOLD：簽核不撤銷、不改寫，原 ID／來源紀錄／歷史 ICS UID 保存在
// 明確排除於公開產物的來源層 data/hold/founder-hold-source.json。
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
