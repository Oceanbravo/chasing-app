// HOLD 產物級驗收（maker 自測，非獨立 QA）：從實際待發布產物查
// UID／欄位，不只查 UI 或檔案數。執行：node tests/test-hold-aespa-artifacts.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isHoldEventId, textHasHoldContent } from "../assets/founder-approved.mjs";
import { loadHoldSource } from "./hold-fixture.mjs";
import { allSubscriptions, buildIcs, icsStamp, calendarSnapshot, calendarBytes } from "../scripts/generate-calendar-ics.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e.message}`); }
};

const holdSource = loadHoldSource();
if (!holdSource) console.log("SKIP HOLD 原文產物用例（未設 CHASING_HOLD_SOURCE 私有 fixture）");
const holdIds = holdSource ? holdSource.records.map((r) => r.eventId) : [];
const holdNeedles = holdSource ? [...new Set(holdSource.records.flatMap((r) => [
  r.eventId, r.icsUid, r.publishedSnapshotRecord.title,
  r.publishedSnapshotRecord.sourceUrl, r.publishedSnapshotRecord.official_url,
]).filter(Boolean))] : [];

// 依賴閉包 = 實際待發布輸出集合（builder 同一口徑）
const closure = JSON.parse(execFileSync("node",
  ["scripts/build-public-release.mjs", "--print-closure"], { cwd: root, encoding: "utf8" }));
const closurePaths = closure.map((c) => c.path).sort();
const allow = rd("config/publication-allowlist.json");

t("閉包恰 102 且與白名單相等、30 approved A pin、72 pending", () => {
  assert.equal(closurePaths.length, 102);
  assert.deepEqual(allow.files.map((f) => f.path).sort(), closurePaths);
  assert.equal(allow.files.filter((f) => f.review_status === "approved").length, 30);
  assert.equal(allow.files.filter((f) => f.review_status === "pending-founder-approval").length, 72);
});

t("留存包不在候選樹／閉包／白名單，curated 不在閉包", () => {
  assert.ok(!fs.existsSync(path.join(root, "data/hold/founder-hold-source.json")),
    "retention pack must not be in public candidate tree");
  for (const p of ["data/hold/founder-hold-source.json", "data/curated-events.json", "data/state.json"]) {
    assert.ok(!closurePaths.includes(p), p);
    assert.ok(!allow.files.some((f) => f.path === p), p);
  }
});

t("全部 102 產物無 HOLD ID／UID／標題／官方連結欄位", () => {
  for (const p of closurePaths) {
    const buf = fs.readFileSync(path.join(root, p));
    if (buf.includes(0)) continue; // PNG 等二進位不含文字欄位
    const text = buf.toString("utf8");
    for (const needle of holdNeedles) {
      assert.ok(!text.includes(needle), `${p} contains HOLD needle`);
    }
    assert.ok(!textHasHoldContent(text), `${p} contains HOLD fingerprint/identity`);
  }
});

t("訪客 JSON：events 186／founder 1／venues・tickets 無 HOLD 引用", () => {
  const ev = rd("data/events.json"), fa = rd("data/founder-approved.json");
  const ven = rd("data/venues.json"), tk = rd("data/tickets.json");
  assert.equal(ev.events.length, 186);
  assert.ok(!ev.events.some((e) => isHoldEventId(e.id)));
  assert.equal(fa.events.length, 1);
  assert.ok(!fa.events.some((e) => isHoldEventId(e.eventId)));
  assert.ok(!ven.venues.some((v) => (v.eventIds || []).some(isHoldEventId)));
  assert.ok(!tk.tickets.some((x) => isHoldEventId(x.eventId)));
});

t("63 檔 ICS（單團＋全組合）無 HOLD UID，aespa 單團檔 0 場、all 39 場（12/31，含 NAYEON）", () => {
  const subs = allSubscriptions();
  assert.equal(subs.length, 63);
  for (const { slug } of subs) {
    const text = fs.readFileSync(path.join(root, "calendar", slug + ".ics"), "utf8");
    for (const id of holdIds) assert.ok(!text.includes(id), `${slug} ${id}`);
    for (const m of text.matchAll(/^UID:(.+)$/gm)) {
      assert.ok(!isHoldEventId(m[1].trim().replace(/@chasing$/, "")), slug);
    }
  }
  const aespa = fs.readFileSync(path.join(root, "calendar/aespa.ics"), "utf8");
  assert.equal((aespa.match(/BEGIN:VEVENT/g) || []).length, 0);
  const all = fs.readFileSync(path.join(root, "calendar/all.ics"), "utf8");
  assert.equal((all.match(/^UID:/gm) || []).length, 39);
  assert.match(all, /^UID:nayeon-mg-tokyo-20270123@chasing/m);
});

t("固定生成日期 2026-12-31 重跑 ICS 與已提交 63 檔逐字相同（無漂移）", () => {
  const view = calendarSnapshot(rd("data/events.json"), rd("data/founder-approved.json"));
  for (const sub of allSubscriptions()) {
    const committed = fs.readFileSync(path.join(root, "calendar", sub.slug + ".ics"), "utf8");
    assert.equal(calendarBytes(view, sub, "2026-12-31", committed), committed, sub.slug);
  }
});

t("ICS 生成器對混入 HOLD 列的輸入也排除（管線回填防線）", () => {
  if (!holdSource) { console.log("SKIP (no fixture)"); return; }
  const ev = rd("data/events.json");
  const poisoned = [...ev.events, ...holdSource.records.map((r) => r.publishedSnapshotRecord)];
  const ics = buildIcs(poisoned, ["IVE", "i-dle", "KiiiKiii", "IU", "aespa", "NAYEON"],
    "2026-12-29", "20261229T114802Z");
  for (const id of holdIds) assert.ok(!ics.includes(id));
  assert.equal((ics.match(/^UID:/gm) || []).length, 40); // 2026-12-29 口径含当日场次，比 12-31 all.ics 多1
});

t("同一份守衛接線：列表／票務／日曆／離線／收藏／管線／構建", () => {
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  for (const needle of ["isHoldEventId(e.id)", "isHoldEventId(n.eventId)",
    "isHoldEventId(ev.id)", "hadHoldRows", "ChasingHold"]) {
    assert.ok(index.includes(needle), `index.html missing ${needle}`);
  }
  const r04 = fs.readFileSync(path.join(root, "assets/r04-integration.js"), "utf8");
  assert.ok(r04.includes("暫緩公開（HOLD，不顯示行程內容）"));
  const cloud = fs.readFileSync(path.join(root, "assets/cloud-favorites.js"), "utf8");
  assert.ok(cloud.includes("ChasingHold"));
  for (const p of ["scripts/generate-calendar-ics.mjs", "scripts/fetch-events.mjs",
    "scripts/build-public-release.mjs", "assets/catalog.mjs"]) {
    assert.ok(fs.readFileSync(path.join(root, p), "utf8").includes("isHoldEventId"), p);
  }
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  assert.ok(sw.includes("'chasing-v90'"));
  assert.ok(!sw.includes("founder-hold-source"));
});

t("真實構建未授權拒絕：BLOCKED exit 2（72 pending）", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "chasing-hold-build-"));
  const r = spawnSync("node", ["scripts/build-public-release.mjs", "--out", path.join(out, "dist/public")],
    { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.ok((r.stdout + r.stderr).includes("BLOCKED: 72"));
  assert.ok(!fs.existsSync(path.join(out, "dist/public")));
  fs.rmSync(out, { recursive: true, force: true });
});

t("合成授權構建：乾淨產物可建、注入 HOLD UID 即整批失敗", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chasing-hold-synth-"));
  try {
    for (const p of [...closurePaths, "scripts/build-public-release.mjs",
      "scripts/publication-path.mjs", "assets/founder-approved.mjs",
      "data-layer/multi-artist.mjs", "data-layer/registry.mjs", "data-layer/registry.json"]) {
      fs.mkdirSync(path.join(tmp, path.dirname(p)), { recursive: true });
      fs.copyFileSync(path.join(root, p), path.join(tmp, p));
    }
    const synthAllow = cloneAllowApproved();
    fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "config/publication-allowlist.json"), JSON.stringify(synthAllow, null, 2));
    const build = () => spawnSync("node",
      ["scripts/build-public-release.mjs", "--root", tmp, "--out", path.join(tmp, "dist/public")],
      { cwd: tmp, encoding: "utf8" });
    let r = build();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const builtEvents = JSON.parse(fs.readFileSync(path.join(tmp, "dist/public/data/events.json"), "utf8"));
    assert.equal(builtEvents.events.length, 186);
    assert.ok(!fs.existsSync(path.join(tmp, "dist/public/data/hold")));
    // Inject a HOLD UID into a calendar artifact and re-pin it as approved:
    // the HOLD artifact gate must still refuse the whole build.
    const icsPath = path.join(tmp, "calendar/aespa.ics");
    if (!holdSource) { console.log("SKIP synthetic HOLD build negatives (no fixture)"); return; }
    const poisoned = fs.readFileSync(icsPath, "utf8").replace("END:VCALENDAR",
      `BEGIN:VEVENT\r\nUID:${holdIds[0]}@chasing\r\nEND:VEVENT\r\nEND:VCALENDAR`);
    fs.writeFileSync(icsPath, poisoned);
    const entry = synthAllow.files.find((f) => f.path === "calendar/aespa.ics");
    entry.sha256 = crypto.createHash("sha256").update(poisoned).digest("hex");
    fs.writeFileSync(path.join(tmp, "config/publication-allowlist.json"), JSON.stringify(synthAllow, null, 2));
    r = build();
    assert.notEqual(r.status, 0);
    assert.ok((r.stdout + r.stderr).includes("HOLD event leaked"), r.stdout + r.stderr);
    assert.ok(!fs.existsSync(path.join(tmp, "dist/public")));
    // R02: title-only and source-url-only artifacts (no ID/UID) must
    // also block the build via title/source-url fingerprints.
    if (holdSource) {
      const cleanIcs = fs.readFileSync(path.join(root, "calendar/aespa.ics"), "utf8");
      const negatives = [
        ["title-only", holdSource.records[0].publishedSnapshotRecord.title],
        ["source-url-only", holdSource.records[0].publishedSnapshotRecord.sourceUrl],
        ["founder-title-only", holdSource.records[1].founderApprovedRecord.title],
        ["founder-source-url-only", holdSource.records[1].founderApprovedRecord.sources[0].url],
      ];
      for (const [label, needle] of negatives) {
        const poisoned2 = cleanIcs.replace("END:VCALENDAR",
          `BEGIN:VEVENT\r\nSUMMARY:${needle}\r\nEND:VEVENT\r\nEND:VCALENDAR`);
        fs.writeFileSync(icsPath, poisoned2);
        entry.sha256 = crypto.createHash("sha256").update(poisoned2).digest("hex");
        fs.writeFileSync(path.join(tmp, "config/publication-allowlist.json"), JSON.stringify(synthAllow, null, 2));
        const r2 = build();
        assert.notEqual(r2.status, 0, label);
        assert.ok((r2.stdout + r2.stderr).includes("HOLD event leaked"), label);
        assert.ok(!fs.existsSync(path.join(tmp, "dist/public")), label);
        console.log(`  build negative blocked: ${label}`);
      }
    } else {
      console.log("SKIP title/source-url build negatives (no fixture)");
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  function cloneAllowApproved() {
    const a = JSON.parse(JSON.stringify(allow));
    for (const f of a.files) f.review_status = "approved"; // synthetic only, tmp copy
    return a;
  }
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
