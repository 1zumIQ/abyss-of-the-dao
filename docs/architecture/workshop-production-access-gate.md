# Workshop Preview and Production Access

Target source owner: `@daoyuan/workshop-governance` owns admission policy, identity/access operations, related persistence and their tests. `@daoyuan/workshop-client` owns the access gate's state views (`@daoyuan/workshop-client/access-gate`) and shared browser Auth/embed integration. App Proxy/page/route adapters apply the package outcomes and bind Flagship/environment configuration; actual platform resources and ingress remain deployment responsibilities. These source boundaries follow the [capability-package specification](./capability-package-boundaries.md) and do not assert implementation or alter the dated control-plane evidence below.

Flagship owns Workshop user admission, including maintenance closure of PostgreSQL-dependent Production HTTP requests. This policy is independent of Discord authentication, profile/RBAC/status/ownership, DPoP, Registry and artifact authorization. The historic filename/key are compatibility identifiers. [Registry API caching](../compose/spec/workshop-registry-api-cache.md) owns exact public classification/cache policy.

## 0. Current control-plane evidence

Read-only Workers settings and Flagship GET on 2026-09-11 confirmed production Worker daoyuan-workshop environment production, WORKSHOP_ACCESS_FLAGS app `8e5d3f69-8436-4373-8fe5-d87c714ee576`, and workshop-production-access enabled with default on=true/off=false and no targeting rules. Flag updated_at was `2026-08-29T12:59:03.177Z`. At that time Preview/Production checked-in configuration shared the app; live Preview binding and affected-user browser/Worker evaluation were not independently verified. This dated observation is not permanent configuration or proof of historical settings.

At that observation every verified Discord account passed flag admission. OAuth requests identify only, never guild membership/roles. Code retains session/flag checks and false error fallback; access does not replace RBAC. Diagnose actual target deployment/binding/flag/evaluation before assuming a denied user needs a test list or Discord role.

Read-only Flagship App/flag listings and Worker settings on 2026-10-26 confirmed
the following current bindings:

| Worker environment | Existing Flagship App | App ID |
| --- | --- | --- |
| Production (`daoyuan-workshop`) | `daoyuan-workshop-production` | `162451b6-2231-48d6-aab1-6e7a9d833586` |
| Preview (`daoyuan-workshop-preview`) | `daoyuan-workshop-preview` | `8e5d3f69-8436-4373-8fe5-d87c714ee576` |

Both Workers bind their respective App as `WORKSHOP_ACCESS_FLAGS`. Each App then
contained only the enabled `workshop-production-access` flag; neither contained
`workshop-editor-scripts`. The [Editor script entry design](../compose/spec/workshop-package-scripts.md#editor-script-entry-availability)
adds that new key to these existing Apps and does not require creating another
App. These dated GET observations do not create the flag or change its value.
Script Review's availability key `workshop-script-review` joins the same Apps in
its [deployment order](../compose/spec/workshop-script-security-review.md#deployment-order-and-rollback):
boolean, default false, evaluated without user context, and off when missing or
unevaluable. It admits analysis and shows the review page's analysis; it is not
user admission.

## 1. Environment and provider policy

Zone enabled must equal true before Auth/flags/provider I/O, otherwise all business paths return 404. Unset/development environment immediately admits without session/flag I/O; preview/production requires verified Cookie subject plus flag. Other nonempty environment values fail closed. Build conditionals select exactly one adapter, with no fallback/dual-write/general entitlement framework.

WorkshopAccessFlagProvider.evaluate receives verified raw Discord ID and explicitly supplied environment. Fixed key is workshop-production-access. Cloudflare WORKSHOP_ACCESS_FLAGS Flagship evaluates boolean with false fallback and userId; any details.errorCode throws unavailable, not denied. Preview and local development retain the existing app ID. Production source config declares an empty `flagship` list and requires `DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID` during authorized preparation/Workers Builds. The ID must differ from Preview; Vite binds it into the artifact and publish checks the selected ID again. The field is build configuration, not a runtime secret/variable. This repo change creates no remote app and changes no deployed binding. Reuse the existing Production App recorded above and retain the historic access flag; feature-specific flags add new keys within the existing environment Apps. See the [Flagship binding contract](https://developers.cloudflare.com/flagship/binding/). Removed access KV was empty, with no reader/migration/dual-write; remote namespace deletion is separate work.

Historical Vercel adapter requires trimmed nonempty FLAGS, user.id only, sanitized Request without Cookie/query/header/override, no defaultValue and reportValue=false. Cloudflare observation does not establish Vercel control-plane state. Artifacts exclude the other provider runtime.

PostgreSQL-dependent artifact/readiness requests and historical Vercel Workflow HTTP callbacks in Production evaluate the same flag with an optional verified Cookie subject; without a verified session they evaluate the default flag without userId. This permits existing DPoP and monitoring-secret authentication after admission and never grants access itself. Authoring/administration and other protected user paths still require a verified Discord session. Preview keeps its existing session and route policy.

Raw ID can exist only in current verified server evaluation and controlled provider targeting. Never Git/env/HTML/RSC/client DTO/URL/broadcast/log/analytics/PostgreSQL/Redis/KV/artifact/fixture/error. Primary verified Cookie wins; embed fallback only if primary absent/invalid. DPoP cannot provide raw identity or WorkshopActor and cannot authorize protected high-risk routes.

## 2. State and HTTP behavior

| Preview/Production result | Page | User API |
| --- | --- | --- |
| no valid session on a protected user route | sign-in page, 401 | 401 |
| flag false | access-paused page, 403 | 403 |
| flag true | normal route | existing authorization |
| environment/session/provider failure | unavailable page, 503 with Retry-After 60 | 503 with Retry-After 60 |

Rewrites preserve the original browser URL and a validated return destination. Standalone sign-in/denied/unavailable pages use an independent minimal layout, avoiding the business shell, notification/history/Tavern providers, and business database access. Typed English/Chinese copy describes the current state and recovery action, without test-list claims or provider details. Sign-in is offered when unauthenticated. Preview denial also retains the existing Discord account-switch recovery action; Production denial and unavailable checks provide manual retry and a home exit. Auth restoration refreshes the original request. Exact embed gates preserve their ready/route-change and opening-directory bridge contracts.

The current Cloudflare/vinext adapter keeps rejected RSC page rewrites on a successful transport status so client refresh and navigation can consume the Flight payload; full HTML documents and APIs retain their actual 401/403/503 status. Both representations remain private/no-store, and the transport distinction grants no authority. Historical Vercel behavior remains governed by its Next runtime and opt-in verification path.

API rejections use the existing v1 `{schemaVersion, data: {code, message}}` error envelope: `AUTHENTICATION_REQUIRED`, `WORKSHOP_ACCESS_DENIED`, or `WORKSHOP_ACCESS_UNAVAILABLE`. These occur before business execution, so an unavailable admission check does not report an uncertain mutation outcome. Existing status-based clients remain supported; no archived body is consumed. Rejections are private/no-store, provider-CDN no-store, zone-tagged and noindex/nofollow/noarchive. Only unavailable checks emit the existing sanitized failure report (`identity/check_workshop_access`, controlled reason); expected denial/unauthenticated results are not incidents. Reports contain no raw targeting subject, request URL/query, Cookie, or provider exception text. Policy results are never forwarded as trusted authority headers.

On admission, Proxy only adds zone and indexing headers. Each route owns its browser and shared-cache policy. Protected pages are dynamic; protected API handlers explicitly prohibit shared caching. The immutable image previews allow private browser reuse, and the signing-key GET/HEAD allow private browser revalidation. A shared `no-store` header on the Proxy pass-through would also overwrite those browser policies in vinext.

## 3. Exact public route classification

After zone check, anonymous GET/HEAD applies to directory/package/release/publisher pages, exact configurations shell, exact entry embed and opening-presets shell, and explicit Registry list/history/details/README/raw/entries/assets/relations/publisher/targets/download-statistics APIs. Shells use shared one-year ISR and load personal/Tavern state in browser, not SSR. Unknown suffixes/methods/subpaths retain policy by default; never bypass all Registry or .md paths.

Exact `/workshop/authoring-guide.md` and `/workshop/mvu-fields.md` GET/HEAD are public-reference-read: original Markdown/no-store, still guarded (Cloudflare run_worker_first) so disabled zone returns 404 rather than misleading HTML gate. Healthz, the exact internal consumer-cache refresh, gate displays, and static resources remain PostgreSQL-free and retain their own applicable authentication. All three readiness probes (authoring/downloads/registry) query PostgreSQL and therefore require Production Flagship admission before their existing monitoring authentication. Historical Vercel Workflow HTTP callbacks also require Production Flagship admission before their original handler authentication. Closed or unavailable admission returns JSON 503 with Retry-After without consuming the signed request body; Preview retains its existing callback delegation. Cloudflare Workflow events are not HTTP callbacks and have no equivalent public HTTP bypass.

Artifact exact GET/HEAD is registry-artifact-consumer. Its private-artifact fact lookup uses PostgreSQL, including HEAD, so Production checks Flagship before reaching the original Cookie/DPoP/current-Registry/replay/subject-limit/download-capability owner. Preview retains the original consumer admission behavior. Anonymous/invalid/replay still rejects; neighboring methods/suffixes do not inherit capability. Authorization-header presence alone never bypasses policy.

Exact no-query entry-preview/opening-directory GET/HEAD uses consumer-preview class. Production returns only current available published public projections with credentials omitted and existing Registry cache tags; nonproduction retains unified Cookie/DPoP consumer auth/private-no-store. The flag check verifies the Cookie once and consumer auth reuses that session. Denied Cookie cannot use extra DPoP to bypass flag. HEAD verifies authority/content and limits without body; preview creates no Blob URL/download count/actor/write permission. Verify descriptor freshness, current package/release admission, exact RD/entry identity, then freshness again. Old yanked SSR visibility grants no new preview permission.

The public-read exemption is based on its complete data path: directory/package/release/publisher pages and Registry list/detail/history/README/raw/entries/assets/relations/targets read R2 materialized pointers and immutable documents, including cold misses. Counts/rankings add Redis only. Entry previews/opening-directory read materialized R2 projections. None falls back to PostgreSQL. The `dymod-keys` GET/HEAD endpoint does query PostgreSQL and remains protected; its OPTIONS preflight does not. A future database dependency must remove the corresponding exemption before delivery.

Current discovery `/workshop-static/registry/v1/current.json` is outside Proxy matcher but its handler checks zone; absent/disabled is uncached 404, failure uncached 503, success 60-second CDN/browser revalidation with strong ETag/no-transform. Reintroducing it into middleware would veto its cache. Public R2/private signed URLs/Wiki OAuth are independently owned.

Preview preserves database/configuration, admission decisions, authentication, cache exemptions, commands, and denied-account switching. The shared rejection UX improvements intentionally change page statuses, structured API errors, copy, and sanitized reporting in both environments; they are not byte-for-byte preservation of the old testing pages.

## 4. Operation and retirement

Flag evaluation is per new protected request; no application user-boolean cache. Provider propagation is not a synchronous database fence. Flagship does not stop Cloudflare Cron, Queue, Workflow events, existing requests, or operator CLIs; their platform suspension/drain and final database credential/connection fencing belong to the migration runbook. A Vercel callback 503 does not acknowledge the request, but delivery attempts have a finite retry budget: drain or pause platform delivery before prolonged maintenance rather than treating rejected HTTP callbacks as a lossless queue pause. There is no second application pause variable or new Cron control. Admission only reaches existing profile/status/role/ownership/CAS/audit; false changes no roles/profile. Binding is a resource, not secret.

Verify actual Next/vinext matchers, disabled-zone no-I/O behavior, environment/session/false/true/provider-error matrix, artifact Cookie/DPoP/replay behavior, exact public cache policy, strict target privacy and provider-exclusive bundles. Main-site synthetic checks are distinct from read-only control-plane snapshots.

The gate supports maintenance admission after public launch/full-on flag. Retirement requires an explicit route-login/indexing decision and cohesive code/control-plane cleanup, without moving/deleting Workshop identity, roles, Registry/R2/database facts.

## 5. Open decisions

Recorded from the 2026-10-20 simplification log when it was removed on
2026-11-13. Each changes externally visible behavior and needs an owner
decision; neither is implemented.

- **Admin gate order.** Workshop administration route families
  (`apps/workshop/src/app/workshop/api/admin/`: `_lib` publisher and
  cleanup handlers, `packages`, `notifications`, `card-manifests`) were
  found on 2026-10-20 to run the zone, primary-session and mutation-boundary
  (Origin) checks in different orders, so a cross-origin unauthenticated
  mutation receives 401 from some families and 404 from others. One shared
  gate would remove the copies; choosing its order changes response codes.
  Boundary-before-session keeps cross-origin probes from learning session
  state.
- **Access-paused reads.** A paused Workshop answers 403
  `WORKSHOP_ACCESS_DENIED` (§2). Mutation clients present it as temporarily
  unavailable (`packages/workshop-client/src/shell/client-http.ts`), but the
  shared read client maps every 403 to `forbidden`
  (`packages/workshop-client/src/data/http.ts`), so an open page whose
  refetch meets the pause shows "no permission" copy without a reload action
  and clears cached data. Aligning reads with mutations changes
  user-visible copy and cache behavior.
