// CHASING Dot／Codex adapter R02 —— 資料層 → UI catalog
// 版本化：adapterVersion 2.0.0。UI 只認這裡輸出的形狀，不直接碰內部欄位。
// 整合方式：由 Codex 在共用檔合成時引入（見 INTERFACE.md），本模組不改 index.html。

import { REGISTRY } from "./registry-v99.mjs";
import { ADMISSION, CONTRACT_VERSION, EVENT_ID_RE, legacyToEvent, publicOutput, validateEvent } from "./multi-artist-v99.mjs";

import {isHoldEventId, holdEventIdHash, FOUNDER_LEDGER} from '../assets/founder-approved-v99.mjs';

// The public ledger excludes held records. Also reject renamed sessions
// spanning these days, without publishing the retained records.
const heldDates = new Set(['2027-03-06','2027-03-07','2027-04-03','2027-04-04']);
const withdrawn = new Set([
  'ive-sg-1223', 'ive-minive-hk-1204',
  'auto-berriz-cal-6b07a23690ffb213e402bf5d', 'auto-berriz-cal-6b18bbf102675887c25a518c',
]);
export function publicationBlock(row) {
  const id = String(row?.id ?? row?.eventId ?? '').trim().toLowerCase();
  if (withdrawn.has(id)) return 'HISTORICAL_HOLD';
  if (isHoldEventId(id)) return 'FOUNDER_HOLD';
  // A renamed event or a multi-session entry must not bypass the date hold.
  if (String(row?.star).trim().toLowerCase() === 'aespa') {
    if (heldDates.has(row.date) || (Array.isArray(row.sessions) &&
        row.sessions.some(s => heldDates.has(s?.date)))) return 'FOUNDER_HOLD';
    for (const date of heldDates)
      if (row.date <= date && row.endDate >= date) return 'FOUNDER_HOLD';
  }
  return null;
}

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

function canonicalJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(v).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
}

function diffLegacyKeys(a, b) {
  const keys = [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].sort();
  return keys.filter((k) => canonicalJson(a?.[k]) !== canonicalJson(b?.[k]));
}

// 更新入口：成功回傳新 catalog（筆數動態，新增可見、移除即消失）；
// 失敗回傳舊 catalog 本身（retainedPrevious:true），呼叫端據 ok 顯示狀態，不得清空畫面。
// P0-1：當呼叫端傳入 protectedIds（例如 FOUNDER_LEDGER 的 ID 集合）時，
// 對同 ID 的公開快照與簽核紀錄採 fail-closed 規則：
// - 內容完全一致 → 合法去重（只保留一筆，記於 deduplicated）；
// - 內容衝突 → 隔離雙方並於 withheld 保留可核證診斷，不得讓未核准內容進入目錄；
// - 缺少／無效授權紀錄 → 隔離該受保護 ID，防止繞過授權驗證。
export function updatePublicCatalog(
  previousCatalog,
  snapshot,
  { registry = REGISTRY, internalEvents = [], admissionLedger = null, protectedIds = null, isHoldEventId = null } = {},
) {
  // HOLD 守衛（founder 2026-12-30）：同一份守衛由呼叫端注入
  // （assets/founder-approved.mjs）。HOLD 身份無論出現在公開快照、
  // 簽核檔、舊快取或離線恢復列，一律隔離且診斷不回顯活動內容；
  // 即使快照與簽核內容完全一致也不得去重放行。
  const holdCheck = typeof isHoldEventId === "function" ? isHoldEventId : () => false;
  const checked = validatePublishedSnapshot(snapshot);
  if (!checked.ok) {
    return { ok: false, catalog: previousCatalog ?? null, retainedPrevious: Boolean(previousCatalog), errors: checked.errors };
  }
  const legacyIds = new Set(checked.events.map((e) => e.eventId));
  const extraWithheld = [];
  const deduplicated = [];
  const handledProtectedIds = new Set();
  const internal = [];
  const guardSet = protectedIds instanceof Set && protectedIds.size > 0
    ? protectedIds
    : (Array.isArray(protectedIds) && protectedIds.length > 0 ? new Set(protectedIds) : null);
  const ledgerSet = new Set(Array.isArray(admissionLedger) ? admissionLedger : []);
  const validApprovedById = new Map();
  if (guardSet) {
    for (const e of internalEvents) {
      if (e?.admission === ADMISSION.ALLOW && e?.admissionProof?.decisionId && ledgerSet.has(e.admissionProof.decisionId)) {
        validApprovedById.set(e.eventId, e);
      }
    }
  }
  const acceptedLegacy = [];
  for (const ev of checked.events) {
    const reason = publicationBlock(ev.legacy);
    // v86 stored only the merged legacy projection. Match the existing
    // signed row on restore. Network reads always require the ledger gate.
    const restoredSolo = !guardSet && isHoldEventId && Object.hasOwn(FOUNDER_LEDGER, ev.eventId)
      && holdEventIdHash(JSON.stringify(ev.legacy)) === '8021d3a1e6cd78e7';
    if (reason === 'HISTORICAL_HOLD' ||
        (Object.hasOwn(FOUNDER_LEDGER, ev.eventId.toLowerCase()) && !guardSet?.has(ev.eventId) && !restoredSolo)) {
      // A rejected legacy spoof cannot displace a separately verified
      // internal row. Protected ID conflicts below still isolate both.
      if (!reason) legacyIds.delete(ev.eventId);
      extraWithheld.push({eventId:ev.eventId, reason:reason || 'RESERVED_ID'});
      continue;
    }
    if (reason || holdCheck(ev.eventId)) {
      handledProtectedIds.add(ev.eventId);
      extraWithheld.push({
        eventId: ev.eventId,
        reason: "FOUNDER_HOLD",
        detail: "founder 維持 HOLD，公開產物排除且不顯示內容；原紀錄保存在來源層",
        sources: [PUBLISHED_SNAPSHOT_SOURCE_ID],
      });
      continue;
    }
    if (!guardSet || !guardSet.has(ev.eventId)) {
      acceptedLegacy.push(ev);
      continue;
    }
    handledProtectedIds.add(ev.eventId);
    const approved = validApprovedById.get(ev.eventId);
    if (!approved) {
      extraWithheld.push({
        eventId: ev.eventId,
        reason: "PROTECTED_ID_UNVERIFIED",
        detail: "受簽核保護 ID 缺乏有效授權紀錄，已隔離防止未核准內容旁路進入",
        sources: [PUBLISHED_SNAPSHOT_SOURCE_ID],
        snapshotRecord: ev.legacy,
      });
      continue;
    }
    const diffKeys = diffLegacyKeys(ev.legacy, approved.legacy);
    if (diffKeys.length === 0) {
      acceptedLegacy.push(ev);
      deduplicated.push({
        eventId: ev.eventId,
        reason: "LEGACY_APPROVED_IDENTICAL_DEDUP",
        sources: [PUBLISHED_SNAPSHOT_SOURCE_ID, approved.admissionProof.decisionId],
      });
    } else {
      extraWithheld.push({
        eventId: ev.eventId,
        reason: "LEGACY_APPROVED_CONFLICT",
        detail: `公開快照與簽核紀錄同 ID 內容衝突（差異欄位：${diffKeys.join(", ")}），已隔離待裁決`,
        diffKeys,
        sources: [PUBLISHED_SNAPSHOT_SOURCE_ID, approved.admissionProof.decisionId],
        snapshotRecord: ev.legacy,
        approvedRecord: approved.legacy,
      });
    }
  }
  for (const e of internalEvents) {
    const reason = publicationBlock(e) || publicationBlock(e?.legacy);
    if (reason === 'HISTORICAL_HOLD') {
      extraWithheld.push({eventId:e.eventId, reason});
    } else if (reason || (e?.eventId && holdCheck(e.eventId))) {
      if (!handledProtectedIds.has(e.eventId)) {
        extraWithheld.push({
          eventId: e.eventId,
          reason: "FOUNDER_HOLD",
          detail: "founder 維持 HOLD，簽核紀錄不進公開產物且不顯示內容",
          sources: [e.admissionProof?.decisionId].filter(Boolean),
        });
      }
    } else if (e?.admission === ADMISSION.LEGACY) {
      extraWithheld.push({ eventId: e.eventId, reason: "internalEvents 自稱 LEGACY 不放行（legacy 只來自公開 loader 快照）" });
    } else if (legacyIds.has(e?.eventId)) {
      if (!handledProtectedIds.has(e.eventId)) {
        extraWithheld.push({ eventId: e.eventId, reason: "與公開快照 id 重複，公開快照為準" });
      }
    } else internal.push(e);
  }
  const catalog = toUiCatalog([...acceptedLegacy, ...internal], {
    registry, includeLegacyPublished: true, admissionLedger,
  });
  catalog.withheld = [...catalog.withheld, ...extraWithheld];
  catalog.deduplicated = deduplicated;
  return { ok: true, catalog, retainedPrevious: false, errors: [], eventCount: catalog.events.length };
}
