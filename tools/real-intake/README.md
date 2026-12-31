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
