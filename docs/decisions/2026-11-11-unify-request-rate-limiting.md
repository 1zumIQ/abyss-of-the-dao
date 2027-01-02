# ADR: Share one site-wide request quota per user

> Status: Implemented locally. Target rollout, live state retirement, and the
> Response Store comparison are pending.
>
> Date: 2026-11-11
>
> Amends on implementation: [Auth DPoP](../architecture/auth-dpop-v2.md),
> [private artifact delivery](./2026-07-24-workshop-v2-patch-1-private-artifact-delivery.md),
> [Applause](../architecture/applause-counter-spec.md) and its
> [runbook](../operations/applause-counter-operations.md), and
> [Workshop cache policy](../architecture/workshop-cache-invalidation.md).
> Update [capability ownership](../architecture/capability-package-boundaries.md)
> when the runtime moves. This proposal does not supersede the surviving
> authorization, replay, wire, or storage contracts in those documents.
>
> Admission amendment, 2026-11-22 ([#695](https://github.com/1zumIQ/abyss-of-the-dao/issues/695)):
> the site quota repeats a Redis request only when no response arrived,
> replacing "do not retry uncertain mutations" for this limiter. Each attempt
> has a one-second deadline covering EVALSHA and its NOSCRIPT fallback, and an
> expired deadline starts one second attempt, so admission still waits at most
> two seconds for Redis. Within an attempt the SDK resends once when fetch
> rejects before any response. A repeated request may follow one Redis already
> counted, so the quota errs toward denial, never toward admission. Any response
> is final: a Redis error, an undecodable body and an invalid result all fail
> closed, and an unanswered check still returns 503 on every route.

## Context

There are two implementations of the same authenticated request counter, two
Workshop Upstash client paths, and an artifact authority that constructs a write
limiter even for public ranking reads. Wiki Applause applies an extra request
counter to DPoP traffic only, then runs a separate IP and cost budget system on
writes. Its Redis source state has four sliding windows, two stored formats, and
a separate in-process denial cache. The current script also writes twice to the
same counts hash and deletes old fields on every admitted batch. Public Workshop
counts repeatedly request overlapping package IDs as the directory grows, filters
change, and browser focus returns. Those requests can create distinct, short-lived
R2 response objects while rendering slices of the same ranking snapshot.

Before the refactor, the Auth security repository owned both replay claims and
token-exchange counters. The current owners are
[Auth replay storage](../../packages/auth/src/server/dpop-consumer/redis-replay.ts),
[Registry metrics](../../packages/registry/src/server/artifact-download-metrics.ts),
[Workshop private preview access](../../apps/workshop/src/platform/registry/consumer-preview-access.ts),
[Applause Redis admission](../../packages/applause/src/server/redis/scripts/lua/applause-write.lua),
and the [directory count hook](../../packages/registry/src/ui/client/use-package-download-counts.ts).
A Production read of the zone's rate phase found neither declared Applause
rate rule; the method block was active. Source control is not evidence of
deployed protection. The zone's single Free rate rule slot was already in use.
The existing generic Cloudflare rule is outside this change.

A Production catalog read returned 199 public packages. At the current
60-ID batch size, the initial page followed by the complete collection can
send five count requests where four suffice, before search or focus changes.
Provider-wide Upstash totals cannot attribute commands to individual routes.

## Decision

Use three boundaries, each with one responsibility:

| Boundary | Owner and mechanism | What it limits |
| --- | --- | --- |
| Network traffic | Cloudflare Workers Rate Limiting binding at the existing Worker entry | Best-effort burst control per Cloudflare location, before Auth, Redis or R2. |
| Authenticated request rate | One server-only entry in `@daoyuan/redis`, backed by regional `@upstash/ratelimit` | One shared request quota per verified user across Wiki and Workshop, isolated by environment. |
| Business writes | The existing owning transaction in Applause or Workshop Validation | Account quotas, applied-write budget, and admission coupled to persisted data. |

WAF retains method filters and emergency stops. DPoP proof replay, one-time
grants, download deduplication, and signed Registry admission remain with their
owners. They are independent correctness rules, so none acquires a limiter as a
side effect. No new Worker, service binding, Durable Object, Redis database,
global middleware, or policy configuration service.

### Worker entry: one network limiter

Use the Workers binding for Applause POST (24 requests / 10 seconds), Applause
quota and public ranking GET/HEAD combined (60 / 10 seconds), and Workshop
private artifact GET/HEAD (50 / 10 seconds, the declared artifact policy).
Count the trusted Cloudflare client address solely at this boundary. Allocate
distinct binding namespaces for each policy and environment; no IP is written to
Redis or logged. Match the existing exact route families and methods, including
the supported trailing-slash form. Do not catch Workshop public counts, other
Registry routes, internal revalidation, or unrelated traffic. Run the check at
the public fetch entry before the framework and cache/authority work, preserving
the disabled Workshop zone's 404. A rejected
request returns the route family's current 429 format, a conservative 10-second
`Retry-After`, no shared caching, and no HEAD body. Binding errors follow the
route's 503 contract in deployed targets. Use the checked-in binding for local
Workers development; test fixtures can supply the binding explicitly.

A binding is approximate and local to a Cloudflare location. It deliberately
replaces the Applause IP windows with a simpler ingress rule, not an equivalent
cross-location weighted IP budget. Verify both Worker entry paths, including
routable version URLs and origin routes, before depending on the new boundary.
Restrict deployed aliases that could bypass the active Worker protection. Keep
existing WAF protection until the replacement is live and verified. Then remove
the feature rate declarations and any replaced live rule by exact ref, while
keeping method filters, emergency refs and unrelated zone rules. Express surviving
rules in native Cloudflare form through the existing Rulesets sync; delete the
Applause Vercel-style planner and translation maps. Retain a shared translation
helper only if other callers still use it.

[Workers binding semantics](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
and [WAF plan availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability)
are separate. This design does not depend on adding WAF rule capacity.

### Authenticated requests: one site-wide quota per user

Each verified user has one shared bucket for Wiki and Workshop. Start with
120 requests per aligned 60-second window, configured once. There are no
per-app, route, method, transport, or DPoP consumer-policy buckets. A user
who spends 90 requests in Workshop has 30 left for Wiki or Workshop until
the next window. The fixed-window guarantee is 120 per bucket; a burst
straddling two windows can use both.

Apply the same check once to each external authenticated business API
request in Wiki and Workshop, including DPoP exchange, Applause quota and
writes, private Registry reads, and Workshop authoring, review, and other
authenticated API actions. Token exchange and subsequent resource access
are separate HTTP requests. Anonymous/public APIs (including counts and
rankings), page and asset delivery, login before identity is established,
health checks, and internal jobs do not call Upstash for rate limiting.
A Cookie attached to a public request does not make it a metered request.
Trusted internal calls must not charge an external request a second time.

Bind the same server-only `admitSiteRequest(subject)` after credential
verification and before business reads, writes, or signing. Workshop's
configured request identity binds the check for private business APIs before
Profile lookup or a SQL transaction. A request that resolves its actor more
than once reuses its admission result. Page and session inspection do not
charge. The operator identity endpoint uses the same admission after its own
transport verification; Registry artifact and private Preview handlers use
their verified consumer subject. Route files do not opt into quota separately;
the import graph checks the private API route families against the configured
admission. Auth keeps its audience, scope, and
authorization policies; remove their rate thresholds and counters. Replace
the Wiki and Workshop replay adapters with one Auth-owned implementation
over the existing string store. Preserve its keys and TTL: one SET NX with
expiry, where only an explicit Redis null means a duplicate and provider
errors remain unavailable. HEAD continues not to sign or record downloads.

Use Auth's existing canonical pseudonymous consumer subject. For Cookie
sessions, derive it from the verified Auth subject; for DPoP, use the
verified grant or token subject. Workshop currently wraps that subject in a
second artifact-specific identifier. Pass the original subject to the
limiter and retain the wrapped identifier only where existing download
deduplication needs it. A verified Workshop machine credential uses its
stable operator identity in the same limiter and at the same rate; it
does not create a separate policy or consume a human session's allowance.
No caller-supplied identity or raw Discord ID enters the Redis key.

Both Workers use the same authoritative Redis database and the same
versioned prefix, `daoyuan:ratelimit:v1:<environment>`. The SDK keys only
on the verified subject and time bucket; Preview and Production cannot
share a counter. Do not translate or copy the old per-operation counters.
Each runtime reuses one limiter instance per environment. Return the
route's existing 429 format with a rounded-up positive `Retry-After`, or
503 when the check is unavailable. Keep 429 and 503 responses out of shared
caches.

Only `@daoyuan/redis` imports the SDK. Disable analytics, dynamic limits,
protection/deny lists and the SDK fail-open timer (`timeout: 0`); use the
shared Redis transport deadline and reject any SDK timeout result. Do not
retry uncertain mutations. Confirm the pinned SDK's NOSCRIPT-only fallback.
Use the SDK's bounded local denial cache and never cache an allow. Use
existing monitoring with environment and outcome; route labels may describe
traffic but never shape the counter. Pin the SDK in the root catalog.
See [fixed window behavior](https://upstash.com/docs/redis/sdks/ratelimit-ts/algorithms),
[SDK settings](https://upstash.com/docs/redis/sdks/ratelimit-ts/features) and
[SDK fallback source](https://github.com/upstash/ratelimit-js/blob/main/src/hash.ts).

Use the existing shared provider construction for Wiki and Workshop. Keep one
transport factory, with explicit raw/decoded results where existing consumers
need them and an operation-scoped deadline. Preserve existing failure phase
mappings while removing Workshop's direct client constructors and duplicate
deadline wrapper. Use narrow existing store capabilities for replay, count
writes and count snapshots. A public count or readiness read does not initialize
authentication, replay, or a rate limiter. Delete both bespoke limiter scripts,
the limiter half of `createRedisArtifactDownloadAuthority`, redundant limiter
result types/codecs and forwarding exports once their callers move. Leave actual
download counts, snapshot, and Beijing-day event dedupe in Registry.

### Applause: one write transaction with two keys

Delete the per-source Redis key and known/unknown IP paths, the four sliding
windows, all staged or partial limiter charges, and both application denial
caches. Use the Worker for ingress and the write transaction for applied
effects. Remove the feature-only Redis failure circuit and its recovery probe
state; use the shared bounded deadline, existing error reporting and 503
without automatic mutation retry. Keep the common log deduplication utility
where it still has callers.

The transaction reads Redis time and the existing account-day record, checks
all requested character quotas, then reads existing counts and three reserved
fields in the counts hash for minute, applied batches and applied delta. It
admits up to 2,000 applied batches and 100,000 applied increments per minute
across the environment. A denial changes no quota, count or budget. A full
budget returns retryable 503 until the next Redis minute. Validate and build all
new values before the first write; Lua isolation does not roll back an error
after a write. On success, write the account record once,
and issue one HSET for both the three budget fields and all changed count
fields. No JSON global limiter envelope, separate budget key, historical
sliding state, or source HMAC is needed. Account thresholds (200/80) keep their
existing whole-batch admission semantics; the next batch is denied after a
threshold is reached. Keep the existing aggregate field names and account key
derivation so counts, quotas and public response contracts survive. Keep
quota GET/HEAD read-only with respect to business state; the separate site
request counter still applies. Keep existing trusted period checks.

Remove the obsolete positional script-result readers: each deployed binary
executes its own bundled script, by SHA or the same source on NOSCRIPT.
Delete the source/global state codecs, legacy retirement helper, stale script
tokens and fixtures as their writer/storage reachability ends. Delete the
Wiki IP parser, its header aliases and Wiki's direct `ipaddr.js` dependency if
unused. The existing secret also derives the Auth/Applause account identity;
rename it to `CONSUMER_SUBJECT_HMAC_SECRET` across consumers and operator
configuration without changing its bytes or derivation. Stage the renamed
deployment variable before changing code, then remove the old variable once
the rollback window ends; no runtime fallback. Public protocol readers still
used by released Widgets or other clients follow their own lifecycle.

### Cut repeat reads before changing cache topology

Move browser batch acquisition out of the directory grid's filtered-list SWR
key. The Registry browser session owns one bounded count cache keyed by package
ID, with an in-flight entry per requested ID and expiry from the original
`asOf` timestamp. Fetch only missing/expired IDs in sorted batches of up to
60 using the current endpoint. Merge successes per batch; on a partial failure
retry the failed/missing IDs on demand. Search, scope changes, collection growth,
focus and reconnect only revalidate expired or newly needed IDs. Expiry is checked
when the view next needs data; it does not schedule a poll or reset the rendered
list. Drop the old
whole-list key, and reuse the same count data for the directory and publisher
views. A missing response item remains unknown; never sort it as zero. A
download sort waits for the full candidate set and usable counts, with a
visible retry on failure. Discard or invalidate count state when the verified
Registry generation changes. Keep the existing public GET/HEAD, validators,
response schema and freshness budget; no new public endpoint.

Use the existing environment + verified Index hash snapshot as the one
projection for count, batch count and rankings. Coalesce concurrent snapshot
fills and schedule the cache put once per fill, not once per waiting request.
Keep the current authority and 15-second propagation budget (at most 11
seconds of shared freshness with delivery headroom). Once browser traffic is
stable, compare bypassing the R2 Response Store for the batch endpoint and
serving it from the existing projection. Remove per-query R2 response storage
if the measured reduction in R2 work outweighs any extra pointer and Redis
reads and keeps the route within its latency and freshness budget. The verified
Index availability rules still apply on a miss. Keep a single route
configuration after measurement, without a permanent dual-cache experiment.

Use one cached historical period read for Applause Gallery and the closed-week
rankings board. Reuse the existing Applause cache and invalidation scope,
keyed by environment, active registry fingerprint and Beijing week. The
existing 15-second manual correction contract bounds the TTL. Derive the
version-specific featured list from the shared raw counts. Monthly and yearly
boards request only the fields for their selected period, deleting the fake
day/week arguments. Live full rankings still request the dimensions they use.

## Rollout and deletion

1. **Verify and install ingress protection.** Capture active Worker versions,
   all routable aliases, WAF readback and the deployed Redis writers. Install
   the binding in Preview and check exact route coverage, error contracts and
   method/emergency parity. Ship the ingress change separately, while the
   target still uses its old Redis admission. Verify the new ingress before
   rolling out the shared quota and new Applause transaction.
   The ordinary WAF sync does not delete rules. Retire only the old
   `daoyuan_wiki_applause_read_rate_limit`,
   `daoyuan_wiki_applause_write_rate_limit`, and
   `daoyuan_workshop_artifact_read_rate_limit` refs, if present, then read back
   the methods, emergency and unrelated rules.
2. **Switch to the shared user quota.** Cut over Wiki and Workshop together
   within each environment. If the Worker switches cannot be atomic, drain
   affected traffic for the brief transition so a user cannot use an old
   route bucket and the new site bucket in parallel. Verify no protected
   alias still serves the old limiter. The cutover permits one bounded reset;
   normal operation and post-cutover rollback use the same new prefix.
   The old short-lived keys expire naturally. No dual reads/writes, reset
   API, or key scan is required.
3. **Close and retire the Applause write history.** Inventory old Worker/Preview
   and Vercel deployments, jobs, and rollback images. Remove obsolete writers'
   access: disable retired entrypoints or move all active credential consumers
   to replacement Redis credentials and revoke the old write credentials.
   If the old credential is the standard database token, stage and verify
   replacement ACL tokens for all active consumers before the password reset;
   the reset also revokes the old read-only token. See the
   [Upstash credential lifecycle](https://upstash.com/docs/redis/features/restapi).
   Retain one v2-capable rollback build and verify old writes are fenced.
   Account v1 and historical totals above 299 can then age out after a full
   Beijing-day TTL plus one second from the last capable old write. New writes
   use the two-key transaction and a new budget field family. For the budget
   layout cutover, pause new writes, drain in-flight writes, and resume on
   the new build after the old Redis minute ends. No two budgets admit writes
   in one minute. Keep the exact old global fields untouched through rollback
   verification. Once rollback no longer uses the old script, remove its
   reserved hash fields and sentinel by exact field name, with readback;
   old source keys expire on their existing `172801000` ms TTL. Remove the
   v1 readers after the drain, then lower the historical account max to the
   current writer's 299. The counts hash and account keyspace are never cleared.
   A post-cleanup rollback target must understand the new layout. An earlier
   rollback across budget layouts uses the same write drain and minute boundary.
4. **Ship read reductions independently.** Ship the browser reuse and Applause
   historical reads; decide the R2 route policy using equivalent traffic. Update
   the owning docs and remove replaced code, tests, declarations and bindings.
   Finish with an inventory of live counters and clients; a compatibility
   branch without a surviving reader/writer is a remaining implementation task.

## Acceptance

- One SDK import, one Redis transport factory, and one user quota per
  environment. No bespoke request-window scripts, operation-specific
  counters, Applause IP limiter state, or retired planner left in runtime.
- Spend the same user's quota across Cookie and DPoP, both Wiki and Workshop,
  and both DPoP consumer policy IDs; verify the next authenticated request
  receives 429 regardless of route. Verify other users and environments
  stay independent, public requests do not consume quota, and window
  rollover restores the allowance. Run ordinary user journeys to validate
  the single starting threshold against real bursts.
- Verify Redis errors return 503 before protected work, replay still rejects
  reused proofs, and artifact HEAD never records a download. Run focused
  graph checks and `pnpm validate:module-boundaries` for the moved entries.
- Against an authorized disposable Redis namespace, check concurrent Applause
  whole-batch admission, Beijing-day rollover, global cap rejection with no
  writes, and retained totals. On Preview verify the old writer fence,
  route-specific 429 and HEAD semantics, and that edge rejection skips Redis.
- Replay one directory journey with collection growth, filters, focus and a
  partial failure; verify fresh overlap is not re-fetched and ranking still
  handles unknowns. Measure counts HTTP, R2 PUT, Registry pointer GET, Redis
  snapshot reads, bytes and p95 per 1,000 equivalent sessions. Keep the
  current cache budget and public response contract.
- Report commands per 1,000 admitted operations and total traffic separately.
  The [SDK command model](https://upstash.com/docs/redis/sdks/ratelimit-ts/costs)
  is 2 commands in a warm fixed bucket, 3 on first write, zero for a local
  denial-cache hit, plus a possible cold script lookup. This removes one TTL
  command from checks previously made by a bespoke counter. An authenticated
  route previously outside the limiter now incurs one SDK check; include those
  requests in the baseline and do not assume a lower overall Upstash bill.
  A successful Applause business transaction drops from about 10 to 6
  commands including the script invocation, excluding the shared request check
  and provider replication or cold-script effects. Monthly/yearly field
  narrowing reduces bytes, not HMGET command count. Compare actual Upstash
  usage after rollout with the same topology and a comparable traffic window.

## Amendment (2026-11-23): the share surface joins the network limiter

The Worker-entry limiter also covers the Wiki's anonymous share surface, which
does paid work for any caller: `GET`/`HEAD /api/og` renders an image for every
distinct query, and the share Server Action stores a 30-day Redis record.
`SHARE_IMAGE_RATE_LIMITER` allows 60 requests per 10 seconds per client
address on `/api/og`, and `SHARE_CREATE_RATE_LIMITER` allows 20 per 60 seconds
on `POST` requests that carry a Server Action header (`x-rsc-action` or
`next-action`); creating a share is the Wiki's only action. A rejected request
gets a plain-text 429 with the policy's window as `Retry-After`, no shared
caching and no HEAD body; a missing or failing binding answers 503. The
bindings use their own namespaces per environment
(`apps/wiki/wrangler.jsonc`). Everything else in this decision is unchanged:
other anonymous reads and page delivery stay unmetered.

## Amendment (2027-01-02): the OG Worker meters share images

The [OG Worker](../architecture/og-image-worker.md) answers every `/api/og*` request
and applies `SHARE_IMAGE_RATE_LIMITER` itself. The Wiki's image route is gone, so its
Worker keeps only `SHARE_CREATE_RATE_LIMITER` for the share surface.
