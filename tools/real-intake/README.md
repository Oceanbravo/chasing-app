# Private intake check

Run from a trusted Linux checkout at the repository root with Node 24 and Git.
The local Git object database must contain the exact collector commit. For a
shallow checkout, obtain that object separately before running.

```sh
git cat-file -e 30cb932df3e9db49abe5dd2ba55e1499df072bea^{commit}
node --test tools/real-intake/test.mjs
# Explicit one-shot network opt-in only for the operator
node tools/real-intake/run.mjs --collect-private
```

Use a clean runtime without preloads or credentials. Retain normal trusted
network/CA configuration. On Node 24 where a proxy is required use the normal
NODE_USE_ENV_PROXY=1 configuration. No default invocation, URL override,
redirects, cookies, keys, notification, workflow or publish target. Only public
IVE Japan INFO (list and up to eight details selected by the pinned collector),
aespa Japan NEWS (two pages maximum) and TWICE Notice (one list) are requested.
Tests replace fetch before the CLI loads and use a simulated clock.

Each invocation starts from ten verified Git blobs, never today's broken pair
or a user-submitted file. The process creates a new owner-only directory in
/tmp. Keep its data private and dispose of it after review. The pair includes
the private pending queue and must never be served, committed or logged.
Only check.json is an operational summary. The subset does not update
whole-site freshness. Repeated invocations compare with the same fixed base.

* Exit 2 means disabled or invalid arguments.
* Exit 1 means source, prerequisite, integrity or staging failure. Partial
  detail failures block the entire check. No receipt is issued.
* Exit 0 means a private check completed. NO_PUBLIC_DELTA compares exact event
  objects. REVIEW means a pending queue change or review signal. ALL_EMPTY
  and ALL_EXCLUDED require healthy sources and an unchanged valid input pair.
  These statuses make no claim about other providers.

The only handoff is inside run() after the paired write and readback. It binds
the observed checks, exact inputs, output pair, policy and ordered rows, within
five minutes. The JSON summary cannot be submitted as authority or replayed
through this CLI. Trust assumes a clean process, local clock and private
filesystem. It is unsigned and cannot attest an independent process. A change
to public rows blocks issuance. No generation or writer call is possible.

A future private publisher needs independently verified source/method rights,
field-level approvals and exact release baseline, current HOLD checks, and
a real admission contract at that handoff with durable replay and writer CAS.
The existing fixture-only writer cannot accept these checks. Never forward
the paired files or pass a synthetic envelope in their place.

## Optional local continuity

The command above remains a disposable one-shot. For continuity use a trusted
local Linux filesystem, util-linux /usr/bin/flock and an owner-controlled
parent outside all repositories and served directories. Run at repository
root. A new absolute path is required. Do not preload test code into a real
run. Initialization is offline with the pinned Git objects available.

```sh
node tools/real-intake/run.mjs --init-private "$STORE"
# Explicit network opt-in only. HEAD_DIGEST is the last acknowledged commit.head.
node tools/real-intake/run.mjs --resume-private "$STORE" "$HEAD_DIGEST"
```

Keep commit.head and generation in a separate trusted operator record. Never
derive the expected pin automatically from the store. Each resume holds a
nonblocking directory lock from before input validation through commit. A
successful check advances a private sequence even for an empty observation.
It carries forward the exact pending pair. It never advances a public version.
Reverting a revised pending ID to a previously seen row digest stops for
manual review, including legitimate reversions. A failed source check retains
its disposable diagnostic check.json and leaves the durable pair alone.

Only current.json is committed. This private file contains the raw pair,
check metadata, prior digest and per-row digest history. Neither it nor
.stage-* scratch files or disposable checkouts may be uploaded. Use a new
operator-approved store only for explicit initialization. An existing store
cannot be reinitialized. The process flushes a new file then atomically
renames and syncs its directory before acknowledging. Exit 1 without a commit
may indicate an uncertain commit. Stop other operators and inspect privately.

* If current.json matches the independently recorded digest, retry with that
  digest. Abandoned stage files are ignored. Never promote a scratch file.
* If acknowledgement was lost after rename, the old digest blocks. Verify
  independently the store ID, next sequence, parent, both pair hashes, input
  continuity and check outcome before recording any new pin. If uncertain,
  remain blocked. Never repair by blindly hashing whatever file is present.
* Missing or damaged history needs a trusted exact backup and matching pin.
  Do not fall back to a fresh baseline. A crash during initialization without
  an acknowledged first pin also requires manual reconciliation.

Trust assumes one host, cooperating processes, stable directory identity,
a trusted clock and runtime, and independently retained pins. Simultaneous
rollback of both pin and store, malicious local writers, upstream stale pages
without revisions, distributed locks and hardware failures are outside the
guarantee. No signature, publication capability, daemon or automatic retry.
Run offline tests with node --test tools/real-intake/{continuity.test,test}.mjs
in Bash. Tests use simulated transport, fresh processes and synthetic state.

### History format 2

Only the private comparison digest uses recursive Unicode NFC and sorted JSON
object keys. The original pair and IDs retain their supplied spelling. Arrays,
case, accents, spaces and compatibility differences remain significant unless
canonically equivalent. Duplicate normalized keys or IDs and an ID spelling
change against a current equivalent ID block the transaction. A representation
change of the current facts consumes no new history entry. Returning to an
older equivalent row after a revision is blocked.

Version 1 holds only byte-sensitive digests. Lost prior forms cannot be
reconstructed from them. Resume refuses v1 before collection, even with its
correct pin. Retain the original store and pin for review. There is no automatic
migration. Never relabel the version, initialize over it or route an existing
stream to an empty store. A migration would require independent complete
ordered original rows and verified lineage. The rollback limits above remain.
