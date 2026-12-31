# Transit reference gate — server rehearsal only

No default export or route registration. The flights proxy and assets remain independent.
Run `node --test worker/transit-gateway.test.mjs` with the adapter commit from PR 140
available in local Git. Node 24 also exercises disk-backed SQLite. Tests inject
synthetic credentials, clocks and transport. They never request a provider.

## Contract

A trusted server composition root may construct
`createTransitGateway({createKakaoReferenceAdapter, transport})` and call the
returned function with a Request and server environment. The transport must
honor aborts, never log requests and never retry. Only the isolated adapter
selects the upstream endpoint or interprets upstream route data.
This module does not import another branch or fall back to global fetch.

Only this canonical HTTPS GET or the exact reverse pair is accepted:

    /api/transit/reference?fromId=seoul-station-area&toId=olympic-park-area

Additional or duplicate parameters, date/time, caller URLs and coordinates are
rejected. No inbound headers are forwarded. Responses are no-store. HTTP 200
contains REFERENCE_ONLY estimated seconds and transfers. Date, last service
and onward feasibility remain UNKNOWN. Invalid input returns 400, local cap
429, unavailable dependencies or provider failures 503. No error details,
credentials, geometry, stop identifiers or raw routes are returned or logged.

## Fail-closed integration prerequisites

* Keep TRANSIT_ENABLED unset. Only the exact string "true" opts in and only
  with KAKAO_REST_KEY from a protected server secret binding. The syntax check
  cannot verify secure provenance or provider validity.
* A single TRANSIT_BUDGET namespace and stable getByName key must be shared
  by every instance using this application. The TransitBudget fetch handler
  is internal only. Do not expose it as a public route.
* A separately approved SQLite-backed Durable Object migration and verified
  initialization are required. The expected transit_budget table has exactly
  one row with slot INTEGER PRIMARY KEY equal to 1, bucket TEXT in YYYY-MM-DD
  Korea Standard Time, and used INTEGER between 0 and 100. There is deliberately
  no automatic creation, seeding or repair. Reconcile prior usage before an
  initial seed or recovery. Restoring an older valid row or replacing the
  namespace can erase usage and requires operational controls.
* Each request reserves in transactionSync and awaits storage.sync before
  the only permitted attempt. No refunds, unlocks or retries. A late response
  cannot start a timed-out request. A changed day before dispatch burns the
  reservation without making a call. The counter measures reservation day,
  not the provider's eventual processing time.
* 100 attempts per UTC+9 day is a local policy choice. The documented first-app
  allowance of 1,000/day is shared with other consumers. This gate cannot know
  their use, guarantee remaining quota or prevent charges if billing is enabled.
  Keep paid fallback disabled. Even rejected traffic can consume Workers and
  Durable Object resources. Require authentication, abuse controls, disabled
  request/header tracing, privacy review and usage rights before routing traffic.

## Runtime references

[Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
lists SQLite-backed objects for Workers Free, 100,000 requests/day and separate
duration and storage limits. Free limits reset at 00:00 UTC, distinct from
this application's UTC+9 budget. Quota or binding failure must stop dispatch.
[Storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)
documents synchronous SQL transactions, rollback on throw and sync.
[Namespace](https://developers.cloudflare.com/durable-objects/api/namespace/)
documents getByName. [Provider quota](https://developers.kakao.com/docs/en/getting-started/quota)
must be rechecked before integration. No cloud resources are configured here.
