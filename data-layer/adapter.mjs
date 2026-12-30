// CHASING Dot／Codex adapter R02 —— 資料層 → UI catalog
// 版本化：adapterVersion 2.0.0。UI 只認這裡輸出的形狀，不直接碰內部欄位。
// 整合方式：由 Codex 在共用檔合成時引入（見 INTERFACE.md），本模組不改 index.html。

import { REGISTRY } from "./registry.mjs";
import { FOUNDER_LEDGER } from "../assets/founder-approved.mjs";
import { ADMISSION, CONTRACT_VERSION, EVENT_ID_RE, legacyToEvent, publicOutput, validateEvent } from "./multi-artist.mjs";

export const ADAPTER_VERSION = "2.0.0";

// 舊 data/events.json（{events:[...]}）→ 內部活動陣列，ID 原樣、admission=legacy。
export function fromLegacyEventsJson(data) {
  return (data?.events ?? []).map(legacyToEvent);
}

// UI catalog 形狀（與 U01 測試所用 ui catalog 對齊）：
// {
//   adapterVersion, contractVersion, registryVersion,
//   artists: [{ id, name, type, parentId, followable, memberIds, members:[{id,name,artistId}] }],
//   events:  [{ eventId, artistIds, memberIds, title, status, dateStart, dateEnd,
//               sessions:[{sessionId,date,startTime,timezone,venue,city}],
//               venue, city, sources, admission, legacy? }],
//   withheld: [{ eventId, reason }]   // 被准入閘門擋下的，逐筆可稽核，不靜默消失
// }
// 注意：預設不含 legacy。前端要顯示舊 155 筆必須明示 includeLegacyPublished:true；
// ALLOW 活動必須同時提供 admissionLedger，否則 fail-closed（見 multi-artist.mjs）。
export function toUiCatalog(
  events,
  { registry = REGISTRY, includeLegacyPublished = false, admissionLedger = null } = {},
) {
  const { events: published, withheld } = publicOutput(events, { includeLegacyPublished, admissionLedger });
  const memberByIdMap = new Map(
    registry.members.map((m) => [m.memberId, { id: m.memberId, name: m.stageName.en, artistId: m.artistId }]),
  );
  return {
    adapterVersion: ADAPTER_VERSION,
    contractVersion: CONTRACT_VERSION,
    registryVersion: registry.registryVersion,
    artists: registry.artists.map((a) => ({
      id: a.artistId,
      name: a.name.en,
      type: a.type,
      parentId: a.parentArtistId,
      followable: a.followable,
      memberIds: [...a.memberIds],
      members: a.memberIds.map((id) => memberByIdMap.get(id)).filter(Boolean),
    })),
    events: published.map((e) => ({
      eventId: e.eventId,
      artistIds: [...e.artistIds],
      memberIds: [...e.memberIds],
      title: e.title,
      status: e.status,
      dateStart: e.dateStart,
      dateEnd: e.dateEnd,
      sessions: e.sessions.map((s) => ({ ...s })),
      venue: e.venue,
      city: e.city,
      sources: e.sources.map((s) => ({ ...s })),
      admission: e.admission,
      ...(e.legacy ? { legacy: e.legacy } : {}),
    })),
    withheld,
  };
}

// ---------------------------------------------------------------- 動態公開快照更新
// RC2-CLOSURE P0-1（Codex+Muse）：運行期筆數必須來自「已驗證的公開 loader 資料」，
// 155 只是回歸基線，不是上限／切片長度。本函數是資料層這一半：驗證整份快照後
// 才產生新 catalog；任何一項不合格就原樣保留舊合法索引（同一個物件參照），
// 絕不半套用、絕不清空。catalog.mjs 的 update()（Codex 線）改呼叫本函數，
// 不得再寫死 155 或自行切片。
//
// 准入 fail-closed 界線（禁止未核准來源借 legacy 繞入）：
// - legacy 身份只授予 sourceId 恰為 PUBLISHED_SNAPSHOT_SOURCE_ID 的快照，
//   即既有公開 loader 取得的 data/events.json；呼叫端不得把候選／採集結果
//   包上這個 sourceId（來源真偽由 loader 的同源固定路徑保證，本層驗形狀與一致性）。
// - 快照條目若自帶 admission／admissionProof（內部候選形狀）→ 整份拒絕。
// - internalEvents 自稱 LEGACY 一律擋下；PENDING／EXCLUDE 擋下；
//   ALLOW 仍須完整 proof + PM 台帳（見 publicOutput）。准入不因本修復放寬。
export const PUBLISHED_SNAPSHOT_SOURCE_ID = "legacy-events-json";

// A signed record can still be on publication hold. Keep this decision
// independent of the immutable proof and apply it before projecting a row.
const heldDates = new Set(Object.values(FOUNDER_LEDGER)
  .filter(entry => entry.star === 'aespa').map(entry => entry.date));
const withdrawn = new Set([
  'ive-sg-1223', 'ive-minive-hk-1204',
  'auto-berriz-cal-6b07a23690ffb213e402bf5d', 'auto-berriz-cal-6b18bbf102675887c25a518c',
]);
export function publicationBlock(row) {
  const id = String(row?.id ?? row?.eventId ?? '').trim().toLowerCase();
  if (withdrawn.has(id)) return 'HISTORICAL_HOLD';
  if (FOUNDER_LEDGER[id]?.star === 'aespa') return 'FOUNDER_HOLD';
  // A renamed event or a multi-session entry must not bypass the date hold.
  if (String(row?.star).toLowerCase() === 'aespa') {
    if (heldDates.has(row.date) || (Array.isArray(row.sessions) &&
        row.sessions.some(s => heldDates.has(s?.date)))) return 'FOUNDER_HOLD';
    for (const date of heldDates)
      if (row.date <= date && row.endDate >= date) return 'FOUNDER_HOLD';
  }
  return null;
}

const KNOWN_LEGACY_STARS = new Set(["IVE", "aespa", "TWICE", "i-dle", "KiiiKiii", "IU"]) // 2026-12-27 第一批6团;

// 整份快照校驗：回傳 { ok, errors[], events[] }。空快照視為錯誤來源（保護舊索引），
// 不是「公開資料變成零筆」；真要下架全部須另行人工裁決，不走自動更新。
export function validatePublishedSnapshot(snapshot) {
  const errors = [];
  if (!snapshot || snapshot.sourceId !== PUBLISHED_SNAPSHOT_SOURCE_ID) {
    return { ok: false, errors: [`來源不符：只接受 ${PUBLISHED_SNAPSHOT_SOURCE_ID} 公開 loader 快照`], events: [] };
  }
  const rows = snapshot.data?.events;
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, errors: ["快照 events 須為非空陣列"], events: [] };
  }
  const seen = new Set();
  const seenFolded = new Set();
  for (const [i, row] of rows.entries()) {
    if (!row || typeof row !== "object") { errors.push(`第 ${i} 筆不是物件`); continue; }
    if (typeof row.id !== "string" || !EVENT_ID_RE.test(row.id)) { errors.push(`第 ${i} 筆 id 格式不合法：${row.id}`); continue; }
    if (seen.has(row.id)) errors.push(`id 重複：${row.id}`);
    else if (seenFolded.has(row.id.toLowerCase())) errors.push(`id 僅大小寫不同，視為重複：${row.id}`);
    seen.add(row.id); seenFolded.add(row.id.toLowerCase());
    if (!KNOWN_LEGACY_STARS.has(row.star)) errors.push(`${row.id}：star 未登記（${row.star}）`);
    if (typeof row.title !== "string" || row.title.trim() === "") errors.push(`${row.id}：title 缺失`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date ?? "")) errors.push(`${row.id}：date 須為 YYYY-MM-DD`);
    if (row.sessions !== undefined && !Array.isArray(row.sessions)) errors.push(`${row.id}：sessions 須為陣列`);
    if ("admission" in row || "admissionProof" in row) errors.push(`${row.id}：公開快照不得自帶 admission（內部候選形狀）`);
  }
  if (errors.length) return { ok: false, errors, events: [] };
  const events = rows.map(legacyToEvent);
  for (const e of events) {
    const v = validateEvent(e);
    if (!v.ok) errors.push(`${e.eventId}：${v.errors.join("；")}`);
  }
  return { ok: errors.length === 0, errors, events: errors.length ? [] : events };
}

// 更新入口：成功回傳新 catalog（筆數動態，新增可見、移除即消失）；
// 失敗回傳舊 catalog 本身（retainedPrevious:true），呼叫端據 ok 顯示狀態，不得清空畫面。
export function updatePublicCatalog(
  previousCatalog,
  snapshot,
  { registry = REGISTRY, internalEvents = [], admissionLedger = null } = {},
) {
  const checked = validatePublishedSnapshot(snapshot);
  if (!checked.ok) {
    return { ok: false, catalog: previousCatalog ?? null, retainedPrevious: Boolean(previousCatalog), errors: checked.errors };
  }
  const extraWithheld = [];
  const legacy = checked.events.filter(e => {
    const reason = publicationBlock(e.legacy) ||
      (Object.hasOwn(FOUNDER_LEDGER,e.eventId.toLowerCase()) ? 'RESERVED_ID' : null);
    if (reason) extraWithheld.push({eventId:e.eventId, reason});
    return !reason;
  });
  const legacyIds = new Set(legacy.map(e => e.eventId));
  const internal = [];
  for (const e of internalEvents) {
    const reason = publicationBlock(e) || publicationBlock(e?.legacy);
    if (reason) {
      extraWithheld.push({eventId:e.eventId, reason});
    } else if (e?.admission === ADMISSION.LEGACY) {
      extraWithheld.push({ eventId: e.eventId, reason: "internalEvents 自稱 LEGACY 不放行（legacy 只來自公開 loader 快照）" });
    } else if (legacyIds.has(e?.eventId)) {
      extraWithheld.push({ eventId: e.eventId, reason: "與公開快照 id 重複，公開快照為準" });
    } else internal.push(e);
  }
  const catalog = toUiCatalog([...legacy, ...internal], {
    registry, includeLegacyPublished: true, admissionLedger,
  });
  catalog.withheld = [...catalog.withheld, ...extraWithheld];
  return { ok: true, catalog, retainedPrevious: false, errors: [], eventCount: catalog.events.length };
}
