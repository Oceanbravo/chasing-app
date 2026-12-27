// R02 資料契約／老資料回歸／邊界測試。合成資料全標 SYNTHETIC，不是真實行程。
// 執行：node tests/test.mjs ；任何失敗非零退出。
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { REGISTRY } from "../data-layer/registry.mjs";
import {
  ADMISSION, applySourceResult, compareCandidates, countEvents, diffEvents,
  dispatchReminder, filterByFollowed, identifyArtist, importEvents, isFollowing,
  legacyToEvent, normalizeEvent, publicOutput, resolveFavorite, sessionSchedule,
  toggleFollow, validateEvent, validateReminderRequest,
} from "../data-layer/multi-artist.mjs";
import { ADAPTER_VERSION, fromLegacyEventsJson, toUiCatalog } from "../data-layer/adapter.mjs";

let pass = 0, fail = 0;
const t = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
};
const throwsCode = (fn, code) => { try { fn(); return false; } catch (e) { return e.code === code; } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- 老資料回歸：6618da84 真實 155 筆 ----------
const baseline = JSON.parse(readFileSync(new URL("../baseline/ive-155-baseline-ids.json", import.meta.url)));
const ids = baseline.events.map((e) => e.id);
t("基線 155 筆", baseline.count === 155 && ids.length === 155);
t("155 ID 唯一", new Set(ids).size === 155);
const hash = createHash("sha256").update(ids.join("\n")).digest("hex");
t("ID 原序雜湊與 R01 報告一致 af822bab…",
  hash === "af822babfecf59ca539126e62d6d49310c77748d19412c13de865d12daa57d74" && hash === baseline.idsSha256NewlineJoined, hash);
const legacyEvents = fromLegacyEventsJson({ events: baseline.events.map((e) => ({ ...e, title: e.id })) });
t("legacy 轉換 ID 全保留原序", eq(legacyEvents.map((e) => e.eventId), ids));
t("legacy 不升級 ALLOW", legacyEvents.every((e) => e.admission === ADMISSION.LEGACY));
t("legacy 成員不推導、藝人 ive", legacyEvents.every((e) => e.memberIds.length === 0 && eq(e.artistIds, ["ive"])));
t("預設 publicOutput 擋 legacy 且逐筆列明", (() => {
  const r = publicOutput(legacyEvents); return r.events.length === 0 && r.withheld.length === 155;
})());
t("明示 includeLegacyPublished 放行 155",
  publicOutput(legacyEvents, { includeLegacyPublished: true }).events.length === 155);
t("155 筆校驗全過", legacyEvents.every((e) => validateEvent(e).ok),
  JSON.stringify(legacyEvents.filter((e) => !validateEvent(e).ok).slice(0, 2).map((e) => validateEvent(e).errors)));
t("舊收藏 ID 直通", resolveFavorite(ids[0], legacyEvents).known === true);
t("未知收藏保留不丟", (() => { const r = resolveFavorite("ive-gone-0000", legacyEvents); return !r.known && r.retained; })());

// ---------- registry ----------
t("registry 穩定鍵 ive/aespa/twice",
  ["ive", "aespa", "twice"].every((id) => REGISTRY.artists.some((a) => a.artistId === id && a.followable)));
t("成員數 6/4/9", eq(["ive", "aespa", "twice"].map((id) =>
  REGISTRY.artists.find((a) => a.artistId === id).memberIds.length), [6, 4, 9]));
t("未複核欄位 null 不虛構",
  REGISTRY.members.every((m) => m.legalName === null && m.officialUuid === null && m.stageName.zh === null));

// ---------- 合成 fixture ----------
const S = (over) => normalizeEvent({
  eventId: "synthetic-event-001", title: "SYNTHETIC", artistIds: ["ive"], memberIds: [],
  status: "scheduled", dateStart: "2027-03-01", dateEnd: null, sessions: [],
  venue: "SYNTHETIC Arena", city: "Seoul", admission: ADMISSION.PENDING,
  sources: [{ sourceId: "synthetic-src", nativeId: "n-1", url: null, retrievedAt: "2026-12-19T00:00:00Z" }],
  ...over,
});
const joint = S({ eventId: "synthetic-joint-001", artistIds: ["ive", "aespa", "twice"],
  sessions: [
    { sessionId: "s1", date: "2027-03-01", startTime: "18:00", timezone: "Asia/Seoul", venue: "SYNTHETIC Arena" },
    { sessionId: "s2", date: "2027-03-01", startTime: "20:30", timezone: null, venue: "SYNTHETIC Arena" },
  ] });
t("多人同台主計數 1", countEvents([joint]) === 1);
t("子場次不重複計數", countEvents([joint, joint]) === 1 && joint.sessions.length === 2);
const multiDay = S({ eventId: "synthetic-multiday-001", dateStart: "2027-03-01", dateEnd: "2027-03-03" });
t("多日範圍不自動展開場次", multiDay.sessions.length === 0 && multiDay.dateEnd === "2027-03-03");
const solo = S({ eventId: "synthetic-solo-001", artistIds: [], memberIds: ["aespa-winter"] });
t("solo 不推導團體", solo.artistIds.length === 0 && validateEvent(solo).ok);
t("solo 篩選以所屬團比對（不改寫）",
  filterByFollowed([solo], { followedArtistIds: ["aespa"] }).length === 1 &&
  filterByFollowed([solo], { followedArtistIds: ["ive"] }).length === 0);
t("關注為空 = 不篩選", filterByFollowed([solo, joint], { followedArtistIds: [] }).length === 2);

// ---------- 去重／身份 ----------
const sameDayAespa = S({ eventId: "synthetic-aespa-001", artistIds: ["aespa"], sources: [] });
const sameDayIve = S({ eventId: "synthetic-ive-001", artistIds: ["ive"], sources: [] });
t("同日同場不同團不併", compareCandidates(sameDayIve, sameDayAespa).verdict === "different");
t("同來源原生 ID = same", compareCandidates(S({}), S({ eventId: "synthetic-other-001" })).verdict === "same");
t("同團同日同場只到 possible-duplicate 不自動併",
  compareCandidates(sameDayIve, S({ eventId: "synthetic-ive-002", sources: [] })).verdict === "possible-duplicate");
t("藝人未知交 review",
  compareCandidates(S({ artistIds: [], memberIds: [], sources: [] }), sameDayIve).verdict === "review");
t("英文單詞單獨不判定（Winter/Liz/IVE）",
  identifyArtist({ englishKeywords: ["Winter", "Liz", "IVE"] }).artistId === null);
t("英文 + 一類信號仍不足",
  identifyArtist({ englishKeywords: ["Winter"], registeredSourceArtistId: "aespa" }).artistId === null);
t("兩類非英文信號一致可判定",
  identifyArtist({ registeredSourceArtistId: "aespa", nonEnglishAliasArtistId: "aespa" }).artistId === "aespa");
t("信號衝突 ambiguous",
  identifyArtist({ registeredSourceArtistId: "aespa", officialAccountArtistId: "ive" }).basis === "ambiguous");
t("人工指定可判定", identifyArtist({ manualArtistId: "twice" }).artistId === "twice");

// ---------- 准入閘門 ----------
const proof = { decisionId: "PM-SYNTHETIC-001", decidedBy: "PM", decidedAt: "2026-12-19", scope: "public" };
const allowed = S({ eventId: "synthetic-allow-001", admission: ADMISSION.ALLOW, admissionProof: proof });
t("PENDING 不公開", publicOutput([S({})]).events.length === 0);
t("EXCLUDE 不公開", publicOutput([S({ admission: ADMISSION.EXCLUDE })]).events.length === 0);
t("ALLOW 無 proof 擋", publicOutput([S({ admission: ADMISSION.ALLOW })], { admissionLedger: ["x"] }).events.length === 0);
t("偽造 ALLOW（proof 形狀完整但不在台帳）擋",
  publicOutput([allowed], { admissionLedger: ["PM-OTHER"] }).events.length === 0);
t("ALLOW 沒給台帳 fail-closed", publicOutput([allowed]).events.length === 0);
t("ALLOW + proof + 台帳放行",
  publicOutput([allowed], { admissionLedger: ["PM-SYNTHETIC-001"] }).events.length === 1);
t("匯入自帶 ALLOW 無 proof 降 PENDING", (() => {
  const r = importEvents([], [S({ admission: ADMISSION.ALLOW })]);
  return r.events[0].admission === ADMISSION.PENDING && r.warnings.length === 1;
})());

// ---------- 匯入冪等／取消／diff／失敗隔離 ----------
const first = importEvents([], [joint, solo]);
const again = importEvents(first.events, [joint, solo]);
t("重複匯入冪等", again.added.length === 0 && again.updated.length === 0 && again.unchanged.length === 2
  && eq(again.events, first.events));
t("匯入缺席不刪舊", importEvents(first.events, [joint]).events.length === 2);
const cancelled = { ...joint, status: "cancelled" };
const afterCancel = importEvents(first.events, [cancelled]);
t("取消保 ID 不刪除", afterCancel.events.some((e) => e.eventId === joint.eventId && e.status === "cancelled")
  && afterCancel.events.length === 2);
t("diff 辨識 cancelled/added/removed", (() => {
  const d = diffEvents(first.events, [...afterCancel.events.filter((e) => e.eventId !== solo.eventId), multiDay]);
  return eq(d.cancelled, [joint.eventId]) && eq(d.added, [multiDay.eventId]) && eq(d.removed, [solo.eventId]);
})());
t("單源失敗不刪舊", (() => {
  const r = applySourceResult(first.events, { sourceId: "synthetic-src", ok: false, error: "HTTP 500" });
  return !r.applied && eq(r.events, first.events);
})());
t("空回應保護舊資料", (() => {
  const r = applySourceResult(first.events, { sourceId: "synthetic-src", ok: true, events: [] });
  return !r.applied && r.events.length === 2;
})());
t("明示 allowEmpty 接受但仍不刪", (() => {
  const r = applySourceResult(first.events, { sourceId: "synthetic-src", ok: true, events: [] }, { allowEmpty: true });
  return r.applied && r.events.length === 2;
})());

// ---------- 時區 ----------
t("無時區不假設（schedule null）", sessionSchedule(joint.sessions[1]) === null);
t("明示時區可排程", sessionSchedule(joint.sessions[0])?.timezone === "Asia/Seoul");
t("normalize 不補時區", S({ sessions: [{ sessionId: "x", date: "2027-03-01", startTime: "18:00" }] }).sessions[0].timezone === null);

// ---------- 關注切換 ----------
let st = { followedArtistIds: [] };
st = toggleFollow(st, "aespa");
t("關注切換開", isFollowing(st, "aespa"));
t("設定冪等", eq(toggleFollow(st, "aespa", true), st) && eq(toggleFollow(toggleFollow(st, "aespa", true), "aespa", true), st));
t("翻轉關", !isFollowing(toggleFollow(st, "aespa"), "aespa"));
t("純函數不改輸入", (() => { const before = JSON.stringify(st); toggleFollow(st, "ive"); return JSON.stringify(st) === before; })());
t("未知藝人拒絕", throwsCode(() => toggleFollow(st, "unknown-artist"), "UNKNOWN_ARTIST"));
t("子團待裁決不可關注", throwsCode(() => toggleFollow(st, "misamo"), "NOT_FOLLOWABLE"));

// ---------- 校驗邊界 ----------
t("未知 artistId 校驗失敗", !validateEvent(S({ artistIds: ["unknown-artist"] })).ok);
t("dateEnd 早於 dateStart 失敗", !validateEvent(S({ dateEnd: "2027-02-01" })).ok);
t("sessionId 重複失敗", !validateEvent(S({ sessions: [{ sessionId: "a" }, { sessionId: "a" }] })).ok);
t("無藝人無成員失敗", !validateEvent(S({ artistIds: [], memberIds: [] })).ok);

// ---------- adapter ----------
const catalog = toUiCatalog([...legacyEvents, allowed, S({ eventId: "synthetic-pending-001" })],
  { includeLegacyPublished: true, admissionLedger: ["PM-SYNTHETIC-001"] });
t("adapter 版本 2.0.0", catalog.adapterVersion === ADAPTER_VERSION && ADAPTER_VERSION === "2.0.0");
t("catalog artists 形狀", catalog.artists[0].id === "ive" && catalog.artists[0].name === "IVE"
  && catalog.artists[0].members.length === 6);
t("catalog MISAMO 成員對應", catalog.artists.find((a) => a.id === "misamo").members.length === 3);
t("catalog 155+1 公開、PENDING 擋下可稽核", catalog.events.length === 156
  && catalog.withheld.some((w) => w.eventId === "synthetic-pending-001"));
t("catalog event 形狀", (() => { const e = catalog.events[0];
  return "eventId" in e && Array.isArray(e.artistIds) && Array.isArray(e.sessions); })());

// ---------- U01 reminder ----------
const uiCatalog = { artists: catalog.artists, events: [...catalog.events,
  { eventId: "synthetic-joint-001", artistIds: ["ive"], sessions: joint.sessions }] };
t("U01 已知 eventId 無 session 放行",
  validateReminderRequest(uiCatalog, { eventId: ids[0] }).basis === "catalog");
t("U01 已知 + 所屬 session 放行",
  validateReminderRequest(uiCatalog, { eventId: "synthetic-joint-001", sessionId: "s1" }).ok);
t("U01 session 不屬於活動拒絕",
  validateReminderRequest(uiCatalog, { eventId: "synthetic-joint-001", sessionId: "nope" }).errorCode === "UNKNOWN_SESSION");
t("U01 合法格式但未知 eventId 拒絕（原缺陷）", (() => {
  const r = validateReminderRequest(uiCatalog, { eventId: "ive-not-in-catalog-9999" });
  return !r.ok && !r.dispatch && r.errorCode === "UNKNOWN_EVENT";
})());
t("U01 格式不合法拒絕",
  validateReminderRequest(uiCatalog, { eventId: "../etc/passwd" }).errorCode === "INVALID_EVENT_ID");
const trusted = [{ snapshotId: "snap-1", capturedAt: "2026-12-01T00:00:00Z",
  event: { eventId: "ive-old-0001", title: "SYNTHETIC old", sessions: [{ sessionId: "o1" }] } }];
t("U01 只有標記、快照不受信任拒絕", validateReminderRequest(uiCatalog,
  { eventId: "ive-old-0001", historicalSnapshot: { source: "historical-snapshot", snapshotId: "snap-1", capturedAt: "2026-12-01" } }
).errorCode === "UNTRUSTED_SNAPSHOT");
t("U01 受信任歷史快照明示放行", validateReminderRequest(uiCatalog,
  { eventId: "ive-old-0001", sessionId: "o1",
    historicalSnapshot: { source: "historical-snapshot", snapshotId: "snap-1", capturedAt: "2026-12-01T00:00:00Z" } },
  { trustedSnapshots: trusted }).basis === "historical-snapshot");
t("U01 快照 eventId 不一致拒絕", validateReminderRequest(uiCatalog,
  { eventId: "ive-other-0002",
    historicalSnapshot: { source: "historical-snapshot", snapshotId: "snap-1", capturedAt: "2026-12-01T00:00:00Z" } },
  { trustedSnapshots: trusted }).errorCode === "SNAPSHOT_MISMATCH");
let providerCalls = 0;
const provider = async () => { providerCalls++; return { queued: true }; };
const blocked = await dispatchReminder(uiCatalog, { eventId: "ive-not-in-catalog-9999" }, provider);
t("U01 未知不派發，provider 零呼叫", !blocked.dispatched && providerCalls === 0);
const sent = await dispatchReminder(uiCatalog, { eventId: ids[0] }, provider);
t("U01 已知才派發", sent.dispatched && providerCalls === 1 && sent.providerResult.queued);

t("含大寫的真實舊 ID 不被格式閘門擋（3 筆 auto-ivejp-OF…）", (() => {
  const upper = ids.filter((id) => /[A-Z]/.test(id));
  return upper.length === 3 && upper.every((id) => validateReminderRequest(uiCatalog, { eventId: id }).ok);
})());

console.log(`\nTOTAL pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
