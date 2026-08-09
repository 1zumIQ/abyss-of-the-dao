---
feature: modal-static-assets
status: delivered
updated: 2026-08-09
branch: compose/modal-static-assets
commits: dde420027..7efe8702 (initial delivery, independently reviewed); c9b523058 (post-deployment amendment, independently reviewed)
---

# Modal Static Assets and Lazy Page Cache

## Report

Delivered the lazy CDN-backed page cache architecture and removed the eager canonical replay subsystem. The reviewed implementation is `dde420027..7efe8702`; an independent reviewer passed spec compliance, correctness, and codebase consistency with no critical or high-severity finding. The review's one medium documentation finding—making the Vinext static-RSC patch an explicit, removable dependency—is resolved in S4 and this report.

### Post-deployment amendment (delivered)

The deployed `/v52` and `/v53` route families retain the intended HTML, context-free RSC, modal JSON, and image cache boundaries, but the supplied HARs and a live browser trace exposed two client delivery regressions. Main-navigation links used Next's automatic loading-shell prefetch, which Vinext marks non-reusable for navigation; after the modal slot header stabilizes, an otherwise equivalent decoded payload is also rejected and fetched again as a mounted `no-store` variant. Character modal asset loading clears the local opening handoff before the immutable JSON resolves, while the opening CSS initially hides the decoded thumbnail. S7-S9 and T16-T19 amend the delivered contract without disabling prefetch or weakening mounted/contextual cache isolation.

### Delivery evidence

- Cloudflare config contains only `vinext({ cache: { cdn: cdnAdapter() } })` for page caching. The final build has no eager prerender phase, `dist/server/prerendered-routes`, `dist/server/vinext-prerender.json`, `dist/client/_daoyuan/prerender`, client `.html`/`.rsc` page bodies, replay materializer/provider, custom Flight request helper, replay Worker branch, replay header rule, replay `run_worker_first` entry, page KV namespace, or cross-version cache.
- The final Cloudflare artifact is 82 MiB total: 16 MiB server and 66 MiB client, with 1,199 client files and 774 fingerprinted modal JSON files. The baseline was 349 MiB total and 3,506 client files; removing 2,307 replay files reduced the client file count by exactly that amount. The immutable modal JSON content hash matches its pathname revision and local Static Assets returns `Cache-Control: public, max-age=31536000, immutable` with `Cf-Cache-Status: HIT`.
- Final Wrangler dry-run reports 1,789 Worker modules / 11,331.04 KiB module size, 1,230 files read from the assets directory, and 11,721.53 KiB raw / 3,158.53 KiB gzip total upload. Raw is about 11.45 MiB and passes the 64 MiB gate; gzip is about 3.08 MiB and passes the paid 10 MiB gate, but is 86.53 KiB above the free 3 MiB gate. The baseline dry-run was 11,755.34 KiB raw / 3,165.23 KiB gzip.
- Final local Wrangler preview proves permanent SSG HTML and context-free RSC use browser revalidation plus one-year `CDN-Cache-Control`, while Gallery/rankings ISR uses `max-age=604800` plus finite SWR. Both carry implicit `Cache-Tag` and native Vinext `Vary`; contextual modal RSC remains `no-store` without adapter policy or tags. Alias and rankings redirects, not-found, dynamic root/Share/Auth, Embed, `_rsc` isolation, the removed namespace's 404, and the scheduled applause invalidation's local 204 completion were also observed. No remote purge or store write occurred.
- Vercel's final Next.js build generated all 9,069 static pages and retained the expected SSG/ISR route table while Share, API, catch-all, and contextual routes remained dynamic. The final Cloudflare build also passed after the Vinext patch, coordinator, and cancellation changes were frozen. `pnpm install --frozen-lockfile`, the 4-file/51-test focused suite, Wiki typecheck/lint, 221 Wiki test files with 1,481 passing tests, the serial 42-task root check, route-runtime validation, and module boundaries for 3,288 production sources passed. The default high-concurrency root check exposed one unrelated timing-sensitive Auth composition timeout; that 48-test file passed standalone and in the serial full check. Production Cloudflare HIT/UPDATING behavior and pre-Worker bypass remain explicitly unverified because no deployment was authorized.
- The supplied HARs and read-only deployed probes confirm that context-free HTML/RSC and fingerprinted modal JSON/images retain their intended cache policy, while mounted modal RSC remains isolated as `no-store`. Cloudflare Speed Brain document speculation is refused with `503 cf-speculation-refused: disabled for worker requests`; this is an external Worker boundary rather than an application prefetch result.
- A local Cloudflare production trace completed full prefetches with the same interception context as the eventual click. Consecutive main-navigation clicks then issued zero route RSC requests, including after the mounted-slot header stabilized and compatibility was proven from the decoded payload's slot topology.
- The final Cloudflare production artifact repeated that positive trace: after `/v52/lore` completed its full prefetch, the click issued no target RSC request and committed `/v52/lore`; the only subsequent RSC was the destination page's own background prefetch for `/v52`. Two negative runtime probes then corrupted only the prepared entry's decoded mounted-slot topology or moved it under a wrong interception-context key. Each click issued a fresh target RSC instead of consuming the incompatible entry, proving both isolation boundaries without weakening the compatible reuse path.
- Real-resource modal verification used Vinext's Cloudflare dev runtime, not Wrangler's production-artifact preview whose local image optimizer returned `503`. Eight visible card portraits decoded with zero broken images. With both the real CDN original and immutable modal JSON paused for 1.1 seconds, the decoded 640-pixel thumbnail remained visible at opacity 1 while the original remained incomplete at opacity 0; after release, the 1,024-pixel original decoded and took over without a blank media frame.
- The final Cloudflare production artifact paused both immutable modal JSON requests after opening a real character route. The mounted pending route was the only dialog (`1` dialog, `0` optimistic opening shells) and retained the opening-media state. Gallery cancellation issued one background `/v52` RSC request, returned to `/v52` with `0` dialogs after 700 ms, and remained at `0` after both responses were released and another 3.5 seconds elapsed. The same mounted-pending probe from Changelog issued no RSC because its background was already available, returned only to the captured `/changelog` background with `0` dialogs after 900 ms, and remained there after release. Cancellation therefore neither resurrects the optimistic shell, leaks the prior close target, nor redirects through the Gallery background.
- A fresh independent amendment review passed spec compliance, correctness/regression/security, and codebase consistency with no unresolved critical, high, medium, or low finding. The reviewer separately confirmed the effective-prefetch positive and isolation-negative traces, single-dialog/image handoff, atomic original-background cancellation, patch typing/runtime validation, both final builds, and the final check results.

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

## [S7] Effective route prefetch contract

Wiki main-navigation links explicitly request Next's full-route prefetch. A completed full prefetch is navigation-reusable even when its HTTP response is intentionally `no-store`; clicking the prefetched link must consume Vinext's decoded client entry without issuing another route RSC request. Automatic loading-shell entries remain speculative UI shells and are not treated as complete page data.

Full prefetch derives its interception context from the browser router's actual request state for the target pathname, matching the context that navigation will use. The route-manifest heuristic remains a fallback only when browser request state is unavailable. This prevents a context-free speculative key from missing the otherwise identical entry requested by the eventual click.

Vinext's mounted-slot compatibility check first preserves its exact request/snapshot header checks. When those headers differ because the client learned its stable parallel-slot topology after prefetch, a complete decoded entry may additionally prove compatibility from its own App Elements slot IDs. Reuse is allowed only when those decoded slot IDs equal the current mounted-slot header. Missing or different decoded slot topology remains incompatible. Intercepted/contextual content remains independently isolated by the interception-context cache key even when its slot topology matches.

This amendment does not make mounted-slot RSC publicly cacheable. Context-free full RSC retains the CDN-backed SSG/ISR policy; mounted/contextual variants remain `no-store`, while their completed client prefetch may still avoid a second request in the same tab. `_rsc`, `Vary`, interception context, and cache tags retain the S4 contract.

Cloudflare Speed Brain remains enabled. Its document speculation requests receive `503` with `cf-speculation-refused: disabled for worker requests` because the Wiki documents invoke a Worker, including when the ordinary document URL is already a CDN HIT. Cloudflare requires a target that does not invoke a Worker and cannot be disabled or overridden per path. Making that separate document prefetch return `200` would require moving those documents outside the Wiki Worker, which conflicts with the lazy Worker page-delivery boundary and is not substituted for effective application RSC prefetch here.

The interception-context and decoded-slot compatibility changes are a narrow, removable addition to the repository's existing Vinext beta.5 patch. Remove them when an upgraded Vinext produces the same target request context and reuses a completed payload across mounted-header stabilization without weakening intercepted-route isolation.

## [S8] Modal image handoff contract

A character card with a decoded thumbnail shows that same thumbnail from the first opening frame. The opening shell is retained while the contextual RSC commits and the fingerprinted character/link JSON is pending; the pending asset shell may register modal presence but must not complete the opening handoff. The final character shell snapshots the opening image and then completes the opening state, allowing its existing progressive thumbnail-to-original layers to continue without a blank media panel.

Before a route modal mounts, the coordinator owns the optimistic shell. Once the pending route registers modal presence, that mounted shell becomes the sole visible dialog while it continues reading the retained opening image from context; the coordinator must not stack a second equivalent dialog above it.

Lore/no-image loading may retain the short delayed skeleton reveal. A character opening that carries an image bypasses that delay. Cancellation still removes the opening shell immediately, and a terminal modal asset error completes the handoff so the retry surface is not obscured.

## [S9] Amendment verification and boundaries

Focused component/integration tests prove explicit full prefetch, pending-versus-final opening completion, cancellation/error behavior, and the image-opening presentation state. The patched Vinext package must install from the lockfile, Wiki typecheck/lint must pass, and both Cloudflare and Vercel delivery builds remain required because the change touches a shared navigation shim.

A production-mode browser trace must show: one completed full main-navigation prefetch followed by zero target route RSC requests on click; no second mounted-slot prefetch for an already decoded compatible route; a mismatched mounted-slot topology cannot consume that prepared entry and an interception-context mismatch cannot cross-hit it; and the mounted pending modal remains the sole dialog while cancellation cannot resurrect the optimistic shell. When no separate compatible or previously visited entry exists, navigation fetches a fresh payload. Real-resource Cloudflare dev-runtime verification separately proves that a cold character modal preserves visible media continuously through immutable JSON loading; Wrangler's production-artifact preview is excluded from visual acceptance because its local image optimizer returns `503`. Read-only deployed probes record representative HTML/RSC/modal-asset cache headers. This amendment does not deploy, push, purge, change Cloudflare settings, split the Worker, or make a remote write.

## Tasks

- [x] T11: Make audited pages explicit SSG/ISR — acceptance: Cloudflare preview returns long-lived edge policy for representative permanent pages and finite 604800-second policy for Gallery/rankings, while dynamic/contextual responses remain no-store and Vercel retains eager static generation (covers: S1, S2, S4)
- [x] T12: Remove eager prerender and canonical Assets replay — acceptance: Cloudflare config has only the CDN adapter for page caching; build/runtime code contains no replay provider, materializer, private page-body namespace, replay header, or replay-only worker-first/header rule, while real Static Assets remain (covers: S1, S2, S3)
- [x] T13: Preserve native cache identity and invalidation — acceptance: observed HTML/RSC variants use Vinext `Vary` and `_rsc`, mounted/contextual output cannot enter the canonical cache, Cache-Tag reaches cacheable variants, and local invalidation reaches the Workers Cache purge boundary without a page store or remote purge (covers: S2, S4)
- [x] T14: Verify delivery artifacts and size — acceptance: focused tests, Wiki typecheck/lint, module boundaries, Cloudflare/Vercel Wiki builds, Wrangler dry-run, artifact inspection, and local representative probes pass or have an explicit external blocker; raw/gzip/module/asset counts and the Free/Paid gates are recorded (covers: S5, S6; depends: T11, T12, T13)
- [x] T15: Complete independent review and delivery record — acceptance: spec compliance, correctness, and codebase consistency have no critical finding after any required fixes, and this spec is finalized with reviewed commits and evidence (covers: S5; depends: T14)
- [x] T16: Preserve the character modal image handoff — acceptance: a decoded card thumbnail is visible immediately and continuously until the final shell owns the progressive image, while cancellation and terminal asset errors remain usable (covers: S8)
- [x] T17: Make main-navigation prefetch reusable — acceptance: nav links request full prefetch and Vinext reuses a completed decoded entry when its payload proves the current mounted-slot topology, without relaxing contextual cache isolation (covers: S7)
- [x] T18: Verify deployed and local cache behavior — acceptance: focused tests, install, Wiki checks, both delivery builds, read-only deployed probes, and a production-mode browser trace pass or record an explicit external platform boundary (covers: S7, S8, S9; depends: T16, T17)
- [x] T19: Complete independent amendment review — acceptance: a fresh reviewer finds no unresolved critical/high issue in spec compliance, correctness, or codebase consistency, and the report records final commits and evidence (covers: S9; depends: T18)
