// 創始人限定簽核台帳（程式側明示，不信任資料檔自報）。
// 2026-12-20 17:11 簽核 aespa 四場事實與 NAYEON（拆筆後 5 筆；2026-12-24 創始人確認拆四筆在簽核範圍內）；其餘 PENDING／ALLOW 台帳不變，
// KBS 不在內。資料檔多一筆、少一筆、id／proof／顯示列不符 → 整份不採用
// （legacy 照常顯示，不白屏），日後往檔案塞第三筆也進不來。
import { validateEvent } from '../data-layer/multi-artist.mjs';

export const FOUNDER_DECISION = Object.freeze({
  decisionId: 'FOUNDER-20261220-AESPA-NAYEON',
  decidedBy: 'founder',
  decidedAt: '2026-12-20T17:11:00+08:00',
  scope: 'public',
});

// decisionId → 恰好這 5 個 eventId（連同顯示列的 star／date，防同 id 換內容）。
// 2026-12-21 清假輪候選：aespa 四場拆筆（原簽核的四場事實）。2026-12-24 創始人確認拆四筆在簽核範圍內。
export const FOUNDER_LEDGER = Object.freeze({
  'aespa-20270306-synk-complaexity-japan-tokyo': Object.freeze({ star: 'aespa', date: '2027-03-06' }),
  'aespa-20270307-synk-complaexity-japan-tokyo': Object.freeze({ star: 'aespa', date: '2027-03-07' }),
  'aespa-20270403-synk-complaexity-japan-osaka': Object.freeze({ star: 'aespa', date: '2027-04-03' }),
  'aespa-20270404-synk-complaexity-japan-osaka': Object.freeze({ star: 'aespa', date: '2027-04-04' }),
  'nayeon-mg-tokyo-20270123': Object.freeze({ star: 'TWICE', date: '2027-01-23' }),
});

const sameProof = (p) => p && Object.keys(FOUNDER_DECISION).every((k) => p[k] === FOUNDER_DECISION[k]);

// 整份校驗簽核檔；合格回傳內部活動陣列（仍須經 updatePublicCatalog 的
// ALLOW＋台帳閘門），不合格回傳 null。
export function validateFounderApproved(data) {
  if (!data || typeof data !== 'object' || !sameProof(data) || !Array.isArray(data.events)) return null;
  const ids = data.events.map((e) => e?.eventId);
  if (ids.length !== Object.keys(FOUNDER_LEDGER).length
    || new Set(ids).size !== ids.length
    || !ids.every((id) => Object.hasOwn(FOUNDER_LEDGER, id))) return null;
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
