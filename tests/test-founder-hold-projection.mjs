// 創始人限定簽核公開列測試（2026-12-30 HOLD：公開檔只剩 NAYEON 1 筆，
// HOLD 4 筆簽核不撤銷，留存包只在私有證據倉，經 CHASING_HOLD_SOURCE 讀）。
// 執行：node tests/test-founder-approved.mjs ；任何失敗非零退出。
import { readFileSync } from "node:fs";
import { loadHoldSource } from "./hold-fixture.mjs";
import { PUBLISHED_SNAPSHOT_SOURCE_ID, updatePublicCatalog } from "../data-layer/adapter.mjs";
import { FOUNDER_DECISION, FOUNDER_HOLD_COUNT, FOUNDER_LEDGER, isHoldEventId, uiArtistIds, validateFounderApproved } from "../assets/founder-approved.mjs";

let pass = 0, fail = 0, skip = 0;
const t = (name, cond, extra = "") => { if (cond === "skip") { skip++; console.log(`SKIP ${name}`); return; } cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : " " + extra}`); };
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const clone = (v) => JSON.parse(JSON.stringify(v));
const file = read("../data/founder-approved.json");
const snapshot = read("../data/events.json");
const holdSource = loadHoldSource();
if (!holdSource) console.log("SKIP HOLD 原文用例（未設 CHASING_HOLD_SOURCE 私有 fixture）");
const ledgerIds = Object.keys(FOUNDER_LEDGER);
const run = (internalEvents, admissionLedger) => updatePublicCatalog(null,
  { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: snapshot },
  { internalEvents, admissionLedger, protectedIds: new Set(ledgerIds), isHoldEventId });

// ---- 公開真檔與程式台帳
t("公開簽核檔恰 1 筆 NAYEON 且 id 與程式台帳一致",
  file.events.length === 1 && JSON.stringify(file.events.map(e => e.eventId)) === JSON.stringify(ledgerIds));
t("公開快照 186 筆且無 HOLD 身份",
  snapshot.events.length === 186 && !snapshot.events.some(e => isHoldEventId(e.id)));
t("簽核 proof 明示 decisionId／founder／時刻／public",
  file.decisionId === "FOUNDER-20261220-AESPA-NAYEON" && file.decidedBy === "founder"
  && file.decidedAt === "2026-12-20T17:11:00+08:00" && file.scope === "public"
  && file.events.every(e => JSON.stringify(e.admissionProof) === JSON.stringify(FOUNDER_DECISION)));
const approved = validateFounderApproved(file);
t("公開真檔整份校驗通過", Array.isArray(approved) && approved.length === 1);

// ---- HOLD 來源層留存（不刪除／不改號／不撤簽）
t("HOLD 來源層恰 4 筆且標明排除公開產物",
  !holdSource ? "skip" : holdSource.records.length === FOUNDER_HOLD_COUNT && holdSource.publicArtifact === false
  && holdSource.status === "HOLD" && holdSource.founderSignOff.revoked === false);
t("HOLD 原 ID／ICS UID／簽核 proof／來源紀錄完整保留",
  !holdSource ? "skip" : holdSource.records.every(r => isHoldEventId(r.eventId)
    && r.icsUid === `${r.eventId}@chasing`
    && r.founderApprovedRecord.eventId === r.eventId
    && r.founderApprovedRecord.admissionProof.decisionId === FOUNDER_DECISION.decisionId
    && r.publishedSnapshotRecord.id === r.eventId
    && r.curatedRecord.id === r.eventId
    && Array.isArray(r.founderApprovedRecord.sources) && r.founderApprovedRecord.sources.length > 0));
t("HOLD 身份不在公開台帳／公開檔",
  !holdSource ? "skip" : holdSource.records.every(r => !Object.hasOwn(FOUNDER_LEDGER, r.eventId)
    && !file.events.some(e => e.eventId === r.eventId)));

// ---- 經 ALLOW＋台帳閘門
const result = run(approved, [FOUNDER_DECISION.decisionId]);
t("catalog ＝ 186 legacy ＋ 1 NAYEON ＝ 187", result.ok && result.catalog.events.length === 187,
  `${result.ok} ${result.catalog?.events.length}`);
t("legacy ID 全保留", snapshot.events.every(r => result.catalog.events.some(e => e.eventId === r.id)));
t("withheld 不含公開簽核筆", !result.catalog.withheld.some(w => ledgerIds.includes(w.eventId)));

// ---- 反例：整檔不採用／閘門全擋
const extra = clone(file);
extra.events.push({ ...clone(file.events[0]), eventId: "pending-extra-event", admission: "PENDING_REVIEW",
  legacy: { ...clone(file.events[0].legacy), id: "pending-extra-event" } });
t("塞額外 PENDING 筆 → 整檔不採用", validateFounderApproved(extra) === null);
const holdIn = clone(file);
if (holdSource) holdIn.events.push(clone(holdSource.records[0].founderApprovedRecord)); else holdIn.events.push(clone(holdIn.events[0]));
t("塞 HOLD 簽核列回公開檔 → 整檔不採用", validateFounderApproved(holdIn) === null);
const swapped = clone(file); swapped.events[0].legacy.date = "2027-01-24";
t("同 id 換日期 → 整檔不採用", validateFounderApproved(swapped) === null);
const badProof = clone(file); badProof.events[0].admissionProof.decisionId = "FORGED";
t("proof 不符 → 整檔不採用", validateFounderApproved(badProof) === null);
const missing = clone(file); missing.events.pop();
t("少一筆 → 整檔不採用", validateFounderApproved(missing) === null);
t("無台帳 → ALLOW 全擋、只剩 186", run(approved, null).catalog.events.length === 186);
t("台帳 decisionId 不符 → 全擋", run(approved, ["OTHER-DECISION"]).catalog.events.length === 186);
t("PENDING 形狀進閘門也擋",
  run(approved.map(e => ({ ...e, admission: "PENDING_REVIEW" })), [FOUNDER_DECISION.decisionId]).catalog.events.length === 186);

// ---- NAYEON solo 與 UI 投影（既有行為不變）
const nayeon = result.catalog.events.find(e => e.eventId === "nayeon-mg-tokyo-20270123");
t("NAYEON 內部 solo（artistIds 空＋memberIds）",
  nayeon.artistIds.length === 0 && JSON.stringify(nayeon.memberIds) === '["twice-nayeon"]');
t("NAYEON UI 投影歸 twice 頁", JSON.stringify(uiArtistIds(nayeon, result.catalog.artists)) === '["twice"]');
t("顯示列不宣稱 TWICE 全團出演", nayeon.legacy.desc.includes("非 TWICE 全團出演"));
t("併後陣列可當公開快照重驗（離線恢復）",
  updatePublicCatalog(null, { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID,
    data: { events: [...snapshot.events, nayeon.legacy] } }, { isHoldEventId }).catalog.events.length === 187);

// ---- SW：v88 且簽核檔 network-only 不預快取
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const dataAssets = sw.match(/const DATA_ASSETS = \[([\s\S]*?)\];/)?.[1] || "";
t("SW v88 且簽核檔 no-store 不預快取",
  sw.includes("'chasing-v88'") && sw.includes("/data/founder-approved.json")
  && !dataAssets.includes("founder-approved"));

console.log(`\n${pass} PASS / ${fail} FAIL / ${skip} SKIP`);
process.exit(fail ? 1 : 0);
