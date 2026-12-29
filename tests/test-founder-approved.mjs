// 創始人限定簽核真檔測試（2026-12-21 清假輪：aespa 四場拆筆＋NAYEON＝5 筆；2026-12-24 創始人確認拆四筆在簽核範圍內）。
// 執行：node tests/test-founder-approved.mjs ；任何失敗非零退出。
import {currentCache, matchesRoster} from './support/snapshot.mjs';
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
t("簽核檔恰 5 筆且 id 與程式台帳一致",
  file.events.length === 5 && JSON.stringify(file.events.map(e => e.eventId).sort()) === JSON.stringify([...ledgerIds].sort()));
t("簽核 proof 明示 decisionId／founder／時刻／public",
  file.decisionId === "FOUNDER-20261220-AESPA-NAYEON" && file.decidedBy === "founder"
  && file.decidedAt === "2026-12-20T17:11:00+08:00" && file.scope === "public"
  && file.events.every(e => JSON.stringify(e.admissionProof) === JSON.stringify(FOUNDER_DECISION)));
t("KBS 與 docomo 限定不在檔內", !/KBS|ドコモ|docomo|Lemino/i.test(JSON.stringify(file.events)));
const approved = validateFounderApproved(file);
t("真檔整份校驗通過", Array.isArray(approved) && approved.length === 5);

// ---- 經 ALLOW＋台帳閘門
const exactCatalog = (response, name) => response.ok && matchesRoster(response.catalog.events, name, "eventId");
const result = run(approved, [FOUNDER_DECISION.decisionId]);
t("catalog ＝ 現行 legacy ＋ 5 簽核候選", exactCatalog(result,"combined"),
  `${result.ok} ${result.catalog?.events.length}`);
t("legacy ID 全保留", snapshot.events.every(r => result.catalog.events.some(e => e.eventId === r.id)));
t("withheld 不含簽核筆", !result.catalog.withheld.some(w => ledgerIds.includes(w.eventId)));

// ---- 反例：整檔不採用／閘門全擋
const third = clone(file);
third.events.push({ ...clone(file.events[0]), eventId: "pending-third-event", admission: "PENDING_REVIEW",
  legacy: { ...clone(file.events[0].legacy), id: "pending-third-event" } });
t("塞第六筆 PENDING → 整檔不採用", validateFounderApproved(third) === null);
const thirdAllow = clone(third); thirdAllow.events[5].admission = "ALLOW";
t("塞第六筆自稱 ALLOW → 整檔不採用", validateFounderApproved(thirdAllow) === null);
const swapped = clone(file); swapped.events[0].legacy.date = "2027-03-07";
t("同 id 換日期 → 整檔不採用", validateFounderApproved(swapped) === null);
const badProof = clone(file); badProof.events[1].admissionProof.decisionId = "FORGED";
t("proof 不符 → 整檔不採用", validateFounderApproved(badProof) === null);
const missing = clone(file); missing.events.pop();
t("少一筆 → 整檔不採用", validateFounderApproved(missing) === null);
t("無台帳 → ALLOW 全擋、只剩原 ID", exactCatalog(run(approved, null), "legacy"));
t("台帳 decisionId 不符 → 全擋", exactCatalog(run(approved, ["OTHER-DECISION"]), "legacy"));
t("PENDING 形狀進閘門也擋",
  exactCatalog(run(approved.map(e => ({ ...e, admission: "PENDING_REVIEW" })), [FOUNDER_DECISION.decisionId]), "legacy"));

// ---- NAYEON solo 與 UI 投影
const nayeon = result.catalog.events.find(e => e.eventId === "nayeon-mg-tokyo-20270123");
const aespaAll = result.catalog.events.filter(e => e.artistIds?.includes("aespa"));
const aespa = aespaAll.find(e => e.eventId === "aespa-20270403-synk-complaexity-japan-osaka");
t("NAYEON 內部 solo（artistIds 空＋memberIds）",
  nayeon.artistIds.length === 0 && JSON.stringify(nayeon.memberIds) === '["twice-nayeon"]');
t("NAYEON UI 投影歸 twice 頁", JSON.stringify(uiArtistIds(nayeon, result.catalog.artists)) === '["twice"]');
t("aespa 四場各一筆、UI 投影仍 aespa、無 sessions",
  aespaAll.length === 4 && aespaAll.every(e => JSON.stringify(uiArtistIds(e, result.catalog.artists)) === '["aespa"]' && e.sessions.length === 0)
  && JSON.stringify(aespaAll.map(e => e.legacy.date).sort()) === '["2027-03-06","2027-03-07","2027-04-03","2027-04-04"]');
t("顯示列不宣稱 TWICE 全團出演", nayeon.legacy.desc.includes("非 TWICE 全團出演"));

// ---- 顯示列校驗（validScheduleItem 等效）與文案界線
const strings = a => a == null || (Array.isArray(a) && a.every(v => typeof v === "string"));
const validRow = e => e && ["id", "title", "star"].every(k => typeof e[k] === "string" && e[k].trim())
  && /^\d{4}-\d{2}-\d{2}$/.test(e.date)
  && ["time","location","city","scope","ticket_url","desc","platform","eligibility","steps","deadline","official_url"]
    .every(k => e[k] == null || typeof e[k] === "string")
  && strings(e.tags) && strings(e.route) && strings(e.guide?.checklist) && strings(e.guide?.security);
t("5 顯示列過等效校驗、無 admission 欄、star 合法",
  [...aespaAll, nayeon].every(e => validRow(e.legacy) && !("admission" in e.legacy)
    && ["IVE", "aespa", "TWICE"].includes(e.legacy.star)));
t("併後陣列可當公開快照重驗（離線恢復）",
  exactCatalog(updatePublicCatalog(null, { sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID,
    data: { events: [...snapshot.events, ...aespaAll.map(e => e.legacy), nayeon.legacy] } }), "combined"));
const aespaText = JSON.stringify(aespaAll.map(e => e.legacy)), nayeonText = JSON.stringify(nayeon.legacy);
t("aespa 四筆明列四場／已截止／未明示時區／票價／無死抽選入口",
  ["2027-03-06","2027-03-07","2027-04-03","2027-04-04","東京ドーム","京セラドーム大阪",
   "2026-12-20 23:59","已截止","プレミアムシート","後日發表","官方未明示時區","14,800","1,000","最多 4 張"].every(s => aespaText.includes(s))
  && aespaAll.every(e => e.legacy.ticket_url === "") && !aespaText.includes("tickebo") && !/JST|KST/.test(aespaText));
t("NAYEON 明列入金済／登記不延期／ONCE 發號風險／名額／不需 FC／購買已截止",
  ["入金済","2026-12-25 18:00","不延期","12-23 傍晚後","購買已截止","50 名","30 名","200 名",
   "購買已截止","現在購買已無抽選序號","僅通知當選者","官方未明示時區"].every(s => nayeonText.includes(s))
  && !/JST|KST/.test(nayeonText));

// ---- entryEvidence 靜態比對（index.html 逐筆證據與顯示列逐字相符）
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
for (const [e, url, kind] of [
  ...aespaAll.map(e => [e, "https://aespa-official.jp/news/dometour2027-general/", "official"]),
  [nayeon, "https://www.twicejapan.com/news/detail/2059", "official"]]) {
  const row = e.legacy;
  t(`entryEvidence ${row.id} date/url/artist/kind 逐字相符且入口在顯示列`,
    html.includes(`['${row.id}',{date:'${row.date}',url:'${new URL(url).href}',artist:'${row.star}',kind:'${kind}'}]`)
    && [row.official_url, row.ticket_url].includes(url));
}
t("visibleStars 改資料驅動、不再寫死三團", html.includes("function visibleStars()") && html.includes("eventArtistKey") && !html.includes("['IVE','aespa','TWICE'].includes(s.name)"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
t("SW 快取版本 且簽核檔 no-store", currentCache(sw) && sw.includes("/data/founder-approved.json"));
t("events.json 現行 ID 多團白名單、無 vote_url、隔離 2 筆不在",
  matchesRoster(snapshot.events,"legacy") && snapshot.events.every(r => ["IVE","i-dle","KiiiKiii","IU"].includes(r.star) && !("vote_url" in r))
  && !snapshot.events.some(r => ["ive-sg-1223","ive-minive-hk-1204"].includes(r.id)));

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
