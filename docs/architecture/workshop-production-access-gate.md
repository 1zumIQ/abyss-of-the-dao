# Workshop Preview and Production Access

This temporary admission policy is independent of Discord authentication, profile/RBAC/status/ownership, DPoP, Registry and artifact authorization. The historic filename/key are compatibility identifiers. [Registry API caching](../compose/spec/workshop-registry-api-cache.md) owns exact public classification/cache policy.

## 0. Current control-plane evidence

Read-only Workers settings and Flagship GET on 2026-09-11 confirmed production Worker daoyuan-workshop environment production, WORKSHOP_ACCESS_FLAGS app `8e5d3f69-8436-4373-8fe5-d87c714ee576`, and workshop-production-access enabled with default on=true/off=false and no targeting rules. Flag updated_at was `2026-08-29T12:59:03.177Z`. Preview/Production checked-in configuration shares the app; live Preview binding and affected-user browser/Worker evaluation were not independently verified. This dated observation is not permanent configuration or proof of historical settings.

At that observation every verified Discord account passed flag admission. OAuth requests identify only, never guild membership/roles. Code retains session/flag checks and false error fallback; access does not replace RBAC. Diagnose actual target deployment/binding/flag/evaluation before assuming a denied user needs a test list or Discord role.

## 1. Environment and provider policy

Zone enabled must equal true before Auth/flags/provider I/O, otherwise all business paths return 404. Unset/development environment immediately admits without session/flag I/O; preview/production requires verified Cookie subject plus flag. Other nonempty environment values fail closed. Build conditionals select exactly one adapter, with no fallback/dual-write/general entitlement framework.

WorkshopAccessFlagProvider.evaluate receives verified raw Discord ID and explicitly supplied environment. Fixed key is workshop-production-access. Cloudflare WORKSHOP_ACCESS_FLAGS Flagship evaluates boolean with false fallback and userId; any details.errorCode throws unavailable, not denied. Named environments explicitly bind the app. Removed access KV was empty, with no reader/migration/dual-write; remote namespace deletion is separate work.

Historical Vercel adapter requires trimmed nonempty FLAGS, user.id only, sanitized Request without Cookie/query/header/override, no defaultValue and reportValue=false. Cloudflare observation does not establish Vercel control-plane state. Artifacts exclude the other provider runtime.

Raw ID can exist only in current verified server evaluation and controlled provider targeting. Never Git/env/HTML/RSC/client DTO/URL/broadcast/log/analytics/PostgreSQL/Redis/KV/artifact/fixture/error. Primary verified Cookie wins; embed fallback only if primary absent/invalid. DPoP cannot provide raw identity or WorkshopActor and cannot authorize protected high-risk routes.

## 2. State and HTTP behavior

| Preview/Production result | Page | User API |
| --- | --- | --- |
| no valid session | preparing | 401 |
| flag false | denied | 403 |
| flag true | normal route | existing authorization |
| environment/session/provider failure | preparing | 503 with Retry-After 60 |

Rewrites preserve browser URL and normal shell/settings. Exact embed gates reuse EmbedModalBridge ready/route-change and existing Auth facade; unauthenticated/denied permits login/account switch then refresh original URL, unavailable permits honest retry rather than login suggestion. No new message/Auth protocol. Denied responses are private/no-store, provider-CDN no-store, zone header and noindex/nofollow/noarchive. Never leak provider details/target/identity. Policy results are not passed as trusted internal headers; handlers verify their own principal.

## 3. Exact public route classification

After zone check, anonymous GET/HEAD applies to directory/package/release/publisher pages, exact configurations shell, exact entry embed and opening-presets shell, and explicit Registry list/history/details/README/raw/entries/assets/relations/publisher/targets/download-statistics APIs. Shells use shared one-year ISR and load personal/Tavern state in browser, not SSR. Unknown suffixes/methods/subpaths retain policy by default; never bypass all Registry or .md paths.

Exact `/workshop/authoring-guide.md` and `/workshop/mvu-fields.md` GET/HEAD are public-reference-read: original Markdown/no-store, still guarded (Cloudflare run_worker_first) so disabled zone returns 404 rather than misleading HTML gate. Ordinary machine workflow/monitoring/internal maintenance/internal gates/static classes retain their own authentication, not a broad public prefix.

Artifact exact GET/HEAD is registry-artifact-consumer and bypasses temporary user flag only to reach original Cookie/DPoP/current-Registry/replay/subject-limit/download-capability owner. Anonymous/invalid/replay still rejects; neighboring methods/suffixes do not inherit capability. Authorization-header presence alone never bypasses policy.

Exact no-query entry-preview/opening-directory GET/HEAD uses consumer-preview class. Production returns only current available published public projections with credentials omitted and existing Registry cache tags; nonproduction retains unified Cookie/DPoP consumer auth/private-no-store. Denied Cookie cannot use extra DPoP to bypass flag. HEAD verifies authority/content and limits without body; preview creates no Blob URL/download count/actor/write permission. Verify descriptor freshness, current package/release admission, exact RD/entry identity, then freshness again. Old yanked SSR visibility grants no new preview permission.

Current discovery `/workshop-static/registry/v1/current.json` is outside Proxy matcher but its handler checks zone; absent/disabled is uncached 404, failure uncached 503, success 60-second CDN/browser revalidation with strong ETag/no-transform. Reintroducing it into middleware would veto its cache. Public R2/private signed URLs/Wiki OAuth are independently owned.

## 4. Operation and retirement

Flag evaluation is per new protected request; no application user-boolean cache. Provider propagation is not synchronous kill-switch; emergency stopping uses zone/WAF. Admission only reaches existing profile/status/role/ownership/CAS/audit; false changes no roles/profile. Binding is a resource, not secret.

Verify actual Next/vinext matchers, disabled-zone no-I/O behavior, environment/session/false/true/provider-error matrix, artifact Cookie/DPoP/replay behavior, exact public cache policy, strict target privacy and provider-exclusive bundles. Main-site synthetic checks are distinct from read-only control-plane snapshots.

The gate remains implemented after public launch/full-on flag. Retirement requires an explicit route-login/indexing decision and cohesive code/control-plane cleanup, without moving/deleting Workshop identity, roles, Registry/R2/database facts.
