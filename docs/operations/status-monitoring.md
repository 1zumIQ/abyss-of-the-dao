# Production status monitoring

The monitoring design belongs to the
[monitoring-layering ADR](../decisions/2026-07-28-workshop-monitoring-layering.md).
The Better Stack creation entry is
[team t575295](https://uptime.betterstack.com/team/t575295/monitors/new?group_id=0).
English labels describe monitor roles without claiming that remote display names
were renamed.

## Principles and credential

Monitor actual public URLs for anonymous features. `healthz` proves zone routing
and startup without remote I/O. Feature-specific `readyz` checks only hard
read-only dependencies; integrity auditing is separate from browsing availability.
Flags need an authenticated synthetic check. Workflow, Cron and Runtime Cache
are not readiness dependencies. There are no maintenance Monitor/Heartbeat
resources in this design.

Readiness queries and integrity judgments belong to the capability they assess,
together with its repositories and tests. Monitoring owns generic telemetry/probe
mechanisms; Apps bind the configured endpoints, credentials and selected probes.
Health/readiness factories require an explicit environment reader from each App;
Monitoring does not fall back to reading `process.env` or readiness credentials on
its own. Environment classification, Bearer checks, fail-closed behavior and
response/probe semantics remain owned by Monitoring.
App-owned features may own their complete readiness queries, while shared
capabilities retain theirs; neither duplicates another owner's query. Follow the
[capability boundaries](../architecture/capability-package-boundaries.md).
This ownership rule changes no monitor URL,
frequency, status, access policy or remote resource recorded here.

All Production readiness routes share `DAOYUAN_PRODUCTION_READINESS_SECRET`.
Generate canonical Base64URL for 32 random bytes:

```bash
node --input-type=module -e \
  "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('base64url'))"
```

Configure the identical value in Wiki and Workshop Production Workers before
redeploying both and enabling monitors. The existing operational convention uses
Dashboard-visible plaintext Text/JSON `vars`, rather than a Worker Secret.
Despite that provider type, it is a bearer credential: never put it in URLs, queries,
status-page descriptions, logs or client code. Use this request header:

```text
Authorization: Bearer <DAOYUAN_PRODUCTION_READINESS_SECRET value>
```

Better Stack supports custom request headers and expected status codes; see
[request parameters](https://betterstack.com/docs/uptime/request-parameters-headers-and-http-authentication/)
and [monitor API](https://betterstack.com/docs/uptime/api/create-a-new-monitor/).

## HTTP contracts

| Route type | Authentication | Success | Other statuses |
| --- | --- | --- | --- |
| `healthz` | None | Empty `204` | `404` if zone disabled |
| Workshop `healthz/database` | None | `200` with the database's column names, for the [deployment gate](../../apps/workshop/README.md); not a monitor, because each request reads the database | `400` with a query; `403` while Production admission is closed; `404` if zone disabled; `429` over the artifact rate limit; `503` if the database or limiter is unavailable |
| Production `readyz` | Bearer | Empty `204` | `404` for non-Production/invalid secret configuration/disabled zone; `401` unauthorized; `400` invalid request shape; `503` failed probe |

A `404` never says why. When an enabled `readyz` cannot use its configuration,
its Worker warns with the `reason` (`environment_invalid`, `secret_missing` or
`secret_malformed`), at most once per 30 s in an isolate: Workshop
[reports](./observability.md#diagnostic-ownership-at-error-boundaries) it under
`authorize_readiness_request`, the Wiki as `wiki_readiness_misconfigured`. A
disabled zone or a non-Production `readyz` is intended and logs nothing.

`healthz` and `readyz` return:

```text
Cache-Control: no-store
Cloudflare-CDN-Cache-Control: no-store
X-Content-Type-Options: nosniff
X-Daoyuan-Monitor-Component: <internal component ID>
X-Daoyuan-Zone: wiki | workshop
```

A `503` also returns
`Retry-After: 5`. Readiness monitors send `GET` without a query or body. Checked-in
Cloudflare routes dispatch the main domain's `/workshop*` paths directly to the
Workshop Worker, which returns `X-Daoyuan-Zone: workshop` and its
`X-Daoyuan-Monitor-Component: workshop-*` header.
Check the target's actual routing and response headers after deployment.

## Public monitor matrix

Reuse existing monitors and expose each with a matching English role label.
Workshop URLs use the user-facing main domain to cover routing and upstream.

| Role | URL | Expected | Header | Coverage |
| --- | --- | ---: | --- | --- |
| Website and catalog | `https://daoyuan.mayuworld.com/` | `200` | None | Main site routing and public catalog |
| Accounts and login | `https://daoyuan.mayuworld.com/api/auth/session` | `200` | None | Anonymous session/configuration read; not complete Discord OAuth |
| Applause and sharing | `https://daoyuan.mayuworld.com/api/readyz/community` | `204` | Bearer | Applause configuration and Wiki Upstash; excludes Runtime Cache |
| Workshop browsing | `https://daoyuan.mayuworld.com/workshop/api/registry/packages?limit=1` | `200` | None | Routing, Worker, private current pointer, public immutable Index, verified snapshot cache, versioned response; no Neon |
| Workshop authoring | `https://daoyuan.mayuworld.com/workshop/api/readyz/authoring` | `204` | Bearer | Parallel Neon `SELECT 1` and private pointer `HEAD`; reachability, not content integrity |
| Workshop downloads | `https://daoyuan.mayuworld.com/workshop/api/readyz/downloads` | `204` | Bearer | Normal Registry reader, representative private artifact fact, Redis, Auth/HMAC/DPoP/private signer configuration; issues no download capability |
| Widget CDN | `https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/manifest.json` | `200` | None | Mutable Production release pointer; release tooling still verifies each file/cache policy |

Use Expected status code, `GET`, SSL verification and the `history` status-page
widget. Follow redirects only for the root website monitor, which redirects to a
preferred version. Prefer Asia; add other regions only when relevant. Authoring,
downloads and internal Registry Integrity use `1800` seconds, aligned in the same
minute where possible. Browsing, other public monitors and healthz use the Free
account's available `180` seconds. Default timeout is `15` seconds; Downloads
uses `30` seconds, and its Redis deadline remains `10` seconds.

The account's recorded frequency choices are 3/5/10/15/30 minutes. Thirty minutes
is this account's observed maximum, not a permanent API contract; the
[official frequency guide](https://betterstack.com/docs/uptime/check-frequency/)
states Free minimum three minutes and paid minimum 30 seconds. The recorded Neon
idle suspension delay was five minutes. Considering monitors alone, aligned
30-minute checks would allow up to about 83.3% suspended wall time before probe
duration, user traffic or retries. That is not a current estimate for all runtime
activity. Three-minute browsing/healthz do not access Neon. Checked-in Preview
and Production Wrangler configuration has two scheduled triggers:

- `10 */2 * * *` combines bounded asset, publication-cleanup, Script Review
  report cleanup and Registry maintenance at even-hour `:10` UTC.
- `*/10 * * * *` checks expired publication and validation Workflows using Neon
  state and recovers eligible failed executors, and fails Script Review attempts
  whose Workflow run finished unsettled.

The ten-minute recovery reads also affect database idle time. Verify deployed
triggers and database suspension settings before estimating cost; aligning
maintenance with probes does not remove the recovery reads.

See [status-page resources](https://betterstack.com/docs/uptime/api/create-a-new-status-page-resource/)
and [widget types](https://betterstack.com/docs/uptime/working-with-status-pages/widget-types/).

## Internal diagnosis and integrity

| Role | URL | Expected | Header | Target frequency | Component ID |
| --- | --- | ---: | --- | --- | --- |
| Wiki healthz | `https://daoyuan.mayuworld.com/api/healthz` | `204` | None | 3 minutes | `wiki-runtime` |
| Workshop healthz | `https://daoyuan.mayuworld.com/workshop/api/healthz` | `204` | None | 3 minutes | `workshop-runtime` |
| Registry Integrity | `https://daoyuan.mayuworld.com/workshop/api/readyz/registry` | `204` | Bearer | 30 minutes | `workshop-registry` |

These are not public status-page resources. healthz performs no Redis, Neon,
Blob, Flags, Workflow, Cron or Runtime Cache check. Integrity fully verifies Neon
durable state, private pointer, public Index, signature, ETag, length and SHA-256.
It samples the durable head before the private pointer. If publication advances
the pointer, it loads that exact generation's immutable durable record rather
than sampling another latest head. A stable pointer behind the sampled head,
an unfinalized publication and genuine integrity failures remain unhealthy.
There is no probe retry loop. It makes two authenticated `useCache: false` Blob
GETs: the pointer, then its verified descriptor's immutable Index. R2 reads return ETag,
size, content type and body together; no duplicate HEAD or `uploadedAt` check.

Integrity's total budget is 12 seconds, below the monitor's 15 seconds. Do not log
URLs, tokens, headers, signatures, key IDs, provider bodies or exceptions.
A bodyless `304` cannot replace periodic body/hash auditing.

Downloads uses the normal materialized reader rather than Integrity. It selects
the first downloadable release deterministically and reads its matching private
artifact fact from Neon. With no downloadable release, a minimal Neon query is
healthy. This samples the main download path rather than auditing all history.

| Failure | Browsing | Authoring | Downloads | New publication |
| --- | --- | --- | --- | --- |
| Neon unavailable | Available | Unavailable | Unavailable | Blocked |
| Invalid public Index | Unavailable | Available | Unavailable | Blocked |
| DB/Blob generation mismatch | Available with valid signed snapshot | Own dependencies decide | Representative path decides | Blocked |
| Redis unavailable | Available | Available | Unavailable | Unaffected |
| Workshop Worker unavailable | Unavailable | Unavailable | Unavailable | Blocked |

Publication verifies new objects/descriptor/signature before pointer CAS,
confirms the pointer after CAS, then finalizes durable state. It neither calls
HTTP readiness nor re-downloads the newly verified Index. Blob CAS and database
transactions cannot roll back atomically; post-CAS failures use existing retry/
reconciliation instead of promising pointer reversal.

## Download-count failure tracing

Directory count reads use `get_package_counts`; package-detail reads use
`get_package_count`, and the ranking endpoint uses `get_download_rankings`.
Installation uses separate `admit_artifact_download` and `issue_private_artifact`
operations. An installation `limiter` or `file-check` failure is not a count-write
failure; the latter has `phase: counting`. Installation steps report
the shared classification with its `code`: `network_timeout` for a Redis, Registry
object or Blob read deadline, `provider_response` for a non-success object response,
`schema_validation` for undecodable data and `unknown` otherwise.

The count-read path uses the existing safe phase metadata and HTTP reporter:

| Phase | Failed operation |
| --- | --- |
| `runtime_initialization` | Lazy HTTP runtime/configuration construction |
| `registry_read` | Registry runtime creation or an unannotated Registry reader failure |
| `registry_current_read` | Private current pointer request |
| `registry_current_body_read` | Bounded read of that pointer's streamed body |
| `registry_descriptor_verify` | Descriptor decode, trust binding, signature or start-time check |
| `registry_index_read` | Immutable Index request and bounded body read |
| `registry_index_verify` | Original Index bytes, identity and schema verification |
| `download_counts_snapshot` | Redis snapshot request, deadline and response decoding |
| `download_counts_projection` | Current Registry and count snapshot projection |
| `response_projection` | HTTP JSON response encoding and byte budget |

`error.classification` distinguishes fixed known timeout/connection codes,
configuration, schema validation, integrity and provider-response failures.
Unrecognized exceptions retain `unknown` with their failing phase. The Redis SDK
does not expose a reliable HTTP status for every provider error; do not infer
authentication, rate limiting or timeout from provider messages. The `error`
projection contains fixed codes and the failed step's `durationMs`. The record's
`exception` keeps the original provider error as its `cause`; see
[exceptions in Workers Logs](observability.md#exceptions-in-workers-logs).
Existing public HTTP errors and cache policy remain unchanged.

To follow a failure, use the
[investigation sequence](observability.md#investigation-sequence). Response Store
revalidation does not replay `cf-ray`, so its application event may omit
`requestId`; Cloudflare's RPC metadata remains the association point. Include
`ResponseStoreRevalidator.jsrpc` events: a generic response-stage cacheability
error can follow the actual reported 503.

## Migration and remaining work

For a monitoring rollout, verify the implementation, two-hour maintenance Cron
and separate ten-minute Workflow recovery trigger in Preview with authorization;
L1 is public and Production-only readiness remains `404`. Separately authorize
Production, smoke L1/L2/L3, create/reuse the public three-minute API monitor, then
switch the browsing resource. Keep old L3, rename it for internal integrity,
remove it from the status page and lower its frequency to 30 minutes. Do not
create duplicate L3: the old monitor would keep waking Neon every three minutes.
Align the three Neon monitors. Remote changes require their own authorization.

Future access testing needs a dedicated authenticated browser account: log in,
visit `/workshop`, reject preparing/denied redirects, and check stable directory
content. Associate it with browsing or a separate access resource. Its credentials
must not reuse the readiness bearer. Do not create separate monitors/heartbeats
for the two-hour maintenance Cron, its three services or the ten-minute Workflow
recovery trigger. If periodic task heartbeats are added
later, report only after successful completion; use the
[heartbeat contract](https://betterstack.com/docs/uptime/cron-and-heartbeat-monitor/).

## Post-deployment acceptance

```bash
curl --fail-with-body --include https://daoyuan.mayuworld.com/api/healthz
curl --fail-with-body --include https://daoyuan.mayuworld.com/workshop/api/healthz
curl --fail-with-body --include "https://daoyuan.mayuworld.com/workshop/api/registry/packages?limit=1"
curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/api/readyz/community
curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/workshop/api/readyz/registry
curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/workshop/api/readyz/authoring
curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/workshop/api/readyz/downloads
```

Registry returns `200` with the current versioned envelope. Successful readiness
returns empty `204`, the entry-point-appropriate zone/component headers, and both
no-store cache headers. Missing bearer returns `401`; Preview/Development returns
`404`. Smoke browsing, authoring, downloads and integrity once after deployment
before switching monitors; fixed-count performance sampling is unnecessary.
