---
feature: modal-static-assets
status: delivered
updated: 2026-08-09
branch: compose/modal-static-assets
commits: dde420027..7efe8702 (implementation, independently reviewed)
---

# Modal Static Assets and Lazy Page Cache

## Report

Delivered the lazy CDN-backed page cache architecture and removed the eager canonical replay subsystem. The reviewed implementation is `dde420027..7efe8702`; an independent reviewer passed spec compliance, correctness, and codebase consistency with no critical or high-severity finding. The review's one medium documentation finding—making the Vinext static-RSC patch an explicit, removable dependency—is resolved in S4 and this report.

### Delivery evidence

- Cloudflare config contains only `vinext({ cache: { cdn: cdnAdapter() } })` for page caching. The final build has no eager prerender phase, `dist/server/prerendered-routes`, `dist/server/vinext-prerender.json`, `dist/client/_daoyuan/prerender`, client `.html`/`.rsc` page bodies, replay materializer/provider, custom Flight request helper, replay Worker branch, replay header rule, replay `run_worker_first` entry, page KV namespace, or cross-version cache.
- The final Cloudflare artifact is 82 MiB total: 16 MiB server and 66 MiB client, with 1,199 client files and 774 fingerprinted modal JSON files. The baseline was 349 MiB total and 3,506 client files; removing 2,307 replay files reduced the client file count by exactly that amount. The immutable modal JSON content hash matches its pathname revision and local Static Assets returns `Cache-Control: public, max-age=31536000, immutable` with `Cf-Cache-Status: HIT`.
- Final Wrangler dry-run reports 1,789 Worker modules / 11,331.04 KiB module size, 1,230 files read from the assets directory, and 11,721.53 KiB raw / 3,158.53 KiB gzip total upload. Raw is about 11.45 MiB and passes the 64 MiB gate; gzip is about 3.08 MiB and passes the paid 10 MiB gate, but is 86.53 KiB above the free 3 MiB gate. The baseline dry-run was 11,755.34 KiB raw / 3,165.23 KiB gzip.
- Final local Wrangler preview proves permanent SSG HTML and context-free RSC use browser revalidation plus one-year `CDN-Cache-Control`, while Gallery/rankings ISR uses `max-age=604800` plus finite SWR. Both carry implicit `Cache-Tag` and native Vinext `Vary`; contextual modal RSC remains `no-store` without adapter policy or tags. Alias and rankings redirects, not-found, dynamic root/Share/Auth, Embed, `_rsc` isolation, the removed namespace's 404, and the scheduled applause invalidation's local 204 completion were also observed. No remote purge or store write occurred.
- Vercel's final Next.js build generated all 9,069 static pages and retained the expected SSG/ISR route table while Share, API, catch-all, and contextual routes remained dynamic. `pnpm install --frozen-lockfile`, focused tests, Wiki typecheck/lint, the affected 41-task check, route-runtime validation, and module boundaries for 3,288 production sources passed. Production Cloudflare HIT/UPDATING behavior and pre-Worker bypass remain explicitly unverified because no deployment was authorized.

### Journey

1. Audited the former eager build and measured that 2,307 replay files carried 272 MiB of duplicated page bodies while most intended static families still rendered dynamically on Cloudflare.
2. Reclassified only audited leaf routes as permanent SSG or finite ISR and removed the complete materialize/replay/Flight subsystem rather than extending it.
3. Preserved true immutable modal assets and made unknown internal asset paths fail closed without introducing a page body store.
4. Found that Vinext beta.5's permanent-static RSC finalizer bypassed the configured CDN adapter, then extended the existing repository patch narrowly for cacheable non-mounted RSC.
5. Verified both platform builds, local HTML/RSC/invalidation contracts, artifact limits, repository checks, and the independently reviewed implementation range.

## [S1] Problem

The delivered fingerprinted modal JSON path remains valid, but the Cloudflare page-delivery workaround that accompanied it no longer is. A full Vinext `prerender: { routes: '*' }` build generated hundreds of MiB of eager canonical HTML/RSC below `dist/server/prerendered-routes`; Wrangler's `no_bundle` upload would include those bodies as Worker modules and exceed Cloudflare's paid 10 MiB gzip limit. The workaround copied canonical character HTML, RSC, and response metadata into `dist/client/_daoyuan/prerender`, deleted the server copies, and replayed them from the Worker through `ASSETS.fetch` with custom Flight negotiation, compatibility headers, `Vary`, and cache policy. The last baseline contained 2,307 replay files (272 MiB) among 3,506 Static Assets and produced a 1,789-module upload of 11,755.34 KiB raw / 3,165.23 KiB gzip.

That workaround only covered 769 canonical character pages. The audited full prerender enumerated 3,090 SSG/ISR candidates but rendered 769 and classified 2,321 (75.1%) as skipped/dynamic; representative Gallery, Fortune, Lore, Embed, rankings, Changelog, and Migrate responses were consequently `no-store` and rendered in the Worker on every request. Vercel's build still emitted over 9,000 prerender entries, so the P0 regression is specific to explicit static classification and page delivery on the Cloudflare/Vinext path.

This amendment removes the eager page-body pipeline instead of extending it. Fingerprinted modal JSON remains a true immutable Static Asset; canonical page HTML/RSC moves to Vinext's native CDN-backed lazy SSG/ISR path.

## [S2] Canonical page delivery contract

Cloudflare configures only `vinext({ cache: { cdn: cdnAdapter() } })`; it does not configure `prerender`, `output: 'export'`, a page Data Cache adapter, prerender-to-KV upload, KV page storage, Worker Cache API page storage, or any canonical Assets replay. The Wrangler `cache.enabled: true` layer sits before the Worker. A cache HIT returns directly without Worker execution; a MISS or regeneration request invokes Vinext, renders once, and is retained by Workers Cache according to the adapter headers. Cache eviction, cold regions, new Worker versions, explicit invalidation, and ISR revalidation may therefore render once by design.

The installed Cloudflare CDN adapter owns only page edge policy and purge propagation. Its page `get()` returns `null`, page `set()` stores no body, and cacheable output is handed to the platform through headers. It does not own fetch/`"use cache"`/`unstable_cache` Data Cache. Wiki has no server-side persistent Data Cache consumer, so no `kvDataAdapter()`, `VINEXT_KV_CACHE`, KV namespace, bulk upload, tag index, cache key, lock, or regeneration coordinator is introduced.

For cacheable pages, the adapter separates browser and edge policy:

```http
Cache-Control: public, max-age=0, must-revalidate
CDN-Cache-Control: public, max-age=<route-ttl>, stale-while-revalidate=<finite-seconds>
```

Pure SSG uses `dynamic = 'force-static'` plus `revalidate = false`, yielding a one-year edge TTL. ISR retains its finite route `revalidate`, yielding the same `max-age` in `CDN-Cache-Control`. Vinext's bare SWR is converted to the adapter's explicit finite one-year value. Wiki does not write a competing `Cloudflare-CDN-Cache-Control` page policy.

Dynamic, request-specific, error, mounted-slot, and contextual RSC output remains `Cache-Control: no-store`; the adapter removes `CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control`, and `Cache-Tag`. Static exports never conceal real request dependencies: shared layouts remain automatic, and only individually audited pages opt into `force-static`.

## [S3] Modal asset contract

One modal asset generation pass loads the checked-in Catalog artifacts, constructs and hashes every public projection, and derives a deterministic typed `modal-assets-manifest` from those exact in-memory resources before writing either output. The generated module is imported into the server bundle and contains a compact global route-name table plus per-version buckets. Together they cover canonical name lookup, alias-to-canonical resolution, missing-in-version resolution, `versionsWithCharacter`, one shared links asset identity per version, and each present character's asset identity. Runtime resolution is an O(1) lookup with no database, KV, Assets binding, filesystem, network, Catalog loader, projection builder, or cryptographic work.

The descriptor identifies a content-addressed per-character projection and a per-version shared-link projection. Readers treat bodies as `unknown`, decode with Zod, enforce the 2 MiB response budget, reject unsupported versions, and verify `sourceVersion`, `generatedAt`, and pathname revision identity. `/_daoyuan/catalog-modal/` remains a one-year immutable Static Assets namespace and is deliberately absent from `run_worker_first`, so matching JSON is served without Worker execution. Ordinary JS, CSS, fonts, images, public files, catalog-search projection assets, and the public character registry retain their existing owners and delivery behavior.

The contextual modal RSC response imports only the generated manifest resolver and returns immutable asset references. It remains request-contextual and `no-store`; found, missing-in-version, alias, not-found, close/history, share, DOM/CSS, and sequential navigation behavior do not change. Hidden `/modal/**` transport URLs still reject direct document requests. Catch-all redirect/not-found behavior is not unified with canonical page caching.

## [S4] Route, RSC, and invalidation boundaries

Cloudflare page classification is explicit at the audited leaf pages:

- finite ISR: every version Gallery and the rankings landing/weekly/monthly/yearly families keep `revalidate = 604800` and add `dynamic = 'force-static'`;
- permanent SSG: canonical Character, Fortune, Lore index/category/entry, character/lore Embed, Applause Embed, Embed logout shell, Changelog, and Migrate use `dynamic = 'force-static'` plus `revalidate = false`;
- dynamic: `/`, Share and its modal variants, Auth and Applause mutations, health/readiness, request-search-param pages, and other Cookie/Header/session routes remain dynamic;
- contextual: intercepted/hidden modal pages and catch-all routes are inspected but not globally staticized; mounted-slot RSC stays `no-store`.

`generateStaticParams()` and existing `dynamicParams` remain for Vercel eager SSG/ISR and route validity. `/applause/rankings` keeps its current redirect status, URL, and `Location`; Cloudflare no longer asks the eager prerenderer to accept a 307 artifact. Alias redirects, metadata, canonical URLs, not-found behavior, parallel slots, and Markdown negotiation remain unchanged.

HTML and RSC continue to use Vinext's native identity protocol. Responses carry Vinext's `Vary` coverage for `RSC`, router state, prefetch and segment-prefetch, `Next-Url`, interception context, mounted slots, and RSC render mode; `Vary: *` is forbidden. Vinext owns `_rsc` validation and cache-busting and incorporates variant headers into its hash, so Wiki neither strips nor reinterprets it. Canonical HTML, context-free RSC, navigation, prefetch, segment-prefetch, and contextual/mounted payloads must not cross-hit.

Vinext `1.0.0-beta.5` preserves permanent-static RSC response headers before its CDN finalizer, which otherwise leaves raw shared `Cache-Control` on that variant and bypasses the configured adapter. The repository's existing Vinext patch therefore adds one narrow bridge: only a non-mounted response that already carries `s-maxage` is passed through the configured CDN adapter with the framework's page tags; no-store/dynamic and mounted-slot responses keep the upstream paths unchanged. The final local preview verified the permanent-static RSC result as browser revalidation plus one-year CDN policy, implicit tags, and native `Vary`. Remove this hunk when an upgraded Vinext version applies its configured CDN adapter to permanent-static RSC itself and the same preview contract passes without the patch.

Vinext gathers implicit path/layout/page tags and render tags for cacheable HTML/RSC. The CDN adapter emits `Cache-Tag`; `revalidateTag()` invalidates Data Cache first and then calls the Workers Cache purge boundary, while `revalidatePath()` maps to the matching implicit path tag and follows the same order. No-store responses carry no tag and business pages do not construct tags manually. Local tests may observe the purge boundary but must not perform a remote purge.

Wrangler does not enable `cache.cross_version_cache`; the default Worker version remains part of the cache identity. A deployment therefore starts with an empty page cache and cannot serve an older deployment's HTML/RSC to a newer client bundle.

## [S5] Verification boundaries

Verification proceeds from focused tests and checks through both delivery builds. Cloudflare build evidence must show no `dist/server/prerendered-routes`, no `vinext-prerender.json` requirement, no canonical page HTML/RSC in Static Assets, no replay materialization step, and no KV bulk upload. Wrangler dry-run records module count, raw upload, gzip upload, and Static Assets count. Hard gates are raw below 64 MiB and gzip below the paid 10 MiB limit; the report also states whether gzip is below the free 3 MiB limit.

Local production preview probes cover representative SSG HTML and context-free RSC, Gallery and weekly-ranking ISR, canonical Character, Embed, rankings redirect, alias, not-found, dynamic `/` and Share/Auth, contextual modal RSC, fingerprinted modal JSON, and the removed prerender namespace. Probes assert browser/edge header separation, explicit finite SWR, absence of stale adapter headers/tags on no-store responses, native `Vary`/`_rsc` isolation, and unchanged status/redirect behavior. Local Wrangler preview can prove configuration and protocol but not that a production `Cf-Cache-Status: HIT` bypasses Worker execution; production HIT/UPDATING remains explicitly unverified because this task does not deploy.

The Vercel Wiki build must continue eager SSG/ISR through Next.js, preserve `generateStaticParams`, route metadata, redirects, dynamic params, and parallel routes, and pass the existing route-runtime boundaries. Module-boundary validation must show no app-to-app/deep import regression. A fresh independent review separately concludes spec compliance, correctness, and codebase consistency before this document is finalized.

## [S6] Out of scope and risks

This amendment does not deploy, push, release, purge a remote cache, write KV, add R2/database storage, implement a Worker Cache API page store, warm pages, pre-render hot traffic, or split the Wiki into multiple Workers. It does not migrate modal JSON back into RSC or remove true Static Assets.

The accepted operational tradeoff is a first Worker render after deployment, eviction, cold-region traffic, or revalidation. Local preview cannot prove Cloudflare's pre-Worker HIT path or production SWR timing. Vinext remains beta software, so response policy, `Vary`, `_rsc`, Cache-Tag, invalidation, and bundle probes remain delivery gates. If the Worker remains above 10 MiB gzip after eager bodies and replay code are removed, evidence must first identify accidental datasets, duplicate dependencies, root barrels, or build-only tooling in the runtime graph; canonical replay, KV/R2 page bodies, runtime module loading, and hand-built Flight are not fallback options.

## Tasks

- [x] T11: Make audited pages explicit SSG/ISR — acceptance: Cloudflare preview returns long-lived edge policy for representative permanent pages and finite 604800-second policy for Gallery/rankings, while dynamic/contextual responses remain no-store and Vercel retains eager static generation (covers: S1, S2, S4)
- [x] T12: Remove eager prerender and canonical Assets replay — acceptance: Cloudflare config has only the CDN adapter for page caching; build/runtime code contains no replay provider, materializer, private page-body namespace, replay header, or replay-only worker-first/header rule, while real Static Assets remain (covers: S1, S2, S3)
- [x] T13: Preserve native cache identity and invalidation — acceptance: observed HTML/RSC variants use Vinext `Vary` and `_rsc`, mounted/contextual output cannot enter the canonical cache, Cache-Tag reaches cacheable variants, and local invalidation reaches the Workers Cache purge boundary without a page store or remote purge (covers: S2, S4)
- [x] T14: Verify delivery artifacts and size — acceptance: focused tests, Wiki typecheck/lint, module boundaries, Cloudflare/Vercel Wiki builds, Wrangler dry-run, artifact inspection, and local representative probes pass or have an explicit external blocker; raw/gzip/module/asset counts and the Free/Paid gates are recorded (covers: S5, S6; depends: T11, T12, T13)
- [x] T15: Complete independent review and delivery record — acceptance: spec compliance, correctness, and codebase consistency have no critical finding after any required fixes, and this spec is finalized with reviewed commits and evidence (covers: S5; depends: T14)
