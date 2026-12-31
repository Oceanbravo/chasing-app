# One-process synthetic receipt exercise

Run `node poc/ingest-receipt/run.mjs` from a clone containing the two commit
objects in run.mjs (PRs 118 and 122). Node 20.20 or 24. The harness reads only
the listed modules and fixture policy via local Git, uses a fresh temporary
directory and removes it afterwards. No staging CLI, repository write,
network acquisition, credentials, scheduling or production output.

The only accepted input is one of two exact normalized synthetic byte pairs
and one literal fixture source envelope at the fixed baseline. All other
sources, fields, byte encodings and approvals are outside this demo. The
allowlist is defined in code independently of submissions. Its simulated
collection timestamp is fixed. A source string alone cannot authorize any
other bytes. Pair consistency, snapshot and queue validation, and writer
classification must all pass before an opaque local object is issued.
Only the issuing module can resolve its identity to a private record.
Receipts expire after 60 seconds at consumption and are spent even on
failure. The original writer handles locking, compare-and-swap and current
no-op. This bridge additionally rejects reintroducing a prior digest.

## Restart boundary

Receipts remain process-local. Fresh processes sharing the same isolated
fixture tree also check the retained projection history. The harness uses
one disposable tree per invocation and starts fresh Node processes inside it.
Re-running the entire harness deliberately creates a different store.

The writer still owns the exclusive lock and expected-generation CAS. On
success the bridge writes an exclusive, private acknowledgement by revision
and syncs the file and directory. Before the next publish, walk the complete
manifest chain from the verified public head, checking policy, revision,
generation, previous link, events digest and private acknowledgements.
A current duplicate goes through the writer no-op. A historical digest
is rejected. The fixture only permits one projected event, so the digest
covers the complete output document with the pinned writer serialization.

There is no atomic transaction across the two stores. A contender using
the earlier head cannot pass the writer CAS after advancement. A contender
using the new head cannot proceed until its acknowledgement is complete.
A successful public switch can therefore precede a reported failure.
Do not retry by resetting history. Missing acknowledgements, partial files,
orphan generations and old populated roots without history block progress.
Never import a populated root as revision zero. Restore only independently
preserved matching originals while writers are stopped. Otherwise leave the
store blocked. No lock stealing, backfill or automatic repair.

Tests model process termination on a trusted local filesystem. No power-loss
guarantee, hostile filesystem protection, detection of coordinated rollback
of both stores, or support for pruning, bypass writers or distributed storage.
The synthetic source and clock are not authenticated. No real authorization,
receipt service, scheduling or production durability is provided.
