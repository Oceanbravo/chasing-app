// RC2-CLOSURE 定向測試（PM10 P0-1 動態筆數／P0-2 子場次投影）
// 合成 154/155/156 只驗運行期行為，不宣稱是真實行程；子場次用 6618da84 真實 3 筆原文。
import { readFileSync } from "node:fs";
import { ADMISSION, normalizeEvent, sessionSchedule, validateEvent, validateReminderRequest } from "../data-layer/multi-artist.mjs";
import { PUBLISHED_SNAPSHOT_SOURCE_ID, fromLegacyEventsJson, toUiCatalog, updatePublicCatalog } from "../data-layer/adapter.mjs";

let pass = 0, fail = 0;
const t = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : " " + extra}`); };
const fixture = JSON.parse(readFileSync(new URL("./fixtures/legacy-sessions-6618da84.json", import.meta.url)));

// ---- P0-2 子場次
const cat = toUiCatalog(fromLegacyEventsJson(fixture), { includeLegacyPublished: true });
t("3 筆日本活動各 4 場、共 12 場", cat.events.length === 3 && cat.events.every(e => e.sessions.length === 4)
  && cat.events.reduce((n,e)=>n+e.sessions.length,0) === 12);
const raw = Object.fromEntries(fixture.events.map(e => [e.id, e]));
t("label/note/start_time 原文逐場保留", cat.events.every(e => e.sessions.every((s,i) =>
  s.label === raw[e.eventId].sessions[i].label && s.note === raw[e.eventId].sessions[i].note
  && s.startTime === raw[e.eventId].sessions[i].start_time)));
t("未知時區一律 null 且不可排程", cat.events.every(e => e.sessions.every(s => s.timezone === null && sessionSchedule(s) === null)));
t("未公布時間保持 null（1/16、1/17）", cat.events.filter(e => e.dateStart > "2026-12-31").every(e => e.sessions.every(s => s.startTime === null)));
t("子場次 ID 唯一（12）", new Set(cat.events.flatMap(e => e.sessions.map(s => s.sessionId))).size === 12);
const rerun = toUiCatalog(fromLegacyEventsJson(fixture), { includeLegacyPublished: true });
t("重跑 ID 穩定", JSON.stringify(rerun.events.map(e=>e.sessions.map(s=>s.sessionId))) === JSON.stringify(cat.events.map(e=>e.sessions.map(s=>s.sessionId))));
const reordered = JSON.parse(JSON.stringify(fixture)); reordered.events[0].sessions.reverse();
const rc = toUiCatalog(fromLegacyEventsJson(reordered), { includeLegacyPublished: true });
const idByLabel = c => Object.fromEntries(c.events[0].sessions.map(s => [s.label, s.sessionId]));
t("重新排序 ID 不變", JSON.stringify(idByLabel(rc)) === JSON.stringify(Object.fromEntries(Object.entries(idByLabel(cat)).reverse()))
  || Object.entries(idByLabel(cat)).every(([k,v]) => idByLabel(rc)[k] === v));
const timeChanged = JSON.parse(JSON.stringify(fixture)); timeChanged.events[0].sessions[0].start_time = "15:00";
t("時間更新不換 ID", toUiCatalog(fromLegacyEventsJson(timeChanged),{includeLegacyPublished:true}).events[0].sessions[0].sessionId === cat.events[0].sessions[0].sessionId);
t("子場次不增加父活動計數／校驗全過", cat.events.length === 3 && fromLegacyEventsJson(fixture).every(e => validateEvent(e).ok));
const selectedSnapshot={source:"historical-snapshot",snapshotId:"explicit-selection",capturedAt:"2026-12-31T00:00:00Z"};
t("reminder 接受有可信選場快照的真實子場次 ID、拒絕偽造", validateReminderRequest(cat,{eventId:cat.events[0].eventId,sessionId:cat.events[0].sessions[0].sessionId,historicalSnapshot:selectedSnapshot},{trustedSnapshots:[{...selectedSnapshot,event:cat.events[0]}]}).ok
  && !validateReminderRequest(cat,{eventId:cat.events[0].eventId,sessionId:"fake-session"}).ok);
const dupLabel = fromLegacyEventsJson({events:[{id:"synthetic-dup-001",star:"IVE",title:"S",date:"2027-01-01",location:"x",city:"y",
  sessions:[{label:"同名",start_time:"10:00",note:"a"},{label:"同名",start_time:"11:00",note:"b"},{label:"壞時間",start_time:"下午",note:null}]}]})[0];
t("同 label 仍唯一、非 HH:MM 時間 null", new Set(dupLabel.sessions.map(s=>s.sessionId)).size === 3 && dupLabel.sessions[2].startTime === null);
t("normalize 保留 label/note", normalizeEvent({eventId:"x-1",title:"t",artistIds:["ive"],admission:ADMISSION.PENDING,
  sessions:[{sessionId:"s1",label:"L",note:"N"}]}).sessions[0].label === "L");
t("無 sessions 舊條目仍為空陣列（不展開）", fromLegacyEventsJson({events:[{id:"synthetic-plain-1",star:"IVE",title:"S",date:"2027-01-01"}]})[0].sessions.length === 0);

// ---- P0-1 動態筆數（合成）
const row = i => ({ id:`synthetic-pub-${String(i).padStart(4,"0")}`, star:"IVE", title:`SYNTHETIC ${i}`, date:"2027-02-01", location:"合成", city:"合成" });
const snap = rows => ({ sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events: rows } });
const base = Array.from({length:155},(_,i)=>row(i+1));
const r155 = updatePublicCatalog(null, snap(base));
t("155 合成快照 → 155", r155.ok && r155.catalog.events.length === 155);
const r156 = updatePublicCatalog(r155.catalog, snap([...base, row(156)]));
t("156 → 新增可見", r156.ok && r156.catalog.events.length === 156 && r156.catalog.events.some(e=>e.eventId==="synthetic-pub-0156"));
const r154 = updatePublicCatalog(r155.catalog, snap(base.slice(1)));
t("154 → 已移除 ID 不保留", r154.ok && r154.catalog.events.length === 154 && !r154.catalog.events.some(e=>e.eventId==="synthetic-pub-0001"));
const badCases = {
  "非法 ID 整份拒絕並保留舊索引": snap([...base, {...row(999), id:"bad id!"}]),
  "重複 ID 拒絕並保留舊索引": snap([...base, row(1)]),
  "僅大小寫不同視為重複": snap([...base, {...row(998), id:"SYNTHETIC-PUB-0001"}]),
  "錯誤來源保留舊索引": { sourceId:"candidate-scrape", data:{events:base} },
  "空快照保留舊索引": snap([]),
  "自帶 admission 的候選形狀拒絕": snap([...base, {...row(997), admission:"ALLOW"}]),
  "未登記 star 拒絕": snap([...base, {...row(996), star:"UNKNOWN"}]),
};
for (const [name, s] of Object.entries(badCases)) {
  const r = updatePublicCatalog(r155.catalog, s);
  t(name, !r.ok && r.retainedPrevious && r.catalog === r155.catalog && r.errors.length > 0, JSON.stringify(r.errors));
}
const internal = [
  normalizeEvent({eventId:"synthetic-pending-1",title:"P",artistIds:["aespa"],admission:ADMISSION.PENDING,dateStart:"2027-03-01"}),
  normalizeEvent({eventId:"synthetic-exclude-1",title:"E",artistIds:["twice"],admission:ADMISSION.EXCLUDE,dateStart:"2027-03-01"}),
  normalizeEvent({eventId:"synthetic-fakelegacy-1",title:"L",artistIds:["aespa"],admission:ADMISSION.LEGACY,dateStart:"2027-03-01"}),
  normalizeEvent({eventId:"synthetic-fakeallow-1",title:"A",artistIds:["twice"],admission:ADMISSION.ALLOW,dateStart:"2027-03-01",
    admissionProof:{decisionId:"fake",decidedBy:"x",decidedAt:"2026-12-19",scope:"public"}}),
];
const gated = updatePublicCatalog(null, snap(base), { internalEvents: internal });
t("未准入/偽 legacy/無台帳 ALLOW 全擋下且可稽核", gated.ok && gated.catalog.events.length === 155
  && internal.every(e => gated.catalog.withheld.some(w => w.eventId === e.eventId)));
const allowed = updatePublicCatalog(null, snap(base), { internalEvents:[internal[3]], admissionLedger:["fake"] });
t("ALLOW 僅在台帳內才放行（合成台帳）", allowed.catalog.events.length === 156);
t("無舊索引時錯誤來源回 null 不造資料", updatePublicCatalog(null,{sourceId:"x",data:{events:base}}).catalog === null);
t("三團藝人照常輸出、未准入無假行程", r155.catalog.artists.some(a=>a.id==="aespa") && r155.catalog.artists.some(a=>a.id==="twice")
  && r155.catalog.events.every(e=>e.artistIds.includes("ive")));

console.log(`\nRC2-CLOSURE 定向測試：${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
