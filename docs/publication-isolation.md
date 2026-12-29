# Publication isolation (PUBLICATION-ISOLATION-R03-REVISION)

Status: mechanism only. NOT merged, NOT deployed, formal hosting switch NOT
enabled. The committed allowlist is entirely `pending-founder-approval`, so
the real build is BLOCKED by design until the founder approves each file.
Candidate rebuilt fresh from main `71465d19359d1c5d213abe9bd14f81402ed6847d`
(includes #101/#102/#106/#107 data; #109/#110 not included), transplanting the
REPAIR-03 mechanism from PR #100 (history of #94/#100 retained, not rewritten).
SW `chasing-v86` (main is v81, #111 v82, #113 v83, #114 v84, #115 v85 —
never downgrade, never reuse a cache name with different contents;
v81-v85 are old caches deleted on activate after verify). Allowlist re-pinned onto this baseline: closure
still exactly 102 files; 64 pins drifted vs PR #100 (62 calendar ICS +
`data/events.json` + `sw.js`), all 102 remain `pending-founder-approval`.

## P0-2 integration (aespa conflict isolation, 2026-12-30)
Single integration candidate on the PR #111 baseline applying the P0-1 fix
(evidence PR #82): `assets/catalog.mjs` + `data-layer/adapter.mjs` isolate
the 4 conflicting aespa events (snapshot 189 vs founder-approved ledger)
instead of failing the whole catalog read. Visible catalog = 186
(185 non-conflicting + 1 NAYEON); the 4 aespa events stay withheld pending
founder decision — not approved, not published by this candidate. Offline
precache still retains the raw 189-event snapshot; 186 is the visible layer.
SW bumped v82 -> v83 because precached `catalog.mjs` changed. Allowlist
re-pinned: closure still exactly 102, all 102 `pending-founder-approval`,
0 approved, real build still BLOCKED (exit 2). Known gap: generated
`calendar/*.ics` still contains the 4 aespa events (generator reads
events.json); after founder approves/decides the four, ICS assets must be
regenerated/re-pinned (and excluded if not approved) before any publish.

## HOLD artifact exclusion (founder decision, 2026-12-30)
Founder decided the 4 aespa events remain **HOLD** (evidence issue #2
comment 8195781789, PM11). This candidate is built from the fixed PR #113
SHA `55ba6ad55e5726b4f0e5eacfbcbac4fbb0fab45f` (#113 itself unchanged) and
excludes the four from the actual publishable output, not only the UI:

- Retention pack: the original IDs, snapshot/curated/founder-approved
  source records, the unrevoked founder sign-off and the historical ICS
  UIDs are preserved byte-identical in the private evidence repository
  only (R02 migration). The public candidate tree does not contain the
  retention pack; nothing is deleted, renumbered, rewritten or unsigned
  in the private copy. `data/curated-events.json` (pre-existing on main)
  stays out of the closure.
- Public artifacts: `data/events.json` 189 -> 185 rows,
  `data/founder-approved.json` 5 -> 1 row (NAYEON only, existing behavior
  unchanged), `data/venues.json` event references removed, all 63
  `calendar/*.ics` regenerated at the fixed generation date 2026-12-29
  (32 files change, each byte-identical to baseline minus exactly the 4
  HOLD VEVENTs; `aespa.ics` has 0 events, `all.ics` 43 -> 39 UIDs),
  `index.html` trust/evidence mirrors cleaned. Visible catalog stays 186
  (185 + NAYEON).
- One HOLD guard (`assets/founder-approved.mjs`, ID-hash identity only —
  public artifacts contain no HOLD ID, UID or event fields) feeds the
  list, detail/deep-link, favorites placeholder, ticketing, calendar
  export/subscription generation, offline restore/local-DB purge, the
  data pipeline output filter and the publication builder. The builder
  fails the whole build if a HOLD UID/id field appears in any closure
  artifact, before the pending-approval BLOCKED check.
- SW `chasing-v84`: precache payload is the 185-event snapshot; old
  v81/v82/v83 caches are deleted on activate after verify; a failed
  install keeps the old SW/cache, whose isolation layer still withholds
  the four from display. Old favorites/links (including the pre-split
  alias) keep their identity and resolve to a HOLD placeholder with no
  event content.
- Allowlist re-pinned onto this candidate: closure still exactly 102,
  all 102 `pending-founder-approval`, 0 approved, real build BLOCKED
  (exit 2). Nobody self-approved.

## PM11 offline-fallback HOLD boundary (SW v85, on PR #114)

PM11 counterexamples against the #114 `sw.js` (evidence issue #2 comment
8196208644): install fed the rolled-back #113 189-event payload cached the
4 HOLD rows in the new cache, and a network 200 with the same payload
returned and cached them — install only checked a non-empty events array
and the network path cached successful responses verbatim. The v85 SW
applies the same HOLD boundary (ID-hash guard mirrored from
`assets/founder-approved.mjs`; public artifacts still contain no HOLD ID,
UID or event fields) at every entry point:

- Install: every precache response passes the guard before the new cache
  is written. `data/events.json` has HOLD rows quarantined and only the
  clean snapshot is cached; any other text payload (index, venues, ICS,
  scripts) containing a HOLD identity token fails the whole install,
  deletes the half-built v85 cache and keeps the old SW/cache serving.
  A fresh install with no old cache likewise leaves no v85 cache.
- Network responses: `events.json` is returned and cached only after
  HOLD-row quarantine (`X-Chasing-Hold-Quarantined: <count>`); other
  text payloads containing a HOLD identity are neither returned nor
  cached — the last clean cached copy is served stale
  (`X-Chasing-Stale: 1`), or a 503 quarantine/offline JSON hint when no
  clean copy exists. Network-only `tickets/founder-approved.json` are
  quarantined the same way (503, never cached).
- Cache reads / offline fallback: only the v85 cache is read (no global
  `caches.match` into old caches). A poisoned cached `events.json`
  self-heals to the clean snapshot before serving; other poisoned
  entries are purged and answered with the 503 hint, never served raw.
- Activate: the new cache is re-verified against the guard before old
  caches are deleted or clients claimed; a poisoned non-events entry
  deletes the v85 cache and keeps the old SW, a poisoned events entry
  self-heals first. Offline-ready verification applies the same guard.
- Residual boundary: an already-active older SW (v84 or earlier) keeps
  its old behavior until v85 activates; the catalog isolation layer
  still withholds the four from display in that window. Real-device
  upgrade/offline behavior is NOT RUN.

## Public set = runtime dependency closure (102 files)
Derived by `scripts/build-public-release.mjs --print-closure` from the actual
graph: `index.html` src/href + dynamic import + page-relative `fetch()`,
`manifest.webmanifest` icons, `sw.js` CORE/DATA precache lists, recursive JS
`import` / `new URL(..., import.meta.url)`, CSS `url()`, and the calendar
subscription slug expansion (6 artists -> 63 `calendar/*.ics`).
Non-dependencies stay out: `logo-black.png`, `data/curated-events.json`,
`data-layer/registry.json`, `data/state.json`, docs/scripts/tests/supabase/
worker, the private publication manifest and governance ledger, etc.
The allowlist must equal the closure exactly.

## Approval contract
`config/publication-allowlist.json` (default deny): every entry pins
`path`, `mime`, `sha256`, `review_status`, `required_by`.
Only `review_status: "approved"` publishes. `pending-founder-approval` (or
any other value) BLOCKS the whole build (exit 2) with a named list — never
silently included, never silently dropped. Nobody may self-approve: builder,
tests and agents must keep every unreviewed entry pending.

## Case / alias default-deny (REPAIR-03, retained)
Canonical path rules live in `scripts/publication-path.mjs`, shared by the
builder and the simulated serving layer in tests. The real hosting layer
must enforce the same rules before any formal switch (NOT RUN).
- Allowlist paths must be canonical: no URL-encoding (`%69`, `%2e%2e`,
  double-encoded `%252e`), no dot segments (`./`, `a/./b`, `a/../b`), no
  empty segments (`a//b`), no trailing slash, no backslash/hidden/absolute.
- Exact-case on disk: every path segment must match the directory entry
  byte-for-byte, so a case-insensitive filesystem cannot alias
  `INDEX.html`/`Data/Events.json` onto the canonical file. A case-variant
  of a closure path is rejected by name.
- Serving layer (`resolvePublicRequest`): only `GET`/`HEAD`, only the exact
  case-sensitive allowlisted path (or site root / `index.html`), for both
  root hosting and the `/chasing-app` subpath. Case variants, encoded,
  dot/empty segments, trailing-slash and directory-index aliases
  (`assets/`, `assets/index.html`, `index.html/`) are 404 for GET and HEAD
  alike; other methods are 405 even on allowed paths. The server must open
  the resolver's returned canonical path, never the raw request path.

## Transactional build
Copy to unique staging dir -> verify exact set + hashes -> rename-swap into
`dist/public`. Any failure/interruption: staging removed, previous output
quarantined to `dist/public.quarantine-<id>` (preserved, not servable),
`dist/.public.build-status.json` records blocked/failed. A stale success can
never masquerade as the current build, and no partial dist is consumable.
`publication-manifest.json` + `SHA256SUMS` are generated OUTSIDE the public
root (`public:false`); they are never public files.

## PWA atomic upgrade + first-load offline (sw.js chasing-v85)
Root cause fixed: dynamic data (`data/events.json` etc.) was not in the
precache list and only entered the cache via the fetch handler — but on
first load the page is not yet SW-controlled, so its fetches never cached;
direct offline reopen showed zero events.
- `DATA_ASSETS` (`events/groups/venues/fan-spots/stage1-supplement.json`)
  is precached atomically with `CORE_ASSETS` at install, for root and
  subpath scopes (scope-relative keys; data requests canonicalize to the
  precache key regardless of query). `tickets/founder-approved.json` stay
  network-only (no offline fallback for ticketing nodes).
- Install validates every precache response (HTTP ok) and the events
  payload (parseable, `events` non-empty) before writing the new cache;
  any failure (e.g. data 503, empty events) deletes the half-built cache,
  fails install, and the trusted old SW/cache keep serving. Install never
  `skipWaiting`; activate re-verifies completeness before deleting old
  `chasing-v*` caches or claiming clients.
- Verifiable offline-ready: SW answers `CHASING_OFFLINE_READY_QUERY`
  (MessageChannel port or source) with
  `{type:'CHASING_OFFLINE_READY', ready, cache, eventCount, missing}` and
  broadcasts the same after activate. `ready` is true only when every
  precache asset is present and events parse non-empty; incomplete data
  reports `ready:false` with the missing list — never claims ready.
  The page mirrors it to `window.__CHASING_OFFLINE_READY__` and
  `document.documentElement.dataset.offlineReady`.

## Dynamic data vs fixed allowlist — long-term compatibility
Dynamic files (`data/events.json`, `calendar/*.ics`, …) change on the bot
cadence (~15 min), so their sha256 pins go stale by design. Contract:
1. Pins are exact and fail-closed: any byte change fails the build until
   re-pinned. There is no "dynamic file" exemption from pinning or review.
2. Re-pin flow: `node scripts/build-public-release.mjs --update-pins`
   re-pins sha/mime from the closure; changed/new files reset to
   `pending-founder-approval`; approval survives only for byte-identical
   files. Re-pin + founder re-approval of the changed set is required
   before any publish that includes new dynamic data.
3. Practical cadence: publish is a deliberate act, not the bot cadence.
   The bot keeps updating the source repo; a release takes a snapshot,
   re-pins, lists drift (added/removed/changed vs the previous allowlist),
   and waits for founder approval of exactly that drift. Unapproved drift
   blocks the whole build — it is never partially published.
4. SW side is independent of pins: each release bumps the cache version
   above current main; the precache always carries the release's data
   snapshot, and network-first fetch refreshes data when online.

## Interface contract with the Ultra data pipeline
Scope fence: this candidate does not change the Ultra pipeline; it defines
the boundary it must satisfy before its output may be published.
- Inputs the pipeline may produce (candidate data only): event records with
  stable `id`, `date`, venue/city, source attribution, and verification
  state. Pipeline output lands as pending candidates, never directly in
  `data/events.json` and never auto-published.
- Publication gate fields per file: `path`, `sha256`, `mime`,
  `review_status`, `required_by` (allowlist entry). A data file may enter
  the public set only via the closure (referenced by index/sw/fetch graph)
  plus a pinned, founder-approved allowlist entry.
- Fail-closed rules: unknown/extra file, hash drift without re-pin,
  unapproved status, empty/invalid events payload, or a precache-contract
  break each abort the build/install and keep the last trusted snapshot.
  The pipeline must treat a BLOCKED build as "not published", surface it,
  and never retry by weakening pins, statuses or path rules.
- Versioning: data snapshot identity = allowlist sha256 set + SW cache
  version. Rollback = previous approved allowlist + a new higher SW cache
  version carrying the old contents.

## Rollback
- Builder/allowlist/docs/test: revert the PR; nothing was deployed.
- Quarantined `dist/public`: rename `dist/public.quarantine-<id>` back
  after checking `dist/.public.build-status.json`.
- SW: a failed install leaves the previous version in control. Downgrade
  by shipping old contents under a new higher cache name — never reuse a
  cache name, never go below the live version.

## NOT RUN / BLOCKED
- Founder per-file approval of the 102 files: BLOCKED (all pending).
- Formal switch of GitHub Pages / Cloudflare to serve only `dist/public`,
  incl. hosting-layer enforcement of `publication-path.mjs` rules: NOT RUN.
- Real-device first-load/offline-reopen and PWA upgrade: NOT RUN
  (node vm SW/cache simulation + simulated serving layer only).
- Workflow/CI enablement, repo privatization, remote DB/permission changes:
  NOT RUN / out of scope.


## R02 rework on #115 (SW v86, Local QA two P0 FAIL)

Local QA on #115 `5de9d8c6` (evidence issue #2 comments 8196549378 /
8196569139 / 8196524356 / 8196330565) failed both P0s. This candidate is
a new isolated branch; #115 is unchanged.

- **P0-1 first-load offline reopen (186 -> 0):** root cause was the
  first successful `saveDatabase()` writing `chasing-db` without
  `chasing-db-ver` (first load has no local DB, so `loadDatabase()`
  returned before writing the version); on offline reopen the stale
  version check discarded all 186 rows. `saveDatabase()` now writes the
  version atomically with every successful save, and reset clears the
  version + approved-catalog keys. First online 186 -> close page ->
  direct offline reopen (root and subpath, no online refresh) keeps 186.
- **P0-2 polluted Cache Storage actually removed:** fetch interception
  alone left preset entries readable via `caches.match`. SW v86 and the
  page module (`assets/founder-approved.mjs` `purgePollutedCaches`, run
  on every page load) scan **all** caches: polluted `events.json`
  entries are rewritten in place to the clean 185 snapshot; other
  polluted text entries (preset old sign-off 5 incl. 4 HOLD, ICS, index)
  are deleted and backfilled with the clean network copy under the same
  key when available, otherwise left deleted. Install purges **before**
  precache, so a 503-failed upgrade that never replaces the old v83 SW
  still leaves the retained v83 cache sanitized (events 185, sign-off
  clean-or-deleted) — the old SW can no longer serve 189/5 offline.
  Activate purges again, then deletes old `chasing-v*` caches.
  Founder/tickets/data fetches purge same-path entries across caches
  first; `CHASING_PURGE_POLLUTED_CACHE` message and the offline-ready
  query also purge and report counts.
- **Title / source-URL artifact negatives:** the HOLD guard now also
  carries title/short-title/source-URL/ticket-URL text fingerprints
  (normalized dual rolling hash + length, no plaintext in public
  artifacts), mirrored in `sw.js`. The builder fails the whole build on
  any closure artifact containing a fingerprint, so title-only or
  source-URL-only artifacts (no ID/UID) are blocked before the pending
  BLOCKED check. SW/page purge use the same fingerprints.
- **Retention pack moved private:** the original sign-off retention
  pack lives only in the private evidence repository; this public
  candidate tree contains no retention pack. Tests needing the original
  records read them via `CHASING_HOLD_SOURCE` (private fixture) and
  SKIP explicitly when it is not provided.
- **Client boundaries (three classes, separately evidenced):**
  (1) clients that successfully receive v86 page/SW: polluted entries
  are purged/backfilled as above, verified by direct Cache Storage
  reads; (2) clients that receive v86 but whose upgrade fails (503):
  install-time purge has already sanitized retained old caches, and the
  new page module purges on load; (3) clients that stay offline and
  never receive v86: unreachable — no code runs there, and this
  candidate does **not** claim remote clearing for them. Their old
  cache remains until they next receive the new version.
- Allowlist re-pinned: closure exactly 102, all
  `pending-founder-approval`, 0 approved, real build BLOCKED (exit 2).
  No merge, deploy, privatization, or Actions/Bot/hosting changes.
