# Discord authentication and character applause operations

Implementation contracts belong to the
[Discord authentication specification](../architecture/discord-auth-spec.md) and
[applause specification](../architecture/applause-counter-spec.md). This runbook
contains configuration names and operational steps, without credential values.
Auth and Applause own their complete implementations, repositories, lifecycle and
behavior tests. Wiki hosts the configured routes and binds environment/Redis/Auth/
cache/Cron resources; Scripts assembles configured Widget releases. The
[capability target](../architecture/capability-package-boundaries.md) does not alter
these commands, deployed authorities, keyspaces or rollout requirements.

## Runtime configuration

```text
DAOYUAN_ENVIRONMENT=development | preview | production
KV_REST_API_URL=<Redis REST URL>
KV_REST_API_TOKEN=<Redis REST token>
CONSUMER_SUBJECT_HMAC_SECRET=<standard Base64; at least 32 decoded bytes>
DAOYUAN_AUTH_SESSION_SECRET=<standard Base64; exactly 32 decoded bytes>
DAOYUAN_AUTH_ORIGIN=<exact environment origin>
DAOYUAN_DISCORD_CLIENT_ID=<Discord application client ID>
DAOYUAN_DISCORD_CLIENT_SECRET=<Discord application secret>
APPLAUSE_CRON_TOKEN=<random internal revalidation credential>
```

Historical Vercel uses `VERCEL_ENV`. Wiki and Workshop must use the same Redis
authority and consumer subject secret for a given environment. For this release,
stage the existing `APPLAUSE_IP_HMAC_SECRET` bytes under the new name; do not
rotate the value or rederive account identities. Isolate namespaces and secrets
across Production, Preview and Development. Production uses its
own Discord Application; Preview/Development share a nonproduction Application.
Callbacks derive only from `DAOYUAN_AUTH_ORIGIN`, without query parameters.
Register the exact scheme/host/port/path, with no wildcard. Request only `identify`,
never guild-list permissions. Store credentials only in owning provider settings
or untracked local environment files and test every changed target environment.

The checked-in Wiki Wrangler configuration schedules `1 16 * * 1`: Monday
16:01 UTC (Tuesday 00:01 Asia/Shanghai), in both Preview and Production. This
describes repository configuration, not a readback of deployed Cron triggers.
`scheduled()` sends `x-applause-cron-token` to
`POST /api/cron/applause-revalidate`; only after validation does the route invalidate
all Gallery version pages and ranking layouts. Missing token fails closed
(skip/log and `403`) without affecting public pages. Historical Vercel has no Cron
and relies on page revalidation, which is now one year for Gallery and rankings.

Use `preview.daoyuan.mayuworld.com` for Preview OAuth. Cloudflare has no Vercel
Deployment Protection; never put automation bypass tokens in OAuth URLs. Remove
the unused historical `VERCEL_AUTOMATION_BYPASS_SECRET` from Vercel Preview.
The auth origin must match callback and public DPoP origin; never derive it from
Host, forwarded headers or rewritten internal URLs. Keep `.env*.local` untracked.
Do not expose secrets, tokens, cookies, OAuth code/state or Discord IDs in commands,
logs, screenshots, artifacts or documents. Missing auth/account secrets fail
closed for login/quota/POST while public reads remain available; missing Redis
makes rankings return the existing `503` storage failure.

## Local smoke checks

Reuse a matching Wiki listener at 3000 identified by `X-Daoyuan-Zone`; otherwise:

```bash
pnpm -s daoyuan dev start --zone wiki
```

Use `http://127.0.0.1:3000` consistently for OAuth. Mixing `localhost` changes the
cookie/origin/state context.

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -I http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings
curl -I http://127.0.0.1:3000/api/v1/characters/applause/rankings
curl -i http://127.0.0.1:3000/api/auth/session
curl -i http://127.0.0.1:3000/api/v1/characters/applause/quota
curl -I http://127.0.0.1:3000/api/v1/characters/applause/quota
curl -i 'http://127.0.0.1:3000/api/v1/characters/applause/quota?characterId=1'
curl -i http://127.0.0.1:3000/api/v1/characters/applause \
  -H 'Content-Type: application/json' \
  -H 'Origin: http://127.0.0.1:3000' \
  -d '{"schemaVersion":2,"data":{"increments":[{"characterId":1,"delta":1}]}}'
```

Anonymous session returns `200`, `authenticated:false`, `private, no-store`.
Anonymous quota GET/HEAD and POST return `401 UNAUTHORIZED`, with unchanged
counts and no quota `RateLimit`. A POST without Origin returns `403 FORBIDDEN`
even with a session, before body/Redis access. Use real browser OAuth and Network
inspection for authenticated paths, or dedicated server-side fixture sessions;
do not fabricate/print real cookies in a shell.

## Authenticated contracts

Session reads return `authenticated:true`, profile, random `sessionKey` and fixed
expiry without extending the cookie. Discord IDs, guilds and OAuth tokens must
not appear in body, headers, URLs or BroadcastChannel. Logout clears primary and
current top-level-partition embed sessions; it does not revoke Discord authorization.

Quota GET/HEAD returns empty `204`, no Content-Type and:

```text
Date: <valid HTTP date>
Cache-Control: private, no-store
RateLimit: "applause-day";r=<0..200>;t=<1..86400>
```

Scoped `?characterId=<active id>` adds:

```text
RateLimit: "applause-day";r=<0..200>;t=<1..86400>, "applause-character-day";id=<characterId>;r=<0..80>;t=<1..86400>
```

The provider strips its CDN cache-control header before browser delivery. Quota
never hits CDN/Runtime Cache, creates/renews/migrates no account-day key, and
`Date + t` is within `1s` of the next Asia/Shanghai midnight. The remaining values
are successful increments before soft admission thresholds (account 200,
character 80), not request counts or hard caps; successful overshoot leaves `r=0`.
Scoped requests require exactly one valid character ID; duplicates, empty/unknown
IDs and other queries are `400`. Do not emit a misleading hard `RateLimit-Policy`
or account identifier.

Successful POST returns `200` with account and all requested character policies.
Account/character `429` includes `Retry-After` and distinguishing policies with
one reset time. Source `429`, `401/403/503` and WAF responses need not include them.
POST uses a v2 `{ "schemaVersion": 2, "data": ... }` envelope with hard total
request increment limit 100 and the existing five aggregate count fields.
Readers retain legacy flat v1 during migration; new requests, responses and
Runtime Cache values emit only v2. Ordinary short presses batch across characters
at `1s` idle / `3s` maximum. Continuous presses and quota fallback stay single-
character and flush on minimum remaining quota, release/cancel/stop or page
lifecycle. Scoped-quota failure admits at most one batch of 80. Expired sessions
produce `401`: roll back unconfirmed state, show expiry feedback and never retry.

## Browser acceptance

Main-site acceptance covers public anonymous browsing, settings Dialog without
URL changes, desktop popup/mobile current-tab and popup-blocked fallback,
inline cancellation, account/profile/quota presentation, successful lightweight
Dialog closure without replay, persistent full settings, and logout preserving
public content.

Applause acceptance covers:

- Anonymous first click remains busy without incrementing counts, then shows login.
- Primary pointer/first nonrepeat Space or Enter lazily prefetches account and
  character quota. Release within 399ms adds one; 400ms starts continuous applause
  with the first increment immediately, then 25/second up to minimum remaining.
- Movement/scroll before recognition, key repeat, trailing click, pointer drift,
  blur, hidden and pagehide never duplicate or add background increments.
- Pending quota holds the first network batch. Failed scoped quota admits only
  one single-character batch of at most 80, then waits for POST policies.
- One page session reuses account GET; each touched character gets at most one
  scoped GET. Account switches clear old quota/pending/hold/exhausted state.
- `401` rolls back current/pending hold state without retry. Exhausted controls
  can still show the dual-ring quota view, closed by outside click/Escape.
- Outer gold represents account, inner jade represents character; the center uses
  the smaller remainder and its color (inner wins ties). Midnight resets quota,
  not aggregate character counts.

Network acceptance for `/rankings/weekly` and `/rankings`:

- Weekly loads once when a page-session snapshot is absent, with no 11s/15s polling.
  Same-week visibility changes, modal open/close and existing snapshots do not
  trigger age-only refreshes.
- Explicit transitions from legacy/random to weekly popularity read once;
  concurrent triggers singleflight. A hidden warm iframe can read once; activation
  reuses it and does not poll.
- Crossing Monday 00:00 Asia/Shanghai reads once on an active mounted surface,
  or once after a hidden page becomes visible.
- Full rankings read on each closed→open statistics transition, with no polling
  while open and no overlapping request on rapid reopen. Full success updates
  counts/ranks while preserving the existing same-week featured Top; exact `200`
  POST reconciles character, weekly and already-loaded full snapshots.
- Failed reads retry only on the next owning mount/explicit sort/statistics open.

These client rules preserve server caching. The `15s` authority propagation budget
is not a browser refresh interval.

Real SillyTavern (`127.0.0.1:8000`) or fixture acceptance verifies storage-access
sandbox/allow tokens, lazy gestures, exact-once continuation with existing access,
second explicit login when unauthenticated, exact origin/source single-use grant,
Partitioned HttpOnly cookie, blocked popup preserving the host, and rejection of
spoofed/null origin or repeated grants. Embeds have no settings/logout; lore has
no applause. Older WebViews/file/opener-loss remain best effort without weaker
postMessage/CORS. The separate Tauri capability relay has its owning auth contract.

## Redis provider and cleanup

Default tests do not use external Redis. With authorization for a temporary
Development namespace:

```bash
pnpm test:redis:provider
```

Use a random exact prefix and clean only created keys. Verify readonly bare/scoped
quota; account 190+20→210 and 199+100→299; old persisted 300..399 compatibility;
character 70+20→90 and 79+100→179; rejection at 80; and zero partial writes for
mixed batches. Legacy `[1, dayBucket, total]` survives quota reads and migrates
atomically only on successful POST. Validate envelope totals/per-character values,
entry counts and aggregate consistency; wrong types, unknown schemas or corrupt
values fail closed without partial writes. The counts hash and account key share one Lua transaction. Cover the applied
minute budget, `NOSCRIPT → EVAL` and warm `EVALSHA`, and Redis TIME quota
rollover and reset. Verify denied batches change neither key. Never `SCRIPT FLUSH`, touch other namespaces or log
real identifiers.

```text
applause:v2:development:counts
applause:v2:development:rl:account-day:v1:*
daoyuan:auth:development:embed-grant:v1:*
```

Old fingerprint-day keys expire naturally. Before authorized cleanup: exact
HGETALL/backup counts, SCAN each exact temporary pattern, review the list, then
UNLINK/DEL only exact keys. Never delete broad `applause:*`/`daoyuan:auth:*`.
Quota reset deletes the exact HMAC account-day key, whose envelope holds both
account and character quotas. This is disposable Development work; Preview and
Production require separate authorization. Counts have no event ledger, so public
aggregates cannot identify/revoke one account's historical applause. The
`applause:v2:{environment}:rl:global` retirement sentinel is a compatibility fence,
not cleanup data: retain it while any old deployment has Redis write credentials.

## Cache correction

Normal Cloudflare reads Upstash and uses short CDN caching without routine purge.
After manual count correction, wait at most `15s` and explicitly refresh weekly/
full unless incorrect values must stop immediately. Exact legal tags are
`applause-rankings:v2:preview` and `applause-rankings:v2:production`; Cache-Tag has
no glob support. No `daoyuan` command purges caches yet (`cache purge` is
Planned), so this exact call is the one documented direct provider API use. With
separate target authorization and a zone-scoped purge token, run only the target
command:

```bash
curl --silent --show-error --fail-with-body --request POST \
  "https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/purge_cache" \
  --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  --header "Content-Type: application/json" \
  --data '{"tags":["applause-rankings:v2:preview"]}'
curl --silent --show-error --fail-with-body --request POST \
  "https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/purge_cache" \
  --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  --header "Content-Type: application/json" \
  --data '{"tags":["applause-rankings:v2:production"]}'
```

Decode `success = true`, then read back weekly/full. See the
[Wiki runtime](../architecture/wiki-cloudflare-runtime.md). Historical Vercel
normal invalidation and emergency deletion use, respectively:

```bash
vercel cache invalidate --tag applause-rankings:v2:preview
vercel cache invalidate --tag applause-rankings:v2:production
vercel cache dangerously-delete --tag applause-rankings:v2:preview --yes
vercel cache dangerously-delete --tag applause-rankings:v2:production --yes
```

Run one target command only. Purges can stampede and are reserved for manual
migration/emergency correction. Local Development waits 15s or restarts
`pnpm -s daoyuan dev start --zone wiki`; remote development no-op tags are not
evidence. Clients do not auto-refresh when the window expires: explicitly
reload, re-enable popularity sorting or reopen statistics.

## WAF and release

The Wiki Worker binding limits Applause POST to 24 requests per 10 seconds
and quota/ranking reads to 60 per 10 seconds per client address and location.
WAF owns method filtering and emergency stops. Verify the Worker binding in
the deployed target before removing any old rate rules by exact ref. See the
[shared site quota rollout](../decisions/2026-11-11-unify-request-rate-limiting.md#rollout-and-deletion)
for the joint Wiki/Workshop cutover and the old Redis writer fence.

```bash
CLOUDFLARE_ZONE_ID=<zone-id> pnpm -s daoyuan waf plan --ruleset applause --check
CLOUDFLARE_ZONE_ID=<zone-id> pnpm -s daoyuan waf apply --ruleset applause --apply
```

The first command is a read-only plan that fails on drift; the second is the
remote write. Both also accept `--zone-id <id>`. Cloudflare owns rules by stable
ref and reads back after apply.

The CLI covers Cloudflare only; the Vercel firewall synchronization was retired.

An applause emergency stop command is Planned (`daoyuan waf emergency` accepts only
`--ruleset artifact`). There is no documented fallback: agents stop and ask the
user. For rule changes through `waf apply`, obtain authorization for each remote
stage; verify identities/state/paths and unrelated config, then require a zero-drift plan.

Before release, complete local docs/code/behavior/type/lint, the Cloudflare build
and browser matrix; opt-in temporary Redis provider checks; verify rollback
compatibility; read active WAF and separately authorize apply if needed. Append
Vercel build/artifact verification only when `DAOYUAN_VERIFY_VERCEL=true` or the
task explicitly targets Vercel. Explicit Vercel commands always run. Historical
Vercel Wiki builds require nonempty `NEXT_PUBLIC_ASSET_CDN_BASE_URL`, without fallback from
Cloudflare `DAOYUAN_ASSET_ORIGIN`. Release only to the selected environment,
following its checked-in branch topology (`dev-cf` for Preview, `main-cf` for
Production). Verify callback/cookies/namespaces/real embed/v1 lazy migration/WAF
for the relevant target. Do not expose new endpoints before WAF or treat
local/Preview results as Production acceptance.

## Rollback limits

Application rollback cannot undo aggregate applause. Current readers preserve
v1; readonly quota never migrates and successful POST does. Old binaries cannot
read v2 and return `503`: after any migrated account, roll forward with compatible
readers, using emergency stop if necessary. The original account-day key's `v1`
denotes derivation, not value schema; do not create parallel quota keys.
Retired source keys expire naturally. Old deployments holding Redis write
credentials can bypass the new admission; fence them before switching the
budget layout or removing the retirement sentinel. Keep v1 account readers
until the Beijing-day TTL drains after the last old writer was fenced.
Emergency stop blocks traffic before draining in-flight requests; deleting keys
is not a substitute. Discord/Storage Access failures preserve public pages/rankings;
auth and writes fail closed without automatic retries.
