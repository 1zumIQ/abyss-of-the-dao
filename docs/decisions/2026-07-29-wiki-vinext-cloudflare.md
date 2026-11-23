# ADR: Adopt vinext and Cloudflare Workers for Wiki

> Status: Accepted. Date: 2026-07-29.
>
> Amendment: The no-Git-deployment decision in section 16 and manual UUID promotion as the sole release entry in section 17 are superseded by [Workers Builds/GitHub](./2026-08-01-cloudflare-workers-builds-github.md). Other runtime/data/route/provider boundaries remain.
>
> Domain completion (2026-08-06): Preview/Production public origins are `https://preview.daoyuan.mayuworld.com` and `https://daoyuan.mayuworld.com`; intermediate `cf.` domains were removed.
>
> [Migration specification](../architecture/wiki-vinext-cloudflare-migration-spec.md) · [target runtime](../architecture/wiki-cloudflare-runtime.md).

## Context

Wiki was the Next.js 16 App Router default Multi-Zone Vercel entry, owning pages, handlers, Auth authority, Sharing, Applause, Markdown/metadata/OG and rewrites to Workshop/Scripts. Platform dependencies included Runtime Cache, Analytics, Speed Insights, Vercel configuration, and Upstash for short-lived auth/sharing/DPoP/applause/quota/limits. Neon belongs to Workshop and is not a replacement target.

The user selected vinext/Workers and Cloudflare platform capabilities while retaining Upstash for v1 to avoid a simultaneous state migration. Native Cloudflare state remains a later goal. Origins become environment configuration. vinext implements the public Next API surface rather than consuming `next build`; active development requires real compatibility evidence, not a feature-matrix assumption.

## Considered options

### 1. Retain Next.js and Vercel

Rejected: does not meet the selected platform target.

### 2. Retain Next.js and deploy through OpenNext

Not the target: a more mature risk/fallback comparison, but not vinext/Vite.

### 3. Use vinext with Node/Nitro

Rejected: requires separate hosting and loses its fullest native Workers integration.

### 4. Use vinext with Cloudflare Workers

Accepted: Wiki's vinext/Vite artifact runs in its own Worker, with bindings/adapters for platform capabilities.

## Decision

### 1. Migrate the Wiki delivery unit only

`apps/wiki` delivers Wiki-owned routes. Workshop/Scripts remain independent and are not imported/bundled into it. Later explicitly recorded proxy amendments apply below.

### 2. Preserve public framework contracts

Keep App Router files/public APIs, Server Components/Actions, routes, modal/history/Auth/cache/DOM/CSS. vinext changes implementation/build, not the product into an SPA or weakened contracts.

### 3. Confine platform dependencies to Wiki composition

Business entries remain separate from platform initialization. Under the [capability-package target](../architecture/capability-package-boundaries.md), complete capability implementations, repositories and relevant provider adapters live behind explicit runtime entries; pure/browser entries do not inherit their server closure. Wiki supplies configured bindings/context, origins, credentials, platform response/cache wiring and final composition. The original blanket package ban on provider-specific implementation no longer determines ownership; no package imports App source or discovers App environment implicitly.

### 4. Retain Upstash in v1 and defer native state

Applause Lua atomically decides quota/source-global limits/multiperiod counts; Auth owns attempts/one-time grants/replay/limits; Sharing uses concurrent `SET NX EX`. Retain REST provider, keyspace/Lua/TTL/schema/readiness contracts. A later ADR may replace representation but must reprove atomic decisions, single consumption, TTL, versions/history, fail-closed behavior, and HTTP semantics. KV cannot directly replace transactional read-modify-write state.

### 5. Retain Neon

Neon retains PostgreSQL/lineage/Workshop ownership. Wiki currently has no Neon dependency and adds no database secret/connection/Hyperdrive.

### 6. Authorize external writes separately

Local edits/tests/dry-run configuration are in scope. Resource creation, Text/JSON variable writes, deployments, DNS/routes, Redis copies, and Production cutover require separate authorization.

### 7. Keep the temporary Vercel line unchanged

During the historical parallel stage, existing Vercel and separately added Cloudflare coexisted. `dev-cf` did not trigger Vercel Git/CLI deployment or alter its environments/domains/canonical/redirect/code. Same-revision Next/vinext comparisons are local builds, not deployment authority; Vercel retirement needs its own decision.

While Vercel remains an online authority, `DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel|cloudflare` explicitly selects the whole build closure. Vercel selects Next/rewrite/asset/cache/analytics; Cloudflare selects vinext/zone-404/its own adapters. Missing/invalid selection fails closed; never enable both in one artifact.

### 8. Share existing per-environment Upstash

Cloudflare Preview/Production use corresponding Vercel Preview/Production databases and namespaces; development stays isolated without remote fallback. No Cloudflare-specific copies, dual writes, or synchronization. REST URL/token are Workers Text variables. The shared authority provides common state, but does not permit indefinitely incompatible writers. Launch must prove key/Lua/TTL/schema compatibility with the live writer.

### 9. Use Upstash materialization and platform CDN caching

Replace Runtime Cache with same-environment Upstash weekly/full materialized snapshots, retaining versioned codecs/key fingerprints/best-effort reads-writes/instance single-flight/natural boundaries/15-second propagation. Cache only rebuildable public GET/HEAD at CDN, with at most 11 remaining shared seconds and four seconds for misses/requests.

Build-selected response adapters emit Vercel headers/tags or `Cloudflare-CDN-Cache-Control`/`Cache-Tag`, never both or mislabeled capabilities. Preserve browser cache/origin-age/CDN-Age semantics. Add no KV/D1/DO/Cache API materialization for this short-lived cache. Writes do not purge rankings; TTL/period/fingerprint/deployment identity invalidate. Tags support manual operations only, without an API token in business requests.

### 10. Use Cloudflare Web Analytics only in its artifact

Exclude Vercel Analytics/Speed Insights and `modal_open_sampled` from Cloudflare. Use Web Analytics for pageviews, SPA navigation, and Core Web Vitals, with no ingestion endpoint/Analytics Engine/second dataset. Vercel retains existing analytics until separately retired. Modal soft navigation may count as ordinary SPA views without URL/history changes. Never record query/body/Discord ID/Cookie/HMAC identifier/Auth/DPoP material/stable personal identifiers.

### 11. Wiki does not connect to Neon

The graph places Neon/Drizzle/database configuration only in Workshop. Wiki adds no secret/driver/Hyperdrive/proxy, preserving database ownership.

### 12. Custom Domains and configured origins

Final Preview/Production domains are `preview.daoyuan.mayuworld.com`/`daoyuan.mayuworld.com`, bound to independent `daoyuan-wiki-preview` (`env.preview`) and `daoyuan-wiki` (top-level) Workers. They are not traffic splits and keep separate domains/bindings/vars/history.

Zod-decode canonical/CDN/assets/deployment origins in composition; require bare absolute HTTPS with no credentials/path/query/fragment and reject missing/invalid/cross-environment values. Pass public values from that schema or validated build variables. Never infer from host/Vercel vars/default domain. Environment configuration covers Daoyuan deployment origins only; audited fixed third-party OAuth/protocol endpoints remain constants, and synthetic `.invalid`/`.example` parsing bases retain no-network semantics.

### 13. Keep Workshop and Scripts outside the Wiki source graph

The initial Cloudflare-only-Wiki decision returned `404` for Workshop/Scripts route families, with no upstream/proxy/redirect/binding/readiness dependency.

The 2026-07-30 amendment allows an optional anonymous Scripts proxy: only exact `DAOYUAN_SCRIPTS_ZONE_ENABLED=true` plus valid bare `SCRIPTS_ZONE_ORIGIN` enables GET/HEAD of `/scripts/**` and `/scripts-static/**`; forward no body. Other methods and disabled/missing/invalid configuration fail closed `404`. Scripts remains Vercel-only under this decision. `/workshop/**` and `/workshop-static/**` remain `404` in this Wiki migration stage. Later Workshop routing has its own ADR.

The 2026-11-22 amendment limits that proxy to loopback HTTP origins, matching the Workshop's loopback-only composition. The deployed Scripts upstreams were gone: the Production hostname had no DNS record and the Preview one answered Vercel `DEPLOYMENT_NOT_FOUND`, so every main-origin Scripts path returned 530 or a cached upstream 404. No published loader, controller, term index or release manifest references main-origin Scripts paths; they load from the Scripts CDN. Deployed Wikis now answer `/scripts/**` and `/scripts-static/**` with the fail-closed `404`, and the Wiki deployment input no longer accepts the Scripts variables.

### 14. Keep legacy migration inactive and preserve Vercel deployment

During the initial intermediate-domain stage, new `preview.cf`/`cf` domains did not take over/redirect existing domains. Final domains were subsequently amended as recorded above. Legacy origins were empty; do not activate cross-site preference/session/Cookie migration or alter Vercel canonical configuration implicitly.

Retain `/migrate`, preference codecs, `DomainMigrationBanner`, and `NEXT_PUBLIC_LEGACY_ORIGINS` for other branches/uses; an inactive feature is not deletion authority. Branch-local Vercel configuration removal cannot imply remote Vercel mutation. `dev-cf` is not a Vercel deployment branch.

### 15. Use Wrangler-only infrastructure declarations

`apps/wiki/wrangler.jsonc` owns Worker/domains/bindings and Wiki `run-wrangler.ts` owns plaintext variable/release schema, together one repository authority. No Terraform/Pulumi/second declarations. Explicit domain hosts are deployment facts, not runtime fallbacks. Repeat noninherited environment shapes explicitly and validate alignment. Credential/HMAC/key values never enter configuration/Git.

### 16. Prohibit automatic Git deployments in the original v1

Historical, now superseded: Workers Builds/Git integration stayed disconnected/disabled; push/PR/CI/build/check created local results only. Version upload/deploy/promotion/rollback/variables/domains required explicit uncached Wrangler commands outside build/install plus separate authorization. Follow the superseding Workers Builds ADR for current Git behavior.

### 17. Use single-version 100% deployment

Original manual flow uploaded with `wrangler versions upload --strict`, smoke-tested the candidate URL, and promoted exact UUID with `wrangler versions deploy <UUID>@100% --yes`. Manual promotion as the only entry is superseded; the single-version/no-gradual/no-affinity boundary remains. Record SHA/tag/message. `wrangler rollback <VERSION_ID>` restores one artifact at 100%; Upstash/vars/routes/triggers/noncode state do not roll back and need compatibility or independent rollback.

### 18. Use neutral environment identity

Decode `DAOYUAN_ENVIRONMENT=development|preview|production` in composition and inject the normalized value into Auth/Applause/Redis/cache. Cloudflare does not read/forge `VERCEL_ENV`; Vercel Workshop/Scripts adapters normalize the real variable. Shared parsers consume domain environment values.

### 19. Reuse Discord applications by environment

Production reuses its Production application; Preview the existing nonproduction application. Keep isolation and old Vercel/local callbacks. The user reported adding configured Preview/Production `/api/auth/discord/callback` URLs on 2026-07-29; this was a user-completed prerequisite, not independently verified by local code. Before release verify a real start/callback/state/session round trip. Derive callback from `DAOYUAN_AUTH_ORIGIN` and fixed path, never untrusted host.

### 20. Use nonsensitive Text/JSON variables

The user explicitly accepted plaintext Workers Text/JSON instead of Secrets/Secrets Store; dashboard/API readers can see those values. Still validate credential/HMAC/key semantics and never print them in logs/errors/artifacts/audit summaries.

During parallel operation, same-environment Discord secret, Upstash URL/token, and `APPLAUSE_IP_HMAC_SECRET` are shared with Vercel; Cloudflare session/readiness secrets are independent. All environments stay isolated; do not inject `BLOB_READ_WRITE_TOKEN`.

Values come from ignored per-environment deploy inputs, not Git/Wrangler config. Explicit tooling Zod-validates exact keys/types/environment/content, creates temporary configuration outside the workspace, uploads Text/JSON values, and deletes it after command completion without printing values. Names/routes/bindings remain Wrangler-owned and variable contracts tooling-owned; no implicit dashboard fallback or second IaC.

### 21. Do not prebuild native state infrastructure

No KV/D1/DO bindings, dual writes, import/cutover commands, target schemas, placeholder adapters, or hooks in v1. Upstash remains state authority; Cache API is limited to rebuildable public responses. A separate later ADR derives native topology from atomic domains, hotspots, TTL, backup, verification, and rollback needs.

## Consequences

### Positive

Wiki uses vinext/Vite and Workers with narrow provider adapters, isolating Vercel dependencies and future platform changes. Neon/Workshop data ownership stays stable.

### Costs and risks

vinext needs exact RSC/Auth/cache/data compatibility evidence. Upstash/Discord remain network/availability/credential dependencies. Plaintext variables widen control-plane exposure. Native state migration must reprove concurrency rather than mechanically translate Lua to KV. Private headers/cache tags/analytics have no guaranteed one-to-one platform equivalent.

## Open subordinate decisions

None within v1. Native state migration is an independent later project.

## Validation

The migration specification owns acceptance: `vinext check`, same-revision Next/vinext differences, production builds, route/header snapshots, provider contracts, and Wiki browser E2E. Security/data-integrity contracts must stay equivalent or become stricter.
