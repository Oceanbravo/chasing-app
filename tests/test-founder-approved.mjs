// 創始人限定簽核（2026-12-20 aespa／NAYEON 恰 2 筆）真檔測試。
// 執行：node tests/test-founder-approved.mjs ；任何失敗非零退出。
import { readFileSync } from "node:fs";
import { PUBLISHED_SNAPSHOT_SOURCE_ID, updatePublicCatalog } from "../data-layer/adapter.mjs";
import { FOUNDER_DECISION, FOUNDER_LEDGER, uiArtistIds, validateFounderApproved } from "../assets/founder-approved.mjs";

let pass = 0, fail = 0;
const t = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : " " + extra}`); };
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const clone = (v) => JSON.parse(JSON.stringify(v));
const file = read("../data/founder-approved.json");
const snapshot = read("../data/events.json");
const ledgerIds = Object.keys(FOUNDER_LEDGER);
const run = (internalEvents, admissionLedger) => updatePublicCatalog(null,
  { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: snapshot }, { internalEvents, admissionLedger });

// ---- 真檔與程式台帳
t("簽核檔恰 2 筆且 id 與程式台帳一致",
  file.events.length === 2 && JSON.stringify(file.events.map(e => e.eventId).sort()) === JSON.stringify([...ledgerIds].sort()));
t("簽核 proof 明示 decisionId／founder／時刻／public",
  file.decisionId === "FOUNDER-20261220-AESPA-NAYEON" && file.decidedBy === "founder"
  && file.decidedAt === "2026-12-20T17:11:00+08:00" && file.scope === "public"
  && file.events.every(e => JSON.stringify(e.admissionProof) === JSON.stringify(FOUNDER_DECISION)));
t("KBS 與 docomo 限定不在檔內", !/KBS|ドコモ|docomo|Lemino/i.test(JSON.stringify(file.events)));
const approved = validateFounderApproved(file);
t("真檔整份校驗通過", Array.isArray(approved) && approved.length === 2);

// ---- 經 ALLOW＋台帳閘門
const result = run(approved, [FOUNDER_DECISION.decisionId]);
t("catalog ＝ 155 legacy ＋ 2 簽核", result.ok && result.catalog.events.length === 157,
  `${result.ok} ${result.catalog?.events.length}`);
t("155 原 ID 全保留", snapshot.events.every(r => result.catalog.events.some(e => e.eventId === r.id)));
t("withheld 不含這 2 筆", !result.catalog.withheld.some(w => ledgerIds.includes(w.eventId)));

// ---- 反例：整檔不採用／閘門全擋
const third = clone(file);
third.events.push({ ...clone(file.events[0]), eventId: "pending-third-event", admission: "PENDING_REVIEW",
  legacy: { ...clone(file.events[0].legacy), id: "pending-third-event" } });
t("塞第三筆 PENDING → 整檔不採用", validateFounderApproved(third) === null);
const thirdAllow = clone(third); thirdAllow.events[2].admission = "ALLOW";
t("塞第三筆自稱 ALLOW → 整檔不採用", validateFounderApproved(thirdAllow) === null);
const swapped = clone(file); swapped.events[0].legacy.date = "2027-03-07";
t("同 id 換日期 → 整檔不採用", validateFounderApproved(swapped) === null);
const badProof = clone(file); badProof.events[1].admissionProof.decisionId = "FORGED";
t("proof 不符 → 整檔不採用", validateFounderApproved(badProof) === null);
const missing = clone(file); missing.events.pop();
t("少一筆 → 整檔不採用", validateFounderApproved(missing) === null);
t("無台帳 → ALLOW 全擋、只剩 155", run(approved, null).catalog.events.length === 155);
t("台帳 decisionId 不符 → 全擋", run(approved, ["OTHER-DECISION"]).catalog.events.length === 155);
t("PENDING 形狀進閘門也擋",
  run(approved.map(e => ({ ...e, admission: "PENDING_REVIEW" })), [FOUNDER_DECISION.decisionId]).catalog.events.length === 155);

// ---- NAYEON solo 與 UI 投影
const nayeon = result.catalog.events.find(e => e.eventId === "nayeon-mg-tokyo-20270123");
const aespa = result.catalog.events.find(e => e.eventId === "aespa-japan-dome-2027-general");
t("NAYEON 內部 solo（artistIds 空＋memberIds）",
  nayeon.artistIds.length === 0 && JSON.stringify(nayeon.memberIds) === '["twice-nayeon"]');
t("NAYEON UI 投影歸 twice 頁", JSON.stringify(uiArtistIds(nayeon, result.catalog.artists)) === '["twice"]');
t("aespa UI 投影仍 aespa、四場 sessions 時區 null",
  JSON.stringify(uiArtistIds(aespa, result.catalog.artists)) === '["aespa"]'
  && aespa.sessions.length === 4 && aespa.sessions.every(s => s.timezone === null)
  && JSON.stringify(aespa.sessions.map(s => s.date)) === '["2027-03-06","2027-03-07","2027-04-03","2027-04-04"]');
t("顯示列不宣稱 TWICE 全團出演", nayeon.legacy.desc.includes("非 TWICE 全團出演"));

// ---- 顯示列校驗（validScheduleItem 等效）與文案界線
const strings = a => a == null || (Array.isArray(a) && a.every(v => typeof v === "string"));
const validRow = e => e && ["id", "title", "star"].every(k => typeof e[k] === "string" && e[k].trim())
  && /^\d{4}-\d{2}-\d{2}$/.test(e.date)
  && ["time","location","city","scope","ticket_url","desc","platform","eligibility","steps","deadline","official_url"]
    .every(k => e[k] == null || typeof e[k] === "string")
  && strings(e.tags) && strings(e.route) && strings(e.guide?.checklist) && strings(e.guide?.security);
t("2 顯示列過等效校驗、無 admission 欄、star 合法",
  [aespa, nayeon].every(e => validRow(e.legacy) && !("admission" in e.legacy)
    && ["IVE", "aespa", "TWICE"].includes(e.legacy.star)));
t("併後陣列可當公開快照重驗（離線恢復）",
  updatePublicCatalog(null, { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID,
    data: { events: [...snapshot.events, aespa.legacy, nayeon.legacy] } }).catalog.events.length === 157);
const aespaText = JSON.stringify(aespa.legacy), nayeonText = JSON.stringify(nayeon.legacy);
t("aespa 明列四場／截止／未明示時區／票價／不寫任何人可申",
  ["2027-03-06","2027-03-07","2027-04-03","2027-04-04","東京ドーム","京セラドーム大阪",
   "2026-12-20 23:59","官方未明示時區","14,800","1,000","最多 4 張","免費註冊"].every(s => aespaText.includes(s))
  && !aespaText.includes("任何人可申") && !/JST|KST/.test(aespaText));
t("NAYEON 明列入金済／登記不延期／ONCE 發號風險／名額／不需 FC／庫存以官方為準",
  ["入金済","2026-12-25 18:00","不延期","2026-12-23 傍晚後","50 名","30 名","200 名",
   "不需歌迷會","庫存以官方為準","僅通知當選者","官方未明示時區"].every(s => nayeonText.includes(s))
  && !/JST|KST/.test(nayeonText));

// ---- entryEvidence 靜態比對（index.html 逐筆證據與顯示列逐字相符）
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
for (const [e, url, kind] of [
  [aespa, "https://ticket.tickebo.jp/sn/aespa_dome2027_ip", "ticket"],
  [nayeon, "https://www.twicejapan.com/news/detail/2059", "official"]]) {
  const row = e.legacy;
  t(`entryEvidence ${row.id} date/url/artist/kind 逐字相符且入口在顯示列`,
    html.includes(`['${row.id}',{date:'${row.date}',url:'${new URL(url).href}',artist:'${row.star}',kind:'${kind}'}]`)
    && [row.official_url, row.ticket_url].includes(url));
}
t("visibleStars 三團明示名單", html.includes("['IVE','aespa','TWICE'].includes(s.name)"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
t("SW v14 且簽核檔 no-store", sw.includes("'chasing-v14'") && sw.includes("/data/founder-approved.json"));
t("events.json 未動（155 筆全 IVE）",
  snapshot.events.length === 155 && snapshot.events.every(r => r.star === "IVE"));

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
