# Publication isolation (PUBLICATION-ISOLATION-REPAIR-02)

Status: mechanism only. NOT merged, NOT deployed, formal hosting switch NOT
enabled. The committed allowlist is entirely `pending-founder-approval`, so
the real build is BLOCKED by design until the founder approves each file.

## Public set = runtime dependency closure (102 files)
Derived by `scripts/build-public-release.mjs --print-closure` from the actual
graph: `index.html` src/href + dynamic import + page-relative `fetch()`,
`manifest.webmanifest` icons, `sw.js` CORE_ASSETS, recursive JS `import` /
`new URL(..., import.meta.url)` (this is what pulls in
`data-layer/adapter.mjs`, `data-layer/multi-artist.mjs`,
`data-layer/registry.mjs` via `assets/catalog.mjs` /
`assets/founder-approved.mjs`), CSS `url()`, and the calendar subscription
slug expansion (6 artists -> 63 `calendar/*.ics`).
Non-dependencies stay out even though they are public today:
`logo-black.png`, `data/curated-events.json`, `data-layer/registry.json`,
`data/state.json`, docs/scripts/tests/supabase/worker, etc.
The allowlist must equal the closure exactly: missing dependency or extra
file both fail the build.

## Approval contract
`config/publication-allowlist.json` (default deny): every entry pins
`path`, `mime`, `sha256`, `review_status`, `required_by`.
Only `review_status: "approved"` publishes. `pending-founder-approval` (or
any other value) BLOCKS the whole build (exit 2) with a named list — never
silently included, never silently dropped. Missing/mismatched sha, wrong
mime (extension table + content sniff), symlink (file or parent), traversal /
encoded / absolute / backslash paths, duplicates, case conflicts, archives,
hidden segments, `state.json`, server-side types: all fail closed.

Re-pinning after source changes (e.g. bot data updates every ~15 min):
`node scripts/build-public-release.mjs --update-pins` re-pins sha/mime;
changed or new files reset to `pending-founder-approval`; approval survives
only for byte-identical files. Founder approval = flipping each reviewed
entry to `approved` against its pinned sha256.

## Transactional build
Copy to unique staging dir -> verify exact set + hashes -> rename-swap into
`dist/public`. Any failure/interruption: staging removed, previous output
quarantined to `dist/public.quarantine-<id>` (preserved, not servable),
`dist/.public.build-status.json` records blocked/failed. A stale success can
never masquerade as the current build, and no partial dist is consumable.

## Generated outputs
`publication-manifest.json` + `SHA256SUMS` are written OUTSIDE the public
root (`dist/`, siblings of `dist/public/`) per the allowlist
`generated_outputs` contract (`public:false`, `location:outside-public-root`).
They are never extra public files. Manifest is deterministic (sorted, no
timestamp).

## PWA atomic upgrade (sw.js chasing-v76)
Install fetches and validates every CORE_ASSETS entry (HTTP ok) before
writing the new cache, re-reads each entry after put, and on any failure
(e.g. a core asset 503) deletes the half-built new cache and fails install —
old SW + old cache keep serving. Install never calls `skipWaiting`; the new
version activates only via the existing page prompt (SKIP_WAITING message)
or after old tabs close. Activate re-verifies the new cache is complete
before deleting old `chasing-v*` caches or claiming clients.

## Rollback
- Builder/allowlist/docs/test: revert the PR; nothing was deployed.
- If a build quarantined a previous `dist/public`, restore by renaming
  `dist/public.quarantine-<id>` back to `dist/public` after checking
  `dist/.public.build-status.json`.
- SW: users on v76 keep it until a newer SW installs successfully; a failed
  install leaves the previous version in control. Reverting sw.js to v75
  content under a new cache name (v77) is the safe downgrade path — never
  reuse a cache name with different contents.

## NOT RUN / BLOCKED
- Founder per-file approval of the 102 files: BLOCKED (all pending).
- Formal switch of GitHub Pages / Cloudflare to serve only `dist/public`:
  NOT RUN (needs founder approval + separate deployment decision).
- Real-device PWA upgrade: NOT RUN (vm-mock evidence only).
- Workflow/CI enablement: NOT RUN.
