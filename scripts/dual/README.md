# Static reader cutover rehearsal

Use an expendable, already filtered export of the v90 layout. Run
`python3 scripts/dual/overlay.py /path/to/export 91` once, before generating
feeds and calculating review pins. Never point this at a live site. The tool
edits the export in place and cannot grant approvals or publish a release.
Run `node scripts/dual/test-reader.mjs` for the synthetic guard checks.

Each release requires a fresh, increasing revision and reviewed shell. The
catalog and ledger are bound to their exact bytes. The page handles warm
fallback and calendar gating. Installation can activate the reader without
the catalog, but cannot declare that incomplete cache offline-ready.
Existing controlled home windows may be navigated on upgrade. The host must
make the reader available before switching data. Older offline clients and
externally cached calendar subscriptions cannot be recalled by this code.
A rollback requires another reviewed revision. This adapter does not run
a publisher or infer trusted revisions from remote JSON.
