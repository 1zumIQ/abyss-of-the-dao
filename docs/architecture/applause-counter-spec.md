# Character Applause and Ranking

`@daoyuan/applause` owns the complete capability: counts/quota/ranking rules and operations, Redis repositories/keys/codecs/Lua, client state, ranking and interaction UI, iframe/Widget lifecycle and tests. Wiki supplies routes/pages, trusted request facts, Auth results, provider instances and deployment/cache/cron bindings; Scripts supplies configured Widget entrypoints and release assembly. Ranking/read composition must not initialize Auth issuance, write-only configuration or unrelated mutation/scheduling services. The HTTP handlers are in `@daoyuan/applause/server/http` and receive their runtime services, failure log, trusted-origin check and CDN headers from Wiki's `platform/applause`; the Wiki rankings boards and their page views are in `apps/wiki/src/features/rankings`. See the [capability specification](./capability-package-boundaries.md).

[Authentication](./discord-auth-spec.md) owns OAuth/Cookies/Storage Access. [Schema evolution](./schema-evolution.md) owns current codecs and historical version ranges; numeric wire examples in earlier designs do not override those codecs.

## Product and quota contracts

Authenticated users can add one applause or hold to add repeatedly from cards, modals, details, and character embeds. Public counts/rankings remain anonymous. There is no unlike state or personal event history. Each environment stores permanent character aggregates and pseudonymous daily account/character quota, expiring around midnight in Asia/Shanghai.

Account admission threshold is 200 and per-character threshold 80. One legal batch enters only while account and every included character are below their thresholds. Never split a mixed batch or clip an admitted batch: 199+100=299 and 79+100=179 are legal; the next batch rejects. Current batch total/per-character delta is at most 100. Historical account totals 300–399 remain readable but exhausted; 400+ or character 180+ is corrupt. Counts, the environment write budget, and account/character quotas commit in one Lua transaction. Business admission denials change none of those values. Redis TIME determines quota day, reset, and TTL.

Auth uses the environment's CONSUMER_SUBJECT_HMAC_SECRET to derive the account subject used by Applause and the site request quota. The Worker uses the client address only for local network admission. Redis does not store a source-IP limiter key. No identifier, raw ID, or client address enters client responses, logs, analytics, or broadcasts.

## Interaction

A click/touch/key activation adds one. Primary mouse/touch/pen or Space/Enter hold begins at 400 ms, then every 40 ms by monotonic clock. Releasing by 399 ms is a short press. One hold is capped at min(account remaining, character remaining); a fresh day allows 80 locally for that character. Movement/cancel/blur/hidden/pagehide, key repeat, trailing click, and pointer-capture drift must not duplicate or synthesize background increments.

Retain user activation for Storage Access and lazy session check. Unauthenticated gestures are discarded while login opens; discovering an existing embed session can continue the original activation at most once. On demand, fetch account and touched-character quota once per account/page/day scope. Pending quota permits optimistic local hold but delays network. Prefetch failure allows one single-character batch of at most 80, then requires authoritative POST RateLimit including character policy before further increments.

Short presses batch after 1 s idle, at most 3 s across characters. Holds/fallback are single-character and drain at stop/cap/lifecycle boundary. Globally permit one in-flight POST. Never automatically retry POST. Success reconciles counts/quota; normal feedback closes 1.5 s after settlement. Failure rolls back the batch; 401 additionally clears pending/held/quota/session state and prompts reauthentication. Zero account remaining discards all unsent increments; zero character remaining discards only that character. Exhausted quota viewing remains accessible and closes by outside click/Escape/context change rather than auto-close.

## API and persistence

`POST /api/v1/characters/applause` requires verified session, same-origin evidence before body read, JSON Content-Type, at most 4 KiB, 1–50 unique active numeric character IDs, integer deltas 1–100, total 1–100. Reject unknown query. Error codes/status are INVALID_REQUEST 400, UNAUTHORIZED 401, FORBIDDEN 403, METHOD_NOT_ALLOWED 405, PAYLOAD_TOO_LARGE 413, UNSUPPORTED_MEDIA_TYPE 415, RATE_LIMITED 429, SERVICE_UNAVAILABLE 503. Encode current version; decode registered historical versions before semantics.

`GET|HEAD /api/v1/characters/applause/quota` accepts only optional single active characterId. It executes one read-only Lua TIME+GET for business state, never creates/renews/migrates quota keys or updates counts, and consumes one authenticated site request. Success is 204 with no body/Content-Type, Redis-derived Date, private/no-store and provider no-store. RateLimit uses `"applause-day";r=<0..200>;t=<1..86400>` and optional `"applause-character-day";id=<id>;r=<0..80>;t=<same reset>`. These are admission hints, not hard per-batch clipping. POST success and quota 429 carry all requested quota dimensions; the site request or edge 429 does not. Quota 429 Retry-After uses the same midnight; no RateLimit-Policy/pk/identifier/quota JSON.

Anonymous GET/HEAD weekly/full ranking endpoints return permanent character IDs and aggregate counts, with equal HEAD validation/cache/limits and no body. Weekly no longer carries featured Top or the retired JSON header; Gallery SSR resolves featured by version. Public `/applause-character-registry.json` is a Data projection of Content's permanent character identities, restricted by Applause eligibility, and rejects duplicate names/IDs; retired identities remain internal.

The write touches two keys: `applause:v2:{environment}:counts`, with d/w/m/y/t
fields plus the applied-write budget, and the existing account-day key. Account
Envelope v2 stores named dayBucket/accountAppliedDelta/characterAppliedDeltas.
The historical tuple v1 is still reachable until the old writers are fenced and
its TTL drains; readonly quota never migrates it, and successful POST writes v2.
See the [rollout and deletion plan](../decisions/2026-11-11-unify-request-rate-limiting.md#rollout-and-deletion).

## Abuse, cache, and privacy

The weekly and full ranking APIs bypass the Response Store and validate
GET and HEAD against the current JSON ETag. The live snapshots share
[Workshop's freshness budget](../../packages/cache/src/live-stats.ts) of
300 seconds from `asOf`. Runtime Cache reserves four seconds for delivery
and caps freshness at the first applicable Beijing period boundary.
Keys include the environment, active registry and periods. Closed-week
corrections and POST acknowledgements retain their 15-second windows.
Wiki binds Cloudflare storage through `@daoyuan/cache/cloudflare`.
Storage uses the Cache API in the current data center;
cache failures and invalid/stale entries fall through to Redis. Background writes
retain the original snapshot timestamp, so cache hits never extend its freshness.

Cloudflare Workers ingress applies a local 24/10 s limit to POST and a
60/10 s limit to quota and ranking reads. WAF retains method filtering and
emergency stops. A verified Cookie or DPoP request to POST or quota consumes
one request from the same [site quota](../decisions/2026-11-11-unify-request-rate-limiting.md#authenticated-requests-one-site-wide-quota-per-user)
used by Workshop. Public ranking reads never consume that quota.

The write transaction allows up to 2,000 applied batches and 100,000 applied
increments per environment per Redis minute. Budget exhaustion returns 503.
Warm POST uses one EVALSHA for the business write; only NOSCRIPT adds EVAL.
Account/character quota denial returns all requested dimensions. Origin/host/
Sec-Fetch-Site validation has no CORS; its allowed-origin list is explicit.

Bind client quota to random Auth sessionKey and clear on login/logout/account change/reset. Broadcast only touched character IDs/remaining/reset hints, never account identifiers, sessionKey, events, pending, IP, or full inventory. Hints cannot hard-disable an unverified first click. Rankings/counts are not broadcast; no SSE/WebSocket/polling. Weekly is reused within a week, refreshed by explicit sorting/visible week change; hidden week change waits for visibility. Full rankings load once per opening and update weekly authority.

No success-event logs, user/character/delta/body/query/credential logs, or new event replica. Sample 429 without identity; 503 uses finite deduplicated classification. Provider network metadata remains subject to provider policy. Test quota overshoot/corruption, whole-batch atomicity, lazy migration, account/environment isolation, lifecycle cancellation, authentication, real embedded Storage Access, and accessible responsive/reduced-motion feedback.
