// Offline guards shared by the collector and the Git-tree verifier. No new public fields.
import { isDeepStrictEqual } from 'node:util';
import { publicationBlock, validatePublishedSnapshot, PUBLISHED_SNAPSHOT_SOURCE_ID } from '../data-layer/adapter.mjs';
import { REGISTRY } from '../data-layer/registry.mjs';
import { FOUNDER_LEDGER, holdEventIdHash } from '../assets/founder-approved.mjs';

export function realDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}

const nonempty = s => typeof s === 'string' && s.trim() !== '';
export function validEvent(e) {
  return !!e && nonempty(e.id) && e.id.trim() === e.id && !/[\r\n\0]/.test(e.id) &&
    nonempty(e.title) && nonempty(e.star) && realDate(e.date) &&
    (e.endDate == null || (realDate(e.endDate) && e.endDate >= e.date));
}

export function validateQueue(rows) {
  if (!Array.isArray(rows) || !rows.every(validEvent) ||
      new Set(rows.map(e => e.id.toLowerCase())).size !== rows.length) throw Error('INVALID_PENDING_REVIEW');
}

const registered = new Map(REGISTRY.artists.map(a => [a.name.en, a]));
// Keep unfamiliar billing in the in-memory review queue. state.json itself
// is public, so the Git boundary must stop on any unregistered identity.
export function checkQueueForGit(rows) {
  validateQueue(rows);
  for (const row of rows) {
    if (publicationBlock(row) || Object.hasOwn(FOUNDER_LEDGER, row.id.toLowerCase()))
      throw Error('REVIEW_PENDING_IDENTITY');
    const artist = registered.get(row.star);
    const solo = row.star === 'NAYEON' && row.id.startsWith('auto-twice-notice-');
    if ((!artist?.followable && !solo) || row.admission != null || row.admissionProof != null ||
        row.artistIds != null || row.memberIds != null)
      throw Error('REVIEW_PENDING_IDENTITY');
  }
}

const isCancelled = status => /^(cancelled|canceled|已取消|取消)$/i.test(status || '');
const hasSource = e => [e.official_url, e.sourceUrl].some(s => {
  try {
    const url = new URL(s);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
});

// Reuse the actual legacy loader. A pending row or a founder-only ID cannot
// bypass that path by being pasted into a file with the same shape.
export function validateSnapshot(events, label) {
  if (!Array.isArray(events) || !events.length || !events.every(validEvent)) throw Error(label);
  for (const [i, e] of events.entries()) {
    const artist = registered.get(e.star);
    const stop = reason => { throw Error(label + '_REVIEW_' + reason + '_ROW_' + (i+1)); };
    const blocked = publicationBlock(e);
    if (blocked) stop(blocked);
    if (Object.hasOwn(FOUNDER_LEDGER, e.id.toLowerCase())) stop('FOUNDER_ID_CONFLICT');
    if (!artist || !artist.followable) stop('IDENTITY');
    if (e.artistIds != null && (!Array.isArray(e.artistIds) || e.artistIds.length !== 1 ||
        e.artistIds[0] !== artist.artistId)) stop('IDENTITY');
    if (e.memberIds != null && (!Array.isArray(e.memberIds) ||
        e.memberIds.some(id => !artist.memberIds.includes(id)))) stop('MEMBER');
    // The legacy projection discards member signals. Do not silently present
    // explicit solo/member billing as a full group.
    if (artist.type === 'group' && e.memberIds?.length) stop('MEMBER_BILLING');
    if (e.tags != null && (!Array.isArray(e.tags) ||
        e.tags.some(t => /^(自动抓取|自動抓取|待核实|待核實|公告待核|海报待读)$/.test(t)))) stop('UNVERIFIED');
    if (e.sessions != null && (!Array.isArray(e.sessions) || e.sessions.some(s =>
      !s || typeof s !== 'object' || Array.isArray(s) ||
      (s.date != null && !realDate(s.date)) ||
      (s.start_time != null && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.start_time))))) stop('SESSION');
    if ((isCancelled(e.status) || e.sessions?.some(s => isCancelled(s.status))) &&
        (!realDate(e.verifiedAt) || !hasSource(e))) stop('CANCELLATION');
  }
  const checked = validatePublishedSnapshot({ sourceId: PUBLISHED_SNAPSHOT_SOURCE_ID, data: { events } });
  if (!checked.ok) throw Error(label + '_LOADER_REJECTED');
}

export function checkContinuity(previous, next, isQuarantined) {
  const rows = new Map(next.map(e => [e.id, e]));
  for (const old of previous) {
    const row = rows.get(old.id);
    if (!row) {
      if (!isQuarantined(old)) throw Error('REVIEW_MISSING_EVENT');
      continue;
    }
    if (old.star !== row.star) throw Error('REVIEW_CHANGED_ARTIST');
    // The legacy child key is parent + label, with occurrence disambiguation.
    const labels = (row.sessions || []).map(s => s.label ?? null);
    for (const s of old.sessions || []) {
      const at = labels.indexOf(s.label ?? null);
      if (at === -1) throw Error('REVIEW_MISSING_SESSION');
      labels.splice(at, 1);
    }
  }
}

// IDs are source-scoped by the existing adapter prefixes. A different ID is
// never evidence for an automatic merge. These matches are review hints only.
const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
const known = s => nonempty(s) && !/待确认|待確認|未公布|未知|^TBA$|^TBD$/i.test(s);
export function reviewReason(a, b) {
  if (a.id === b.id) {
    if (a.star !== b.star) return 'IDENTITY_CONFLICT';
    if (a.date !== b.date || a.endDate !== b.endDate ||
        (known(a.location) && known(b.location) && norm(a.location) !== norm(b.location)) ||
        (known(a.time) && known(b.time) && norm(a.time) !== norm(b.time)) ||
        (a.timezone && b.timezone && a.timezone !== b.timezone) ||
        isCancelled(a.status) !== isCancelled(b.status)) return 'SCHEDULE_CONFLICT';
    return null;
  }
  if (a.star !== b.star || a.date > (b.endDate || b.date) || b.date > (a.endDate || a.date)) return null;
  const sameVenue = known(a.location) && known(b.location) && norm(a.location) === norm(b.location);
  if (!sameVenue && norm(a.title) !== norm(b.title)) return null;
  if (known(a.time) && known(b.time) && norm(a.time) !== norm(b.time)) return 'DISTINCT_SESSIONS';
  return 'POSSIBLE_DUPLICATE';
}

// A source can repeat an identical row across pages. Contradictory rows within
// one snapshot must not be resolved according to arrival order.
export function uniqueBatch(items) {
  if (!Array.isArray(items) || !items.every(validEvent)) throw Error('INVALID_BATCH');
  const seen = new Map();
  for (const item of items) {
    const old = seen.get(item.id);
    if (old && !isDeepStrictEqual(old, item)) throw Error('REVIEW_CONFLICTING_NATIVE_ID');
    seen.set(item.id, item);
  }
  return [...seen.values()];
}

// The manual archive is immutable here. Only its four known held entries can
// be projected out. Renames, aliases, duplicate IDs and withdrawals stop the job.
export function curatedProjection(rows) {
  if (!Array.isArray(rows) || !rows.length || !rows.every(validEvent) ||
      new Set(rows.map(r => r.id.toLowerCase())).size !== rows.length)
    throw Error('INVALID_CURATED');
  const held = new Map([
    ['22af50e10e78fdd8','2027-03-06'], ['f082b580c891adb1','2027-03-07'],
    ['17fd1e6a65156a01','2027-04-03'], ['14c6d5462f0bf10a','2027-04-04'],
  ]);
  return rows.filter(row => {
    return !(row.star === 'aespa' && held.get(holdEventIdHash(row.id)) === row.date);
  });
}
