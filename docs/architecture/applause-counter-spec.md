# Character Applause and Ranking

`@daoyuan/applause` owns the complete capability: counts/quota/ranking rules and operations, Redis repositories/keys/codecs/Lua, client state, ranking and interaction UI, iframe/Widget lifecycle and tests. Wiki supplies routes/pages, trusted request facts, Auth results, provider instances and deployment/cache/cron bindings; Scripts supplies configured Widget entrypoints and release assembly. Ranking/read composition must not initialize Auth issuance, write-only configuration or unrelated mutation/scheduling services. The HTTP handlers are in `@daoyuan/applause/server/http` and receive their runtime services, failure log, trusted-origin check and CDN headers from Wiki's `platform/applause`; the Wiki rankings boards and their page views are in `apps/wiki/src/features/rankings`. See the [capability specification](./capability-package-boundaries.md).

[Authentication](./discord-auth-spec.md) owns OAuth/Cookies/Storage Access. [Schema evolution](./schema-evolution.md) owns current codecs and historical version ranges; numeric wire examples in earlier designs do not override those codecs.

## Product and quota contracts

Authenticated users can add one applause or hold to add repeatedly from cards, modals, details, and character embeds. Public counts/rankings remain anonymous. There is no unlike state or personal event history. Each environment stores permanent character aggregates and pseudonymous daily account/character quota, expiring around midnight in Asia/Shanghai.

Account admission threshold is 200 and per-character threshold 80. One legal batch enters only while account and every included character are below their thresholds. Never split a mixed batch or clip an admitted batch: 199+100=299 and 79+100=179 are legal; the next batch rejects. Current batch total/per-character delta is at most 100. Historical account totals 300–399 remain readable but exhausted; 400+ or character 180+ is corrupt. Counts, source limits, account quota, and all character quotas commit in one Lua transaction. Rejections/failures consume nothing. Redis TIME alone determines day/reset/TTL.

Raw Discord ID is request-local input to domain-separated HMAC using the environment's APPLAUSE_IP_HMAC_SECRET. IP source HMAC has a separate message/purpose. Environment namespace/secrets isolate identifiers; no identifier/raw ID/IP/JA4 enters client response, logs, analytics, or broadcasts.

## Interaction

A click/touch/key activation adds one. Primary mouse/touch/pen or Space/Enter hold begins at 400 ms, then every 40 ms by monotonic clock. Releasing by 399 ms is a short press. One hold is capped at min(account remaining, character remaining); a fresh day allows 80 locally for that character. Movement/cancel/blur/hidden/pagehide, key repeat, trailing click, and pointer-capture drift must not duplicate or synthesize background increments.

Retain user activation for Storage Access and lazy session check. Unauthenticated gestures are discarded while login opens; discovering an existing embed session can continue the original activation at most once. On demand, fetch account and touched-character quota once per account/page/day scope. Pending quota permits optimistic local hold but delays network. Prefetch failure allows one single-character batch of at most 80, then requires authoritative POST RateLimit including character policy before further increments.

Short presses batch after 1 s idle, at most 3 s across characters. Holds/fallback are single-character and drain at stop/cap/lifecycle boundary. Globally permit one in-flight POST. Never automatically retry POST. Success reconciles counts/quota; normal feedback closes 1.5 s after settlement. Failure rolls back the batch; 401 additionally clears pending/held/quota/session state and prompts reauthentication. Zero account remaining discards all unsent increments; zero character remaining discards only that character. Exhausted quota viewing remains accessible and closes by outside click/Escape/context change rather than auto-close.

## API and persistence

`POST /api/v1/characters/applause` requires verified session, same-origin evidence before body read, JSON Content-Type, at most 4 KiB, 1–50 unique active numeric character IDs, integer deltas 1–100, total 1–100. Reject unknown query. Error codes/status are INVALID_REQUEST 400, UNAUTHORIZED 401, FORBIDDEN 403, METHOD_NOT_ALLOWED 405, PAYLOAD_TOO_LARGE 413, UNSUPPORTED_MEDIA_TYPE 415, RATE_LIMITED 429, SERVICE_UNAVAILABLE 503. Encode current version; decode registered historical versions before semantics.

`GET|HEAD /api/v1/characters/applause/quota` accepts only optional single active characterId. It executes one read-only Lua TIME+GET, never creates/renews/migrates keys or consumes quota/counts. Success is 204 with no body/Content-Type, Redis-derived Date, private/no-store and provider no-store. RateLimit uses `"applause-day";r=<0..200>;t=<1..86400>` and optional `"applause-character-day";id=<id>;r=<0..80>;t=<same reset>`. These are admission hints, not hard per-batch clipping. POST success and quota 429 carry all requested quota dimensions; short source 429 need not. Quota 429 Retry-After uses the same midnight; no RateLimit-Policy/pk/identifier/quota JSON.

Anonymous GET/HEAD weekly/full ranking endpoints return permanent character IDs and aggregate counts, with equal HEAD validation/cache/limits and no body. Weekly no longer carries featured Top or the retired JSON header; Gallery SSR resolves featured by version. Public `/applause-character-registry.json` is a Data projection of Content's permanent character identities, restricted by Applause eligibility, and rejects duplicate names/IDs; retired identities remain internal.

The single counts Hash is `applause:v2:{environment}:counts`, with d/w/m/y/t character fields and existing global limiter fields. Source/account keys retain namespaces. Account Envelope v2 stores named dayBucket/accountAppliedDelta/characterAppliedDeltas; strict bounds and character sum≤account are enforced. Historical tuple v1 decodes read-only and migrates only during successful POST. Old fingerprint-day keys naturally expire without scan/delete. A reader-only migration cannot make old binaries accept new v2; after writes begin, rollback must retain v2 support or stop writes and roll forward. Existing old deployment URLs retaining Redis credentials remain an accepted legacy write exposure.

## Abuse, cache, and privacy

Cloudflare and historical Vercel use the same Applause ranking snapshot cache
policy: environment/registry/period-scoped keys, schema validation, and the 15 s
authority window with 4 s delivery headroom and period-boundary caps. Wiki binds
Cloudflare storage through `@daoyuan/cache/cloudflare`, shared with Workshop
download rankings. Storage uses the Cache API in the current data center;
cache failures and invalid/stale entries fall through to Redis. Background writes
retain the original snapshot timestamp, so cache hits never extend its freshness.

Known source limits: 24 requests/10 s, 300 delta/10 s, 3,000 delta/10 min, 20,000 delta/day; unknown source 12/200/1,000/5,000. Global cost breaker returns 503. Redis deadline is 2 s, failure circuit 30 s with recovery probe. Warm POST uses one EVALSHA REST call; only NOSCRIPT adds EVAL. Quota denial always returns fresh complete involved dimensions rather than cached account/character denial.

WAF uses approved Cloudflare network fingerprint rules and emergency stop; JA4 requires actual entitlement/independent review and is never account identity. Origin/host/Sec-Fetch-Site validation has no CORS; allowed-origin migration list is explicit, not arbitrary host wildcard.

Bind client quota to random Auth sessionKey and clear on login/logout/account change/reset. Broadcast only touched character IDs/remaining/reset hints, never account identifiers, sessionKey, events, pending, IP, or full inventory. Hints cannot hard-disable an unverified first click. Rankings/counts are not broadcast; no SSE/WebSocket/polling. Weekly is reused within a week, refreshed by explicit sorting/visible week change; hidden week change waits for visibility. Full rankings load once per opening and update weekly authority.

No success-event logs, user/character/delta/body/query/credential logs, or new event replica. Sample 429 without identity; 503 uses finite deduplicated classification. Provider network metadata remains subject to provider policy. Test quota overshoot/corruption, whole-batch atomicity, lazy migration, account/environment isolation, lifecycle cancellation, authentication, real embedded Storage Access, and accessible responsive/reduced-motion feedback.
