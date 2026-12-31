// CHASING 多藝人資料層 R02 —— 核心契約（零依賴 ESM，純函數為主）
// 獨立新寫增量，非 R01 原件；與 R01 報告一致的介面在 INTERFACE.md 註明。
//
// 契約要點（測試逐項覆蓋）：
// - 父活動／子場次：多人同台主計數 1；子場次不重複計數；多日範圍不自動展開成場次。
// - 成員 solo 不推導團體出演。
// - 去重先比藝人：同日同場不同團永不併；英文關鍵詞單獨永不判定藝人。
// - 時區明示不假設：無 timezone 就無 instant，永不預設 KST。
// - 准入閘門 fail-closed：PENDING／EXCLUDE 不公開；ALLOW 須 proof 形狀完整
//   且 decisionId 在 PM 准入台帳（admissionLedger）內；legacy 須明示開啟。
// - 失敗隔離：單源失敗或空回應不刪舊資料；匯入永不因「這次沒出現」而刪活動。
// - U01 reminder：只接受 catalog 已知 eventId，或受信任的歷史快照；
//   未知一律拒絕且不派發給 provider。

import { REGISTRY, artistById, memberById } from "./registry.mjs";

export const CONTRACT_VERSION = "2.0.0";

export const ERROR_CODES = Object.freeze({
  UNKNOWN_ARTIST: "UNKNOWN_ARTIST",
  NOT_FOLLOWABLE: "NOT_FOLLOWABLE",
  INVALID_EVENT: "INVALID_EVENT",
  INVALID_EVENT_ID: "INVALID_EVENT_ID",
  UNKNOWN_EVENT: "UNKNOWN_EVENT",
  SESSION_RECONFIRM_REQUIRED: "SESSION_RECONFIRM_REQUIRED",
  UNKNOWN_SESSION: "UNKNOWN_SESSION",
  UNTRUSTED_SNAPSHOT: "UNTRUSTED_SNAPSHOT",
  SNAPSHOT_MISMATCH: "SNAPSHOT_MISMATCH",
});

export class DataLayerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DataLayerError";
    this.code = code;
  }
}

const isNonEmptyString = (v) => typeof v === "string" && v.trim().length > 0;
const uniq = (arr) => [...new Set(arr)];
const clone = (v) => JSON.parse(JSON.stringify(v));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
// 合法格式 eventId：英數與連字號。新 ID 應全小寫，但校驗必須接受舊資料——
// 6618da84 實測 155 筆中有 3 筆含大寫（auto-ivejp-OF10447-… 等），
// 若只認小寫，舊收藏／reminder 會被自己的格式閘門擋掉（R02 回歸測試抓到）。
// 格式合法 ≠ 存在；存在與否由 catalog 判定（見 U01）。
export const EVENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,127}$/;

export const ADMISSION = Object.freeze({
  PENDING: "PENDING_REVIEW",
  EXCLUDE: "EXCLUDE",
  ALLOW: "ALLOW",
  LEGACY: "LEGACY_PUBLISHED_UNREVIEWED",
});

// ---------------------------------------------------------------- 關注切換
// 純函數：不改輸入。desired 為 boolean 時「設定」到該狀態（冪等：重複設定結果相同）；
// 省略 desired 時翻轉。未知藝人拋 UNKNOWN_ARTIST；不可關注（如子團待裁決）拋 NOT_FOLLOWABLE。
export function toggleFollow(state, artistId, desired, registry = REGISTRY) {
  const artist = artistById(registry, artistId);
  if (!artist) throw new DataLayerError(ERROR_CODES.UNKNOWN_ARTIST, `未知藝人：${artistId}`);
  if (!artist.followable) {
    throw new DataLayerError(ERROR_CODES.NOT_FOLLOWABLE, `藝人目前不可獨立關注：${artistId}`);
  }
  const current = new Set((state?.followedArtistIds ?? []).filter((id) => artistById(registry, id)));
  const next = desired === undefined ? !current.has(artistId) : Boolean(desired);
  if (next) current.add(artistId); else current.delete(artistId);
  // 依 registry 順序輸出，確保序列化穩定
  const followedArtistIds = registry.artists.map((a) => a.artistId).filter((id) => current.has(id));
  return { ...state, followedArtistIds };
}

export const isFollowing = (state, artistId) =>
  (state?.followedArtistIds ?? []).includes(artistId);

// 篩選：關注為空 = 不篩選（顯示全部），明示於契約，避免「沒關注就空白」。
// solo 活動以成員所屬團比對關注（僅供篩選，不改寫活動的 artistIds）。
export function filterByFollowed(events, state, registry = REGISTRY) {
  const followed = new Set(state?.followedArtistIds ?? []);
  if (followed.size === 0) return [...events];
  return events.filter((e) => {
    if ((e.artistIds ?? []).some((id) => followed.has(id))) return true;
    return (e.memberIds ?? []).some((id) => {
      const m = memberById(registry, id);
      return m && followed.has(m.artistId);
    });
  });
}

// ---------------------------------------------------------------- 活動校驗
export function validateEvent(event, registry = REGISTRY) {
  const errors = [];
  if (!event || typeof event !== "object") return { ok: false, errors: ["event 不是物件"] };
  if (!isNonEmptyString(event.eventId) || !EVENT_ID_RE.test(event.eventId)) errors.push("eventId 格式不合法");
  if (!isNonEmptyString(event.title)) errors.push("title 缺失");
  const artistIds = event.artistIds ?? [];
  const memberIds = event.memberIds ?? [];
  if (!Array.isArray(artistIds) || !Array.isArray(memberIds)) errors.push("artistIds/memberIds 須為陣列");
  if (artistIds.length === 0 && memberIds.length === 0) errors.push("至少須有一位藝人或成員");
  for (const id of artistIds) if (!artistById(registry, id)) errors.push(`未知 artistId：${id}`);
  for (const id of memberIds) if (!memberById(registry, id)) errors.push(`未知 memberId：${id}`);
  if (event.dateStart !== null && event.dateStart !== undefined && !DATE_RE.test(event.dateStart)) {
    errors.push("dateStart 須為 YYYY-MM-DD 或 null");
  }
  if (event.dateEnd != null) {
    if (!DATE_RE.test(event.dateEnd)) errors.push("dateEnd 須為 YYYY-MM-DD 或 null");
    else if (event.dateStart && event.dateEnd < event.dateStart) errors.push("dateEnd 早於 dateStart");
  }
  const sessionIds = new Set();
  for (const s of event.sessions ?? []) {
    if (!isNonEmptyString(s.sessionId)) errors.push("session 缺 sessionId");
    else if (sessionIds.has(s.sessionId)) errors.push(`sessionId 重複：${s.sessionId}`);
    else sessionIds.add(s.sessionId);
    if (s.date != null && !DATE_RE.test(s.date)) errors.push(`session ${s.sessionId} date 格式不合法`);
    if (s.startTime != null && !TIME_RE.test(s.startTime)) errors.push(`session ${s.sessionId} startTime 須為 HH:MM 或 null`);
    // timezone 可以是 null（未知），但不可是空字串或臆測值由本層填入
    if (s.timezone != null && !isNonEmptyString(s.timezone)) errors.push(`session ${s.sessionId} timezone 不合法`);
  }
  if (!Object.values(ADMISSION).includes(event.admission)) errors.push("admission 不在允許集合");
  return { ok: errors.length === 0, errors };
}

// 正規化：補齊預設欄位，但永不發明資料——多日範圍不展開場次、無時區不補時區、
// solo 不補團體、成員不由標題推導。
export function normalizeEvent(event) {
  const e = clone(event);
  return {
    eventId: e.eventId,
    title: e.title,
    artistIds: uniq(e.artistIds ?? []),
    memberIds: uniq(e.memberIds ?? []),
    status: e.status ?? "unknown", // scheduled | cancelled | postponed | unknown
    dateStart: e.dateStart ?? null,
    dateEnd: e.dateEnd ?? null,
    sessions: (e.sessions ?? []).map((s) => ({
      sessionId: s.sessionId,
      ...(s.reminderReview === true ? { reminderReview: true } : {}),
      date: s.date ?? null,
      startTime: s.startTime ?? null,
      timezone: s.timezone ?? null, // 明示才有；null = 未公布／未知
      venue: s.venue ?? null,
      city: s.city ?? null,
      // RC2-CLOSURE：子場次原文欄位不得在正規化時遺失；缺失一律 null，不發明。
      label: s.label ?? null,
      note: s.note ?? null,
    })),
    venue: e.venue ?? null,
    city: e.city ?? null,
    admission: e.admission ?? ADMISSION.PENDING,
    admissionProof: e.admissionProof ?? null,
    sources: (e.sources ?? []).map((s) => ({
      sourceId: s.sourceId ?? null,
      nativeId: s.nativeId ?? null,
      url: s.url ?? null,
      retrievedAt: s.retrievedAt ?? null,
    })),
    ...(e.legacy ? { legacy: e.legacy } : {}),
  };
}

// 主計數：以父活動 eventId 計。多人同台 = 1；子場次再多也不加。
export const countEvents = (events) => new Set(events.map((e) => e.eventId)).size;

// 時區：只有 date+startTime+timezone 三者明示才回傳可排程的時間描述；
// 缺 timezone 一律 null（不假設 KST／使用者時區）。偏移換算由 UI／provider 以 IANA 名處理。
export function sessionSchedule(session) {
  if (session?.reminderReview || !session?.date || !session?.startTime || !session?.timezone) return null;
  return { date: session.date, startTime: session.startTime, timezone: session.timezone };
}

// ---------------------------------------------------------------- 身份判定
// 英文關鍵詞（IVE／Winter／Liz 等普通英文字）單獨永不判定，也不計入信號類別。
// 可判定：人工指定；或 ≥2 類非英文信號一致（已登記來源、非英文別名、官方帳號）。
// 信號互相衝突 → ambiguous；不足 → insufficient。兩者都不回傳 artistId。
export function identifyArtist(signals = {}, registry = REGISTRY) {
  if (signals.manualArtistId) {
    return artistById(registry, signals.manualArtistId)
      ? { artistId: signals.manualArtistId, basis: "manual" }
      : { artistId: null, basis: "insufficient", reason: "manualArtistId 未登記" };
  }
  const categories = [
    ["registeredSource", signals.registeredSourceArtistId],
    ["nonEnglishAlias", signals.nonEnglishAliasArtistId],
    ["officialAccount", signals.officialAccountArtistId],
  ].filter(([, id]) => id && artistById(registry, id));
  const distinct = uniq(categories.map(([, id]) => id));
  if (distinct.length > 1) return { artistId: null, basis: "ambiguous", reason: "信號指向不同藝人" };
  if (categories.length >= 2) {
    return { artistId: distinct[0], basis: categories.map(([c]) => c).join("+") };
  }
  return {
    artistId: null,
    basis: "insufficient",
    reason: signals.englishKeywords?.length
      ? "英文關鍵詞單獨不判定，且非英文信號不足兩類"
      : "非英文信號不足兩類",
  };
}

// ---------------------------------------------------------------- 去重
const artistSetOf = (e, registry) => {
  const set = new Set(e.artistIds ?? []);
  for (const id of e.memberIds ?? []) {
    const m = memberById(registry, id);
    if (m) set.add(m.artistId);
  }
  return set;
};

// 回傳 same / possible-duplicate / different / review。永不自動 merged：
// 除同 eventId 或同來源原生 ID 外，最強也只是 possible-duplicate，交人工。
export function compareCandidates(a, b, registry = REGISTRY) {
  const reasons = [];
  // 先比藝人：雙方藝人已知且不相交 → 不同活動（同日同場不同團保護，修 tokenClash 類誤併）
  const setA = artistSetOf(a, registry);
  const setB = artistSetOf(b, registry);
  if (setA.size && setB.size && ![...setA].some((id) => setB.has(id))) {
    return { verdict: "different", reasons: ["藝人不相交"] };
  }
  if (a.eventId && a.eventId === b.eventId) return { verdict: "same", reasons: ["同 eventId"] };
  const nativeA = (a.sources ?? []).filter((s) => s.sourceId && s.nativeId).map((s) => `${s.sourceId}::${s.nativeId}`);
  const nativeB = new Set((b.sources ?? []).filter((s) => s.sourceId && s.nativeId).map((s) => `${s.sourceId}::${s.nativeId}`));
  if (nativeA.some((k) => nativeB.has(k))) return { verdict: "same", reasons: ["同來源原生 ID（精確比對）"] };
  if (!setA.size || !setB.size) return { verdict: "review", reasons: ["藝人未知，不自動判定"] };
  const sameDate = a.dateStart && a.dateStart === b.dateStart;
  const sameVenue = a.venue && b.venue && a.venue.trim() === b.venue.trim();
  const norm = (t) => (t ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const sameTitle = norm(a.title) !== "" && norm(a.title) === norm(b.title);
  if (sameDate) reasons.push("同日");
  if (sameVenue) reasons.push("同場館");
  if (sameTitle) reasons.push("標題正規化後相同");
  if (sameDate && (sameVenue || sameTitle)) return { verdict: "possible-duplicate", reasons };
  return { verdict: "different", reasons: reasons.length ? reasons : ["日期／場館／標題無足夠重合"] };
}

// ---------------------------------------------------------------- 准入閘門
export function validAdmissionProof(proof) {
  return Boolean(
    proof &&
    isNonEmptyString(proof.decisionId) &&
    isNonEmptyString(proof.decidedBy) &&
    isNonEmptyString(proof.decidedAt) &&
    proof.scope === "public",
  );
}

// 公開輸出，fail-closed：
// - PENDING_REVIEW／EXCLUDE：永不公開。
// - ALLOW：proof 形狀完整「且」decisionId 在 admissionLedger（PM 台帳，Set 或陣列）內才公開；
//   自帶 ALLOW、偽造 proof、沒給台帳 → 全部擋下。本層不驗證台帳本身真偽，那是 PM 交付物。
// - LEGACY_PUBLISHED_UNREVIEWED：預設不公開；呼叫端必須明示 includeLegacyPublished:true
//   （前端整合若忘了明示，舊 155 筆會被擋——withheld 會逐筆列明原因，不會靜默消失）。
export function publicOutput(events, { includeLegacyPublished = false, admissionLedger = null } = {}) {
  const ledger = admissionLedger ? new Set(admissionLedger) : null;
  const published = [];
  const withheld = [];
  for (const e of events) {
    if (e.admission === ADMISSION.ALLOW) {
      if (!validAdmissionProof(e.admissionProof)) withheld.push({ eventId: e.eventId, reason: "ALLOW 無完整 proof" });
      else if (!ledger) withheld.push({ eventId: e.eventId, reason: "未提供准入台帳，ALLOW fail-closed" });
      else if (!ledger.has(e.admissionProof.decisionId)) withheld.push({ eventId: e.eventId, reason: "decisionId 不在准入台帳" });
      else published.push(e);
    } else if (e.admission === ADMISSION.LEGACY) {
      if (includeLegacyPublished) published.push(e);
      else withheld.push({ eventId: e.eventId, reason: "legacy 未明示 includeLegacyPublished" });
    } else {
      withheld.push({ eventId: e.eventId, reason: `admission=${e.admission ?? "缺失"} 不公開` });
    }
  }
  return { events: published, withheld };
}

// ---------------------------------------------------------------- 匯入／變更／失敗隔離
const stableStringify = (v) =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, val[k]]))
      : val);

// 冪等匯入：同 eventId 同內容 = unchanged；內容變了 = updated（ID 不變，取消也是更新不是刪除）；
// 新 ID = added；既有但本次沒出現的活動原樣保留（永不因缺席刪除）。
// 匯入資料自帶 ALLOW 而 proof 不完整 → 降為 PENDING_REVIEW 並警告（不信任來源自稱）。
export function importEvents(existing, incoming) {
  const byId = new Map(existing.map((e) => [e.eventId, e]));
  const order = existing.map((e) => e.eventId);
  const result = { added: [], updated: [], unchanged: [], warnings: [] };
  for (const raw of incoming) {
    let e = normalizeEvent(raw);
    if (e.admission === ADMISSION.ALLOW && !validAdmissionProof(e.admissionProof)) {
      result.warnings.push(`${e.eventId}：自帶 ALLOW 無完整 proof，降為 PENDING_REVIEW`);
      e = { ...e, admission: ADMISSION.PENDING, admissionProof: null };
    }
    const prev = byId.get(e.eventId);
    if (!prev) { byId.set(e.eventId, e); order.push(e.eventId); result.added.push(e.eventId); }
    else if (stableStringify(prev) === stableStringify(e)) result.unchanged.push(e.eventId);
    else { byId.set(e.eventId, e); result.updated.push(e.eventId); }
  }
  return { events: order.map((id) => byId.get(id)), ...result };
}

// 單源結果套用：失敗（ok:false）或「成功但空回應且舊資料有該源活動」→ 原樣保留舊資料。
// 空回應只有明示 allowEmpty:true 才接受（仍不刪活動，只是無更新）。
export function applySourceResult(existing, sourceResult, { allowEmpty = false } = {}) {
  const { sourceId, ok, events: incoming = [], error = null } = sourceResult ?? {};
  if (!ok) {
    return { events: [...existing], applied: false, reason: `來源 ${sourceId} 失敗，保留舊資料`, error };
  }
  const hadFromSource = existing.some((e) => (e.sources ?? []).some((s) => s.sourceId === sourceId));
  if (incoming.length === 0 && hadFromSource && !allowEmpty) {
    return { events: [...existing], applied: false, reason: `來源 ${sourceId} 空回應，保護舊資料（未明示 allowEmpty）`, error: null };
  }
  const merged = importEvents(existing, incoming);
  return { ...merged, applied: true, reason: null, error: null };
}

// 變更 diff：added／updated／cancelled（狀態轉取消，ID 保留）／removed（本層匯入不會產生，
// 列出是為了讓呼叫端發現外部刪除）。
export function diffEvents(before, after) {
  const b = new Map(before.map((e) => [e.eventId, e]));
  const a = new Map(after.map((e) => [e.eventId, e]));
  const added = [], updated = [], cancelled = [], removed = [];
  for (const [id, e] of a) {
    if (!b.has(id)) added.push(id);
    else if (stableStringify(b.get(id)) !== stableStringify(e)) {
      if (e.status === "cancelled" && b.get(id).status !== "cancelled") cancelled.push(id);
      else updated.push(id);
    }
  }
  for (const id of b.keys()) if (!a.has(id)) removed.push(id);
  return { added, updated, cancelled, removed };
}

// ---------------------------------------------------------------- 舊資料相容
const LEGACY_STAR_TO_ARTIST = Object.freeze({ IVE: "ive", aespa: "aespa", TWICE: "twice", "i-dle": "i-dle", KiiiKiii: "kiiikiii", IU: "iu" });

// 穩定子場次 ID（RC2-CLOSURE P0-2）：以父 eventId + label 的 FNV-1a 雜湊組成，
// 唯一標籤的子場次重新排序不變；開始時間／note 日後更新也不換 ID。
// 同一活動內 label 完全相同（或雜湊碰撞）才依出現次序加 -2、-3，確保唯一。
// label 本身被官方改寫時 ID 會變——舊資料無原生場次 ID，這是明示的已知界線，
// 不假裝有上游穩定鍵。雜湊只作識別，不作安全用途。
function legacySessionId(eventId, label, used) {
  let hash = 0x811c9dc5;
  for (const ch of String(label)) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const base = `${eventId}--s-${hash.toString(16).padStart(8, "0")}`;
  let id = base;
  let n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  used.add(id);
  return id;
}

// 舊條目 sessions（{label,start_time,note}）→ 新子場次形狀。
// - label／note 原文保留；start_time 只有嚴格 HH:MM 才進 startTime，其餘 null（原文仍在 legacy）。
// - timezone 一律 null：舊資料未明示時區，永不假設 JST／KST／使用者時區。
// - date 繼承父活動的單日日期（子場次是該日活動的組成，不是另行推測的日期）；
//   父日期不合法時為 null。場館／城市同樣繼承父活動明示值。
function legacySessions(legacy, dateStart) {
  if (!Array.isArray(legacy.sessions)) return [];
  const used = new Set();
  // 保留既有 ID 供歷史記錄查找，出現順序不構成提醒身份。
  const keys = legacy.sessions.map((s, i) => isNonEmptyString(s?.label)
    ? s.label.normalize("NFKC").trim().replace(/\s+/gu, " ") : `session-${i + 1}`);
  const hasUnnamed = legacy.sessions.some(s => !isNonEmptyString(s?.label));
  const seen = new Set(), repeated = new Set();
  for (const key of keys) {
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  return legacy.sessions.map((s, i) => {
    const conflict = s?.date != null && s.date !== dateStart;
    // 真標籤也可能與換序前的無名場次位置鍵相同。
    const positional = hasUnnamed && /^session-[1-9]\d*$/.test(keys[i]);
    const review = conflict || positional || !isNonEmptyString(s?.label) || repeated.has(keys[i]);
    const label = isNonEmptyString(s?.label) ? s.label : null;
    return {
      sessionId: legacySessionId(legacy.id, label ?? `session-${i + 1}`, used),
      date: conflict ? null : dateStart,
      ...(review ? { reminderReview: true } : {}),
      startTime: TIME_RE.test(s?.start_time ?? "") ? s.start_time : null,
      timezone: null,
      venue: legacy.location ?? null,
      city: legacy.city ?? null,
      label,
      note: isNonEmptyString(s?.note) ? s.note : null,
    };
  });
}

// 舊 events.json 條目 → 新形狀：id 原樣直通（收藏／深鏈不失效），admission 標 legacy
// 不升級 ALLOW，成員不由標題推導，時間字串不解析、不假設時區（原文留在 legacy）。
// 子場次依 legacySessions 投影（RC2-CLOSURE 修復：先前 sessions:[] 遺失 12 場）。
export function legacyToEvent(legacy) {
  const artistId = LEGACY_STAR_TO_ARTIST[legacy.star] ?? null;
  const dateStart = DATE_RE.test(legacy.date ?? "") ? legacy.date : null;
  return normalizeEvent({
    eventId: legacy.id,
    title: legacy.title ?? legacy.id,
    artistIds: artistId ? [artistId] : [],
    memberIds: [],
    status: "unknown",
    dateStart,
    dateEnd: null,
    sessions: legacySessions(legacy, dateStart),
    venue: legacy.location ?? null,
    city: legacy.city ?? null,
    admission: ADMISSION.LEGACY,
    admissionProof: null,
    sources: [{ sourceId: "legacy-events-json", nativeId: legacy.id, url: null, retrievedAt: null }],
    legacy: clone(legacy),
  });
}

// 收藏解析：已知回活動；未知不丟棄（可能是已下架／歷史），明示 retained。
export function resolveFavorite(eventId, events) {
  const event = events.find((e) => e.eventId === eventId) ?? null;
  return event
    ? { eventId, known: true, retained: true, event }
    : { eventId, known: false, retained: true, event: null };
}

// ---------------------------------------------------------------- U01 reminder 驗證
// 定死契約（PM H0 U01 CONTRACT_REVIEW）：
// 1. reminder 只接受 catalog 已知 eventId；給了 sessionId 就必須屬於該活動。
//    Legacy label-derived sessionId 必須另有可信選場快照，不能靠 ID-only 自動繼承。
// 2. 唯一例外：歷史快照——必須明示標記 source:"historical-snapshot"，且 snapshotId
//    必須在呼叫端提供的受信任快照清單（trustedSnapshots，即該用戶已存的收藏／快照）內，
//    且快照內 eventId 與請求一致。只帶標記、快照不受信任 → 拒絕。
// 3. 其餘一切未知（格式合法也一樣）→ 拒絕，dispatch:false，provider 根本不會被呼叫。
// 4. 真實 provider（伺服器端）必須再驗證一次：catalog 成員資格與快照歸屬都不可只信客戶端。
export function validateReminderRequest(catalog, request, { trustedSnapshots = [] } = {}) {
  const reject = (errorCode, reason) => ({ ok: false, dispatch: false, basis: null, errorCode, reason });
  const { eventId, sessionId = null, historicalSnapshot = null } = request ?? {};
  if (!isNonEmptyString(eventId) || !EVENT_ID_RE.test(eventId)) {
    return reject(ERROR_CODES.INVALID_EVENT_ID, "eventId 格式不合法");
  }
  function checkEvent(event, basis) {
    if (!event || typeof event !== "object") return reject(ERROR_CODES.INVALID_EVENT, "活動資料不合法");
    if (sessionId != null) {
      const sessions = event.sessions ?? [];
      if (!Array.isArray(sessions) || sessions.some(s => !s || typeof s !== "object" || !isNonEmptyString(s.sessionId))) {
        return reject(ERROR_CODES.INVALID_EVENT, "子場次資料不合法");
      }
      const matches = sessions.filter(s => s.sessionId === sessionId);
      if (!matches.length) return reject(ERROR_CODES.UNKNOWN_SESSION, "sessionId 不屬於該活動");
      if (matches.length !== 1 || matches[0].reminderReview) {
        return reject(ERROR_CODES.SESSION_RECONFIRM_REQUIRED, "子場次待重新確認");
      }
      // Legacy raw and projected identities must describe the same session
      // within each snapshot. A contradictory or missing raw key is not proof.
      if (event.admission === ADMISSION.LEGACY || event.legacy?.sessions != null) {
        const raw = event.legacy;
        if (!Array.isArray(raw?.sessions)) return reject(ERROR_CODES.INVALID_EVENT, "舊場次原件缺失");
        // A raw parent is not verified by reusing its projected date. Validate
        // its identity/date/place first, then derive children from raw facts.
        // Missing place is historically allowed as unknown. Matching malformed
        // raw/projected values are not evidence: explicit places must be text.
        const validPlace = value => value == null || (typeof value === "string" && /[^\p{White_Space}\uFEFF]/u.test(value));
        if (raw.id !== event.eventId || typeof raw.date !== "string" ||
            !DATE_RE.test(raw.date) || !validCapturedAt(raw.date) || raw.date !== event.dateStart ||
            !validPlace(raw.location) || !validPlace(raw.city) ||
            (raw.location ?? null) !== (event.venue ?? null) ||
            (raw.city ?? null) !== (event.city ?? null)) {
          return reject(ERROR_CODES.SESSION_RECONFIRM_REQUIRED, "舊活動原件與父投影不一致、日期未知或地點格式不合法");
        }
        const originals = legacySessions(raw, raw.date).filter(s => s.sessionId === sessionId);
        const projected = matches[0], original = originals[0];
        if (originals.length !== 1 || original.reminderReview ||
            original.label !== projected.label || original.startTime !== projected.startTime ||
            original.date !== projected.date || original.timezone !== projected.timezone ||
            original.venue !== projected.venue || original.city !== projected.city) {
          return reject(ERROR_CODES.SESSION_RECONFIRM_REQUIRED, "舊子場次原件與投影不一致或仍有歧義");
        }
      }
    }
    return { ok: true, dispatch: true, basis, errorCode: null, event, sessionId };
  }
  function validCapturedAt(value) {
    // Existing date-only historical records are accepted; timestamps must
    // have an explicit UTC zone and a real calendar date and clock.
    if (typeof value !== "string") return false;
    const parts = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z)?$/.exec(value);
    if (!parts || !Number.isFinite(Date.parse(value))) return false;
    const normalized = new Date(Date.parse(value)).toISOString();
    return normalized.slice(0,10) === parts[1] &&
      (parts[2] === undefined || normalized.slice(11,19) === [parts[2],parts[3],parts[4]].join(":"));
  }
  function trustedPrior(snap) {
    if (snap?.source !== "historical-snapshot" || !isNonEmptyString(snap?.snapshotId) || !validCapturedAt(snap?.capturedAt)) {
      return { error: reject(ERROR_CODES.UNTRUSTED_SNAPSHOT, "歷史快照標記不完整或時間不合法") };
    }
    const matches = Array.isArray(trustedSnapshots) ? trustedSnapshots.filter(t => t?.snapshotId === snap.snapshotId) : [];
    if (matches.length !== 1 || matches[0].capturedAt !== snap.capturedAt ||
        !validCapturedAt(matches[0].capturedAt) ||
        (matches[0].source !== undefined && matches[0].source !== "historical-snapshot")) {
      return { error: reject(ERROR_CODES.UNTRUSTED_SNAPSHOT, "snapshotId、來源或取得時間不在唯一受信任快照清單") };
    }
    if (matches[0].event?.eventId !== eventId) {
      return { error: reject(ERROR_CODES.SNAPSHOT_MISMATCH, "快照 eventId 與請求不一致") };
    }
    return { event: matches[0].event };
  }
  const known = (Array.isArray(catalog?.events) ? catalog.events : []).find((e) => e?.eventId === eventId);
  if (known) {
    const current = checkEvent(known, "catalog");
    if (!current.ok) return current;
    if (sessionId != null) {
      // A label-derived legacy key is a display/lookup key, not proof of continuity.
      // A new or reconfirmed selection must also be captured by the trusted caller.
      // A scheduled ID-only request cannot auto-inherit a surviving key.
      const legacy = known.admission === ADMISSION.LEGACY || Array.isArray(known.legacy?.sessions);
      if (historicalSnapshot !== null) {
        const prior = trustedPrior(historicalSnapshot);
        if (prior.error) return prior.error;
        const checked = checkEvent(prior.event, "historical-snapshot");
        if (!checked.ok) return checked;
      } else if (legacy) {
        return reject(ERROR_CODES.SESSION_RECONFIRM_REQUIRED, "舊子場次鍵缺受信任的選場快照，待重新確認");
      }
    }
    return current;
  }
  if (historicalSnapshot !== null) {
    const prior = trustedPrior(historicalSnapshot);
    if (prior.error) return prior.error;
    return checkEvent(prior.event, "historical-snapshot");
  }
  return reject(ERROR_CODES.UNKNOWN_EVENT, "eventId 不在 catalog，且無受信任歷史快照");
}

// 派發閘門：驗證不過，provider 一次都不會被呼叫。
export async function dispatchReminder(catalog, request, provider, options = {}) {
  const verdict = validateReminderRequest(catalog, request, options);
  if (!verdict.dispatch) return { dispatched: false, verdict };
  const providerResult = await provider({
    eventId: request.eventId,
    sessionId: verdict.sessionId,
    basis: verdict.basis,
    event: verdict.event,
  });
  return { dispatched: true, verdict, providerResult };
}
