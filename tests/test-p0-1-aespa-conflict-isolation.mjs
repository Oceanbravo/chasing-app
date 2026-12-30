// P0-1 驗收測試矩陣：aespa 四場 HOLD 隔離、授權缺失／無效不旁路、舊產物回滾、
// 離線快取重開、其他整批安全檢查及 UI/ICS/收藏 ID 身份對照。
// 執行：node tests/test-p0-1-aespa-conflict-isolation.mjs
import { readFileSync } from "node:fs";
import { loadHoldSource } from "./hold-fixture.mjs";
import assert from "node:assert/strict";
import { PUBLISHED_SNAPSHOT_SOURCE_ID, updatePublicCatalog } from "../data-layer/adapter.mjs";
import { FOUNDER_DECISION, FOUNDER_LEDGER, isHoldEventId, uiArtistIds, validateFounderApproved } from "../assets/founder-approved.mjs";
import { eventArtistKey } from "../scripts/generate-calendar-ics.mjs";

const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const clone = (v) => JSON.parse(JSON.stringify(v));

const rawSnapshot = rd("../data/events.json"); // HOLD-excluded public snapshot: 186
const rawApproved = rd("../data/founder-approved.json"); // public sign-off rows: NAYEON only
const holdSource = loadHoldSource(); // private evidence retention only
if (!holdSource) { console.log("SKIP P0-1 原文矩陣（未設 CHASING_HOLD_SOURCE 私有 fixture）"); process.exit(0); }
const ledgerIds = Object.keys(FOUNDER_LEDGER);
const aespaConflictIds = holdSource.records.map((r) => r.eventId);
const nayeonId = "nayeon-mg-tokyo-20270123";
const unrelatedLegacyIds = rawSnapshot.events.map((e) => e.id);
// Pre-HOLD payloads reconstructed only from the source layer, to prove
// old-cache / rollback / bypass data cannot re-display HOLD content.
const oldSnapshot = { ...rawSnapshot, events: [...rawSnapshot.events, ...holdSource.records.map((r) => r.publishedSnapshotRecord)] };
const oldApproved = { ...rawApproved, events: [...holdSource.records.map((r) => r.founderApprovedRecord), ...rawApproved.events] };

let pass = 0, fail = 0;
async function test(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (err) {
    fail++;
    console.log(`FAIL ${name}: ${err.message}`);
  }
}

// 動態載入隔離的 assets/catalog.mjs（每次帶唯一 query 避免 module cache 互污）。
let seq = 0;
async function loadCatalogEnv({ eventsPayload, approvedResponse, onLine = true, cachedRows = null, initialDbEvents = [], staleEvents = false, redirectEvents = false, statusEvents = 200 }) {
  const store = new Map();
  if (cachedRows !== null) store.set("chasing-approved-catalog-v3", typeof cachedRows === "string" ? cachedRows : JSON.stringify(cachedRows));
  const published = { value: null };
  const readyHandlers = [];
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  globalThis.document = {
    readyState: "complete",
    addEventListener: (_e, fn) => readyHandlers.push(fn),
  };
  globalThis.window = globalThis;
  globalThis.ChasingDatabase = { events: initialDbEvents };
  globalThis.ChasingUIV2 = {
    attach: () => ({
      publish: (payload) => { published.value = payload; return true; },
    }),
  };
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine },
    configurable: true,
  });
  globalThis.fetch = async (reqUrl) => {
    const href = String(reqUrl);
    if (href.endsWith("/data/events.json")) {
      return {
        ok: statusEvents >= 200 && statusEvents < 300,
        status: statusEvents,
        redirected: redirectEvents,
        url: redirectEvents ? "https://other.invalid/events.json" : href,
        headers: new Headers(staleEvents ? { "X-Chasing-Stale": "1" } : {}),
        json: async () => clone(eventsPayload),
      };
    }
    if (href.endsWith("/data/founder-approved.json")) {
      if (typeof approvedResponse === "function") return approvedResponse(href);
      return approvedResponse;
    }
    throw new Error(`unexpected fetch: ${href}`);
  };
  const mod = await import(`../assets/catalog.mjs?case=${++seq}`);
  return { mod, published, store };
}

const okJsonResponse = (body) => (href) => ({
  ok: true,
  status: 200,
  redirected: false,
  url: href,
  headers: new Headers(),
  json: async () => clone(body),
});

const missingResponse = (href) => ({
  ok: false,
  status: 404,
  redirected: false,
  url: href,
  headers: new Headers(),
  json: async () => { throw new Error("404"); },
});

// 1. 首次無快取 + 真實基線（186 公開快照 + 1 NAYEON，HOLD 4 場不在產物）
let committedCache = null;
await test("首次無快取：186 無衝突 + 1 NAYEON 可讀（共 187），HOLD 不在產物", async () => {
  const { mod, published, store } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
  });
  const res = await mod.readPublished();
  assert.equal(rawSnapshot.events.length, 186);
  assert.equal(rawApproved.events.length, 1);
  assert.equal(unrelatedLegacyIds.length, 186);
  assert.equal(res.diagnostics.snapshotCount, 186);
  assert.equal(res.diagnostics.visibleCount, 187);
  assert.equal(res.diagnostics.quarantinedCount, 0);
  assert.equal(res.data.events.length, 187);
  const visibleIds = new Set(res.data.events.map((e) => e.id));
  for (const id of unrelatedLegacyIds) assert.ok(visibleIds.has(id), `missing unrelated ${id}`);
  assert.ok(visibleIds.has(nayeonId), "missing approved NAYEON");
  for (const id of aespaConflictIds) assert.ok(!visibleIds.has(id), `leaked HOLD ${id}`);
  res.commit();
  assert.equal(published.value.events.length, 187);
  const cached = JSON.parse(store.get("chasing-approved-catalog-v3"));
  assert.equal(cached.length, 187);
  for (const id of aespaConflictIds) assert.ok(!cached.some((e) => e.id === id));
  committedCache = cached;
});

// 2. 已有快取重開（restore()），含舊快取混入 HOLD 列
await test("已有快取重開：精確恢復已驗證 187 筆，無 HOLD 4 場", async () => {
  assert.ok(Array.isArray(committedCache) && committedCache.length === 187);
  const { published } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
    cachedRows: committedCache,
    initialDbEvents: clone(committedCache),
  });
  assert.ok(published.value, "restore should publish verified cache");
  assert.equal(published.value.events.length, 187);
  for (const id of aespaConflictIds) {
    assert.ok(!published.value.events.some((e) => e.eventId === id));
  }
});

await test("舊快取混入 HOLD 列重開：HOLD 不回顯，其餘 187 恢復", async () => {
  const oldRows = [...clone(committedCache), ...holdSource.records.map((r) => clone(r.publishedSnapshotRecord))];
  const { published } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
    cachedRows: oldRows,
    initialDbEvents: clone(oldRows),
  });
  assert.ok(published.value, "restore should publish filtered cache");
  assert.equal(published.value.events.length, 187);
  for (const id of aespaConflictIds) {
    assert.ok(!published.value.events.some((e) => e.eventId === id), `HOLD re-displayed ${id}`);
  }
});

await test("損毀／篡改快取重開：拒絕恢復", async () => {
  const tampered = clone(committedCache);
  tampered[0].title = "TAMPERED";
  const { published } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
    cachedRows: committedCache,
    initialDbEvents: tampered,
  });
  assert.equal(published.value, null);
});

// 3. 授權檔缺失 → NAYEON 不旁路，186 照常，HOLD 仍不在
await test("授權檔缺失（404）：186 無關活動可讀，NAYEON 不旁路", async () => {
  const { mod, published } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: missingResponse,
  });
  const res = await mod.readPublished();
  assert.equal(res.data.events.length, 186);
  const ids = new Set(res.data.events.map((e) => e.id));
  for (const id of unrelatedLegacyIds) assert.ok(ids.has(id));
  assert.ok(!ids.has(nayeonId));
  for (const id of aespaConflictIds) assert.ok(!ids.has(id));
  res.commit();
  assert.equal(published.value.events.length, 186);
});

// 4. 授權檔無效（偽造 proof / 塞額外筆 / 塞 HOLD 列）→ 整份不採用
await test("授權檔無效（偽造 proof）：整份不採用，186 可讀", async () => {
  const forged = clone(rawApproved);
  forged.events[0].admissionProof.decisionId = "FORGED";
  const { mod } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(forged),
  });
  const res = await mod.readPublished();
  assert.equal(res.data.events.length, 186);
  assert.ok(!res.data.events.some((e) => e.id === nayeonId));
});

await test("授權檔塞 HOLD 列或額外筆：整份不採用，HOLD 不回顯，186 可讀", async () => {
  for (const extra of [clone(holdSource.records[0].founderApprovedRecord),
    { ...clone(rawApproved.events[0]), eventId: "fake-extra-event", legacy: { ...clone(rawApproved.events[0].legacy), id: "fake-extra-event" } }]) {
    const payload = clone(rawApproved);
    payload.events.push(extra);
    assert.equal(validateFounderApproved(payload), null);
    const { mod } = await loadCatalogEnv({
      eventsPayload: rawSnapshot,
      approvedResponse: okJsonResponse(payload),
    });
    const res = await mod.readPublished();
    assert.equal(res.data.events.length, 186);
    for (const id of aespaConflictIds) assert.ok(!res.data.events.some((e) => e.id === id));
  }
});

// 5. HOLD 旁路：舊快照 190 + 舊簽核 5 筆（衝突版與一致版）都不得回顯
await test("舊產物回滾（190 快照 + 新簽核）：4 場 FOUNDER_HOLD 隔離，187 可讀，診斷不回顯內容", async () => {
  const { mod, published, store } = await loadCatalogEnv({
    eventsPayload: oldSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
  });
  const res = await mod.readPublished();
  assert.equal(res.diagnostics.snapshotCount, 190);
  assert.equal(res.diagnostics.visibleCount, 187);
  assert.equal(res.diagnostics.quarantinedCount, 4);
  assert.deepEqual([...res.diagnostics.quarantinedIds].sort(), [...aespaConflictIds].sort());
  const held = res.diagnostics.withheld.filter((w) => w.reason === "FOUNDER_HOLD");
  assert.equal(held.length, 4);
  for (const w of held) {
    assert.ok(!("snapshotRecord" in w) && !("approvedRecord" in w), "diagnostics must not echo HOLD content");
    assert.ok(!JSON.stringify(w).includes("COMPLaeXITY"));
  }
  res.commit();
  assert.equal(published.value.events.length, 187);
  const cached = JSON.parse(store.get("chasing-approved-catalog-v3"));
  for (const id of aespaConflictIds) assert.ok(!cached.some((e) => e.id === id));
});

await test("版本混雜（190 快照 + 舊 5 簽核）：舊簽核整份拒絕，HOLD 不回顯，186 可讀", async () => {
  assert.equal(validateFounderApproved(oldApproved), null);
  const { mod } = await loadCatalogEnv({
    eventsPayload: oldSnapshot,
    approvedResponse: okJsonResponse(oldApproved),
  });
  const res = await mod.readPublished();
  assert.equal(res.diagnostics.visibleCount, 186);
  assert.equal(res.diagnostics.quarantinedCount, 4);
  for (const id of aespaConflictIds) assert.ok(!res.data.events.some((e) => e.id === id));
});

await test("HOLD 內容一致也不去重放行：同 ID 一致版仍隔離，共 187", async () => {
  const aligned = clone(oldSnapshot);
  const byId = new Map(holdSource.records.map((r) => [r.eventId, r.founderApprovedRecord.legacy]));
  aligned.events = aligned.events.map((r) => (byId.has(r.id) ? clone(byId.get(r.id)) : r));
  const res = updatePublicCatalog(null, { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: aligned }, {
    internalEvents: validateFounderApproved(rawApproved),
    admissionLedger: [FOUNDER_DECISION.decisionId],
    protectedIds: new Set(ledgerIds),
    isHoldEventId,
  });
  assert.equal(res.ok, true);
  assert.equal(res.catalog.events.length, 187);
  assert.equal(res.catalog.withheld.filter((w) => w.reason === "FOUNDER_HOLD").length, 4);
  assert.deepEqual(res.catalog.deduplicated, []);
  for (const id of aespaConflictIds) assert.ok(!res.catalog.events.some((e) => e.eventId === id));
  const nayeon = res.catalog.events.find((e) => e.eventId === nayeonId);
  assert.deepEqual(uiArtistIds(nayeon, res.catalog.artists), ["twice"]);
});

// 6. 其他錯誤輸入：整批安全檢查不可旁路
await test("整批安全檢查：空快照／重複 ID／大小寫重複／壞日期／未知 star／自帶 admission／來源錯誤均拒絕", async () => {
  const prev = { sentinel: true };
  const badCases = [
    ["empty", { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events: [] } }],
    ["wrong-source", { sourceId: "untrusted-source", data: rawSnapshot }],
    ["dup-id", { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events: [rawSnapshot.events[0], rawSnapshot.events[0]] } }],
    ["case-dup", { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events: [rawSnapshot.events[0], { ...rawSnapshot.events[0], id: rawSnapshot.events[0].id.toUpperCase() }] } }],
    ["bad-date", { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events: [{ ...rawSnapshot.events[0], date: "2027/01/01" }] } }],
    ["bad-star", { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events: [{ ...rawSnapshot.events[0], star: "UNKNOWN" }] } }],
    ["injected-admission", { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events: [{ ...rawSnapshot.events[0], admission: "ALLOW" }] } }],
  ];
  for (const [label, snap] of badCases) {
    const r = updatePublicCatalog(prev, snap, { protectedIds: new Set(ledgerIds), isHoldEventId });
    assert.equal(r.ok, false, `${label} should fail`);
    assert.equal(r.retainedPrevious, true, `${label} should retain previous`);
    assert.equal(r.catalog, prev, `${label} should return exact previous ref`);
  }
  for (const [label, opts] of [
    ["offline", { onLine: false }],
    ["stale", { staleEvents: true }],
    ["redirect", { redirectEvents: true }],
    ["http500", { statusEvents: 500 }],
  ]) {
    const { mod } = await loadCatalogEnv({ eventsPayload: rawSnapshot, approvedResponse: okJsonResponse(rawApproved), ...opts });
    await assert.rejects(() => mod.readPublished(), /INVALID_SOURCE/, `${label} should throw INVALID_SOURCE`);
  }
});

// 7. 身份保留：原 ID／舊別名／歷史 UID 在來源層，守衛只認身份不顯示內容
await test("身份對照：HOLD 原 ID 與舊別名被守衛認出，來源層保留原 ID／UID／簽核", async () => {
  for (const r of holdSource.records) {
    assert.ok(isHoldEventId(r.eventId));
    assert.equal(r.icsUid, `${r.eventId}@chasing`);
    assert.equal(r.founderApprovedRecord.admissionProof.decisionId, FOUNDER_DECISION.decisionId);
    assert.equal(r.publishedSnapshotRecord.id, r.eventId);
    assert.equal(r.curatedRecord.id, r.eventId);
  }
  assert.ok(isHoldEventId(holdSource.legacyAlias.fromId));
  assert.equal(holdSource.legacyAlias.toId, aespaConflictIds[0]);
  assert.ok(!isHoldEventId(nayeonId));
  const approved = validateFounderApproved(rawApproved);
  const res = updatePublicCatalog(null, { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: rawSnapshot }, {
    internalEvents: approved,
    admissionLedger: [FOUNDER_DECISION.decisionId],
    protectedIds: new Set(ledgerIds),
    isHoldEventId,
  });
  const nayeon = res.catalog.events.find((e) => e.eventId === nayeonId);
  assert.equal(eventArtistKey(nayeon.legacy), "NAYEON");
  assert.deepEqual(uiArtistIds(nayeon, res.catalog.artists), ["twice"]);
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
