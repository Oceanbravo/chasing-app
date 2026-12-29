// P0-1 驗收測試矩陣：aespa 四場衝突隔離、授權缺失／無效不旁路、合法去重、
// 離線快取重開、其他整批安全檢查及 UI/ICS/收藏 ID 身份對照。
// 執行：node tests/test-p0-1-aespa-conflict-isolation.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { PUBLISHED_SNAPSHOT_SOURCE_ID, updatePublicCatalog } from "../data-layer/adapter.mjs";
import { FOUNDER_DECISION, FOUNDER_LEDGER, uiArtistIds, validateFounderApproved } from "../assets/founder-approved.mjs";
import { eventArtistKey } from "../scripts/generate-calendar-ics.mjs";

const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const clone = (v) => JSON.parse(JSON.stringify(v));

const rawSnapshot = rd("../data/events.json");
const rawApproved = rd("../data/founder-approved.json");
const ledgerIds = Object.keys(FOUNDER_LEDGER);
const aespaConflictIds = ledgerIds.filter((id) => id.startsWith("aespa-"));
const nayeonId = "nayeon-mg-tokyo-20270123";
const unrelatedLegacyIds = rawSnapshot.events
  .map((e) => e.id)
  .filter((id) => !Object.hasOwn(FOUNDER_LEDGER, id));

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

// 1. 首次無快取 + 真實基線（189 legacy + 5 approved，其中 4 場 aespa 衝突）
let committedCache = null;
await test("首次無快取：4 場衝突隔離，185 無衝突 + 1 NAYEON 可讀（共 186）", async () => {
  const { mod, published, store } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
  });
  const res = await mod.readPublished();
  assert.equal(rawSnapshot.events.length, 189);
  assert.equal(unrelatedLegacyIds.length, 185);
  assert.equal(res.diagnostics.snapshotCount, 189);
  assert.equal(res.diagnostics.visibleCount, 186);
  assert.equal(res.diagnostics.quarantinedCount, 4);
  assert.deepEqual([...res.diagnostics.quarantinedIds].sort(), [...aespaConflictIds].sort());
  assert.equal(res.data.events.length, 186);

  // 無關活動 ID 集合完整保留
  const visibleIds = new Set(res.data.events.map((e) => e.id));
  for (const id of unrelatedLegacyIds) assert.ok(visibleIds.has(id), `missing unrelated ${id}`);
  assert.ok(visibleIds.has(nayeonId), "missing approved NAYEON");
  // 衝突 4 場未進入可見目錄
  for (const id of aespaConflictIds) assert.ok(!visibleIds.has(id), `leaked conflict ${id}`);

  // 診斷保留可核證原件、差異欄位與來源
  const conflictWithheld = res.diagnostics.withheld.filter((w) => w.reason === "LEGACY_APPROVED_CONFLICT");
  assert.equal(conflictWithheld.length, 4);
  for (const w of conflictWithheld) {
    assert.ok(Array.isArray(w.diffKeys) && w.diffKeys.length > 0);
    assert.ok(w.snapshotRecord && w.approvedRecord);
    assert.deepEqual(w.sources, [PUBLISHED_SNAPSHOT_SOURCE_ID, FOUNDER_DECISION.decisionId]);
  }

  // commit() 寫入已驗證快取
  res.commit();
  assert.equal(published.value.events.length, 186);
  const cached = JSON.parse(store.get("chasing-approved-catalog-v3"));
  assert.equal(cached.length, 186);
  for (const id of aespaConflictIds) assert.ok(!cached.some((e) => e.id === id));
  committedCache = cached;
});

// 2. 已有快取重開（restore()）
await test("已有快取重開：精確恢復已驗證 186 筆，無衝突 4 場", async () => {
  assert.ok(Array.isArray(committedCache) && committedCache.length === 186);
  const { published } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
    cachedRows: committedCache,
    initialDbEvents: clone(committedCache),
  });
  assert.ok(published.value, "restore should publish verified cache");
  assert.equal(published.value.events.length, 186);
  for (const id of aespaConflictIds) {
    assert.ok(!published.value.events.some((e) => e.eventId === id));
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

// 3. 授權檔缺失 → 不可旁路
await test("授權檔缺失（404）：4 受保護 aespa ID 隔離不旁路，185 無關活動可讀", async () => {
  const { mod, published } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: missingResponse,
  });
  const res = await mod.readPublished();
  assert.equal(res.data.events.length, 185);
  assert.equal(res.diagnostics.quarantinedCount, 4);
  const unverified = res.diagnostics.withheld.filter((w) => w.reason === "PROTECTED_ID_UNVERIFIED");
  assert.equal(unverified.length, 4);
  const ids = new Set(res.data.events.map((e) => e.id));
  for (const id of unrelatedLegacyIds) assert.ok(ids.has(id));
  for (const id of ledgerIds) assert.ok(!ids.has(id), `bypassed protected id ${id}`);
  res.commit();
  assert.equal(published.value.events.length, 185);
});

// 4. 授權檔無效（偽造 proof / 多一筆）→ 不可旁路
await test("授權檔無效（偽造 proof）：4 受保護 aespa ID 隔離不旁路，185 無關活動可讀", async () => {
  const forged = clone(rawApproved);
  forged.events[0].admissionProof.decisionId = "FORGED";
  const { mod } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(forged),
  });
  const res = await mod.readPublished();
  assert.equal(res.data.events.length, 185);
  assert.equal(res.diagnostics.quarantinedCount, 4);
  for (const id of ledgerIds) assert.ok(!res.data.events.some((e) => e.id === id));
});

await test("授權檔無效（塞第 6 筆）：整份不採用，4 受保護 ID 隔離，185 可讀", async () => {
  const extra = clone(rawApproved);
  extra.events.push({ ...clone(rawApproved.events[0]), eventId: "fake-6th-event", legacy: { ...clone(rawApproved.events[0].legacy), id: "fake-6th-event" } });
  const { mod } = await loadCatalogEnv({
    eventsPayload: rawSnapshot,
    approvedResponse: okJsonResponse(extra),
  });
  const res = await mod.readPublished();
  assert.equal(res.data.events.length, 185);
  assert.equal(res.diagnostics.quarantinedCount, 4);
});

// 5. 合法四場去重（快照四筆與簽核四筆內容完全一致）
await test("合法四場去重：同 ID 內容一致時每場恰出現 1 次，共 190 筆", async () => {
  const approvedById = new Map(rawApproved.events.map((e) => [e.eventId, e.legacy]));
  const alignedSnapshot = clone(rawSnapshot);
  alignedSnapshot.events = alignedSnapshot.events.map((r) => (approvedById.has(r.id) ? clone(approvedById.get(r.id)) : r));
  const { mod, published } = await loadCatalogEnv({
    eventsPayload: alignedSnapshot,
    approvedResponse: okJsonResponse(rawApproved),
  });
  const res = await mod.readPublished();
  assert.equal(res.diagnostics.quarantinedCount, 0);
  assert.deepEqual([...res.diagnostics.deduplicatedIds].sort(), [...aespaConflictIds].sort());
  assert.equal(res.data.events.length, 190);
  const counts = new Map();
  for (const e of res.data.events) counts.set(e.id, (counts.get(e.id) || 0) + 1);
  for (const id of ledgerIds) assert.equal(counts.get(id), 1, `expected exactly 1 for ${id}`);
  res.commit();
  assert.equal(published.value.events.length, 190);
  // UI 投影身份檢查：NAYEON → twice、aespa 四場 → aespa
  const nayeon = published.value.events.find((e) => e.eventId === nayeonId);
  assert.deepEqual(nayeon.artistIds, ["twice"]);
  for (const id of aespaConflictIds) {
    const ev = published.value.events.find((e) => e.eventId === id);
    assert.deepEqual(ev.artistIds, ["aespa"]);
  }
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
    const r = updatePublicCatalog(prev, snap, { protectedIds: new Set(ledgerIds) });
    assert.equal(r.ok, false, `${label} should fail`);
    assert.equal(r.retainedPrevious, true, `${label} should retain previous`);
    assert.equal(r.catalog, prev, `${label} should return exact previous ref`);
  }

  // readPublished() 來源錯誤（offline / stale / redirect / HTTP 500）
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

// 7. UI / ICS / 收藏 ID 身份對照
await test("UI／ICS／收藏 ID 身份對照：衝突隔離不改寫原 ID，ICS key 口徑一致", async () => {
  const approved = validateFounderApproved(rawApproved);
  const res = updatePublicCatalog(null, { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: rawSnapshot }, {
    internalEvents: approved,
    admissionLedger: [FOUNDER_DECISION.decisionId],
    protectedIds: new Set(ledgerIds),
  });
  assert.equal(res.ok, true);
  // 收藏／舊連結 ID 在診斷紀錄中保持原字不變
  for (const id of aespaConflictIds) {
    const w = res.catalog.withheld.find((x) => x.eventId === id);
    assert.ok(w, `missing withheld diagnostic for ${id}`);
    assert.equal(w.snapshotRecord.id, id);
    assert.equal(w.approvedRecord.id, id);
    assert.equal(`${w.approvedRecord.id}@chasing`, `${id}@chasing`);
  }
  // NAYEON 與無關活動 UI / ICS artist key 對齊
  const nayeon = res.catalog.events.find((e) => e.eventId === nayeonId);
  assert.equal(eventArtistKey(nayeon.legacy), "NAYEON");
  assert.deepEqual(uiArtistIds(nayeon, res.catalog.artists), ["twice"]);
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
