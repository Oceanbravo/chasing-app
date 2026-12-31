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

One trusted process, one private temporary writer, one synthetic event.
No actual Git ancestry attestation, authoritative collection time, source
authentication, rights clearance, persistent receipt store or restart
guarantees. The fixture envelope can be reproduced by anyone and only
selects pre-approved demo bytes. Never enable a real source by changing
the policy string. A real verifier and durable atomic replay protection
would be required before any external connection.
