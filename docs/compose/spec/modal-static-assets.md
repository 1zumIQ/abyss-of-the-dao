---
feature: modal-static-assets
status: delivered
updated: 2026-08-10
branch: dev-cf
commits: 4b0c58afb02e1268372e817c80bcb85c3d00a023..697979c6c0a0b1576e4184d493132667440f88cf
---

# Modal Static Assets and Lazy Page Cache

## Report

**What was built** — Gallery once again owns an explicit, statically
analyzable `dynamic = 'force-static'` plus `revalidate = 604800` contract at
its leaf page. The Upstash ranking read remains uncached and best-effort, but
its `cache: "no-store"` fetch can no longer opt the completed document out of
lazy ISR. Direct Gallery HTML and context-free Gallery RSC now emit the finite
seven-day CDN policy, while mounted/intercepted Gallery RSC remains isolated as
`no-store` without shared-cache headers or tags.

A focused route-contract test prevents a future route move from silently
dropping `dynamic`, `dynamicParams`, or the literal revalidation interval. No
Redis data flow, modal slot topology, URL, weekly cron, fallback behavior,
Vinext cache key, deployment setting, or remote environment changed.

**Verification** — The regression test first failed only because `dynamic` was
missing, then passed after the fix (1 file, 1 test). Fresh Wiki typecheck and
lint passed. The implementation pre-commit gate passed all 41 affected tasks,
including 225 Wiki test files with 1,525 passing tests (34 skipped) and module
boundaries across 3,300 production sources. `pnpm build:cloudflare` completed
5/5 tasks and classified `/:version` as static. A local Wrangler production
artifact returned `CDN-Cache-Control: public, max-age=604800` plus `Cache-Tag`
for direct `/v53` HTML and context-free RSC; mounted RSC returned only
`Cache-Control: no-store` with neither CDN override nor tag. Local Wrangler
cannot prove a real Cloudflare `CF-Cache-Status: HIT`, so that remains a
post-deployment read-only check. A fresh independent reviewer found no critical
issue in spec compliance, correctness, or codebase consistency.

**Journey log**

- The HTML regression was caused by Upstash's explicit `no-store` fetch being
  observed by Vinext, not by the modal slot itself.
- The local-modal route move had dropped Gallery's existing `force-static`
  export while preserving its finite `revalidate` value.
- Keeping the framework-facing literals at the leaf route is simpler and more
  reliable than introducing a cache wrapper or shared route-config abstraction.
- Production-artifact probes proved the canonical/mounted policy split; only a
  deployed Cloudflare edge can prove the subsequent `CF-Cache-Status: HIT`.
- Independent review confirmed Redis, modal, URL, cron, fallback, and cache-key
  boundaries remain unchanged.

## [S1] Problem

The delivered fingerprinted modal JSON path remains valid, but the Cloudflare page-delivery workaround that accompanied it no longer is. A full Vinext `prerender: { routes: '*' }` build generated hundreds of MiB of eager canonical HTML/RSC below `dist/server/prerendered-routes`; Wrangler's `no_bundle` upload would include those bodies as Worker modules and exceed Cloudflare's paid 10 MiB gzip limit. The workaround copied canonical character HTML, RSC, and response metadata into `dist/client/_daoyuan/prerender`, deleted the server copies, and replayed them from the Worker through `ASSETS.fetch` with custom Flight negotiation, compatibility headers, `Vary`, and cache policy. The last baseline contained 2,307 replay files (272 MiB) among 3,506 Static Assets and produced a 1,789-module upload of 11,755.34 KiB raw / 3,165.23 KiB gzip.

That workaround only covered 769 canonical character pages. The audited full prerender enumerated 3,090 SSG/ISR candidates but rendered 769 and classified 2,321 (75.1%) as skipped/dynamic; representative Gallery, Fortune, Lore, Embed, rankings, Changelog, and Migrate responses were consequently `no-store` and rendered in the Worker on every request. Vercel's build still emitted over 9,000 prerender entries, so the P0 regression is specific to explicit static classification and page delivery on the Cloudflare/Vinext path.

This amendment removes the eager page-body pipeline instead of extending it. Fingerprinted modal JSON remains a true immutable Static Asset; canonical page HTML/RSC moves to Vinext's native CDN-backed lazy SSG/ISR path.

A later production-network audit found that the static products still exist and cache correctly, but ordinary browser prefetch/navigation requests carry the root modal slot context. Vinext correctly keeps those mounted/contextual RSC variants `no-store`; forcing or allowing every visible `Link` to prefetch therefore turns page load into multiple uncached Worker renders. The main navigation fans out three or four full RSC requests, while a rankings page fans out by visible periods and characters. The rankings entry also speculates through a redirect before requesting the concrete latest board. This amendment reduces speculative demand instead of weakening cache isolation.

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

The descriptor identifies a content-addressed per-character projection and a per-version shared-link projection. Readers treat bodies as `unknown`, decode with Zod, enforce the 2 MiB response budget, accept only the current Character v3 and Links v2 envelopes, and verify `sourceVersion` plus pathname revision identity. Modal bodies contain no build timestamp. The complete body/manifest closure is deleted and regenerated with its reader from one checkout, so older and unknown-future versions fail closed instead of being migrated. `/_daoyuan/catalog-modal/` remains a one-year immutable Static Assets namespace and is deliberately absent from `run_worker_first`, so matching JSON is served without Worker execution. Ordinary JS, CSS, fonts, images, public files, catalog-search projection assets, and the public character registry retain their existing owners and delivery behavior.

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

Local production preview probes cover representative SSG HTML and context-free RSC, Gallery and weekly-ranking ISR, canonical Character, Embed, rankings redirect, alias, not-found, dynamic `/` and Share/Auth, contextual modal RSC, fingerprinted modal JSON, and the removed prerender namespace. Probes assert browser/edge header separation, explicit finite SWR, absence of stale adapter headers/tags on no-store responses, native `Vary`/`_rsc` isolation, and unchanged status/redirect behavior. Local Wrangler preview can prove configuration and protocol but not that a Cloudflare `Cf-Cache-Status: HIT` bypasses Worker execution. A later read-only probe against the existing Cloudflare Preview did prove repeated canonical RSC `HIT` while mounted-slot RSC remained `BYPASS` and `no-store`; the production hostname retains its older deployment because this task does not deploy.

The Vercel Wiki build must continue eager SSG/ISR through Next.js, preserve `generateStaticParams`, route metadata, redirects, dynamic params, and parallel routes, and pass the existing route-runtime boundaries. Module-boundary validation must show no app-to-app/deep import regression. A fresh independent review separately concludes spec compliance, correctness, and codebase consistency before this document is finalized.

## [S6] Out of scope and risks

This amendment does not deploy, push, release, purge a remote cache, write KV, add R2/database storage, implement a Worker Cache API page store, warm pages, pre-render hot traffic, or split the Wiki into multiple Workers. It does not migrate modal JSON back into RSC or remove true Static Assets.

The accepted operational tradeoff is a first Worker render after deployment, eviction, cold-region traffic, or revalidation. Local preview cannot prove Cloudflare's pre-Worker HIT path or production SWR timing; the read-only Cloudflare Preview probe proves the current canonical/contextual split but does not substitute for a new production deployment. Vinext remains beta software, so response policy, `Vary`, `_rsc`, Cache-Tag, invalidation, and bundle probes remain delivery gates. If the Worker remains above 10 MiB gzip after eager bodies and replay code are removed, evidence must first identify accidental datasets, duplicate dependencies, root barrels, or build-only tooling in the runtime graph; canonical replay, KV/R2 page bodies, runtime module loading, and hand-built Flight are not fallback options.

## [S7] Effective route prefetch contract

Wiki main-navigation links begin with Next prefetch disabled. Pointer hover, keyboard focus, or touch intent activates the existing automatic Link prefetch policy for that target only. Merely rendering or scrolling a navigation link into the viewport must not issue route RSC. Pending-state and navigation semantics remain unchanged, and a completed compatible prefetch may still be reused by Vinext on click.

Rankings links use an explicit demand-driven policy. Character entries, period segments, previous/next arrows and text links, archive-picker entries, and the mobile return link all set `prefetch={false}`. They do not pay for mounted/contextual RSC before activation, especially where Next can prefetch only a loading shell and navigation still requires the complete payload. The number of visible ranking entries must not affect the number of route RSC requests during an idle first render.

Gallery generates its rankings destination on the server as the concrete latest closed Beijing week and passes that URL to both the desktop link and mobile action. `/applause/rankings` remains a compatible external entry and keeps its redirect contract, but internal Gallery navigation neither prefetches nor navigates through that redirect.

Full prefetch derives its interception context from the browser router's actual request state for the target pathname, matching the context that navigation will use. The route-manifest heuristic remains a fallback only when browser request state is unavailable. This prevents a context-free speculative key from missing the otherwise identical entry requested by the eventual click.

Vinext's mounted-slot compatibility check first preserves its exact request/snapshot header checks. When those headers differ because the client learned its stable parallel-slot topology after prefetch, a complete decoded entry may additionally prove compatibility from its own App Elements slot IDs. Reuse is allowed only when those decoded slot IDs equal the current mounted-slot header. Missing or different decoded slot topology remains incompatible. Intercepted/contextual content remains independently isolated by the interception-context cache key even when its slot topology matches.

This amendment does not make mounted-slot RSC publicly cacheable. Context-free RSC retains the CDN-backed SSG/ISR policy; mounted/contextual variants remain `no-store`, while an intent-triggered completed client prefetch may still avoid a second request in the same tab. `_rsc`, `Vary`, interception context, and cache tags retain the S4 contract.

Cloudflare Speed Brain remains enabled. Its document speculation requests receive `503` with `cf-speculation-refused: disabled for worker requests` because the Wiki documents invoke a Worker, including when the ordinary document URL is already a CDN HIT. Cloudflare requires a target that does not invoke a Worker and cannot be disabled or overridden per path. Making that separate document prefetch return `200` would require moving those documents outside the Wiki Worker, which conflicts with the lazy Worker page-delivery boundary and is not substituted for effective application RSC prefetch here.

The interception-context and decoded-slot compatibility changes are a narrow, removable addition to the repository's existing Vinext beta.5 patch. Remove them when an upgraded Vinext produces the same target request context and reuses a completed payload across mounted-header stabilization without weakening intercepted-route isolation.

## [S8] Modal image handoff contract

A character card with a decoded thumbnail shows that same thumbnail from the first opening frame. The opening shell is retained while the contextual RSC commits and the fingerprinted character/link JSON is pending; the pending asset shell may register modal presence but must not complete the opening handoff. The final character shell snapshots the opening image and then completes the opening state, allowing its existing progressive thumbnail-to-original layers to continue without a blank media panel.

Before a route modal mounts, the coordinator owns the optimistic shell. Once the pending route registers modal presence, that mounted shell becomes the sole visible dialog while it continues reading the retained opening image from context; the coordinator must not stack a second equivalent dialog above it.

Lore/no-image loading may retain the short delayed skeleton reveal. A character opening that carries an image bypasses that delay. Cancellation still removes the opening shell immediately, and a terminal modal asset error completes the handoff so the retry surface is not obscured.

## [S9] Amendment verification and boundaries

Focused component/integration tests prove that main links are inert until pointer, focus, or touch intent; intent activates only the current target; ranking links stay demand-driven; Gallery links to a concrete closed-week board; and existing pending, modal-opening, cancellation/error, and image-handoff behavior remains intact. Wiki typecheck/lint and focused tests must pass. Both Cloudflare and Vercel delivery builds remain required because the change crosses server/client rendering and both platform outputs.

A production-mode browser network budget must show: an idle Wiki page issues no main-navigation route RSC; intent permits only the intended target; an idle rankings page issues no route RSC proportional to characters or periods; and Gallery exposes a concrete weekly board URL. Context-free canonical RSC remains cacheable on repeat while a mounted/contextual RSC remains `no-store`; `CF-Cache-Status`, Worker invocation, and CPU metrics are authoritative over a cached `x-nextjs-cache` header. This amendment does not deploy, push, purge, change Cloudflare settings, split the Worker, remove the root modal slot, strip mounted-slot headers, or make a remote write.

## [S10] Gallery document lazy ISR recovery

Gallery SSR reads the previous-week featured ranking through `@upstash/redis`.
The client emits an explicit `cache: "no-store"` fetch; Vinext records that
fetch as dynamic usage and consequently makes the complete document HTML
`no-store`. The route previously neutralized that request-level dynamic marker
with the explicit `dynamic = 'force-static'` page contract, but the export was
lost when Gallery moved into the local `(route-modal)` route group.

The Gallery leaf page restores its explicit static classification while keeping
`revalidate = 604800`. Direct document requests for every published `/[version]`
Gallery therefore use lazy ISR: the first request after a cold cache renders the
complete Gallery, including the best-effort Redis result, and the resulting HTML
can be retained by the CDN for subsequent HITs. Context-free Gallery RSC keeps
the same finite lazy-ISR policy. The Redis request itself remains uncached and is
executed only when Gallery regeneration actually renders.

Mounted or intercepted Gallery RSC remains request-contextual and `no-store`.
The fix does not cache a mounted-slot payload, strip or reinterpret
`X-Vinext-Mounted-Slots`, alter RSC cache identity, change the weekly cron or
featured-ranking fallback, add a Redis/Data Cache layer, deploy, purge, or warm
a remote environment.

Focused regression coverage treats the Gallery route-segment exports as the
framework-facing cache contract. A fresh Cloudflare production build and local
Wrangler preview must then prove the observable split: direct Gallery HTML has
the 604800-second CDN policy, context-free Gallery RSC has the same policy, and
mounted Gallery RSC has only `Cache-Control: no-store` with no shared-cache
override.

## Tasks

- [x] T11: Make audited pages explicit SSG/ISR — acceptance: Cloudflare preview returns long-lived edge policy for representative permanent pages and finite 604800-second policy for Gallery/rankings, while dynamic/contextual responses remain no-store and Vercel retains eager static generation (covers: S1, S2, S4)
- [x] T12: Remove eager prerender and canonical Assets replay — acceptance: Cloudflare config has only the CDN adapter for page caching; build/runtime code contains no replay provider, materializer, private page-body namespace, replay header, or replay-only worker-first/header rule, while real Static Assets remain (covers: S1, S2, S3)
- [x] T13: Preserve native cache identity and invalidation — acceptance: observed HTML/RSC variants use Vinext `Vary` and `_rsc`, mounted/contextual output cannot enter the canonical cache, Cache-Tag reaches cacheable variants, and local invalidation reaches the Workers Cache purge boundary without a page store or remote purge (covers: S2, S4)
- [x] T14: Verify delivery artifacts and size — acceptance: focused tests, Wiki typecheck/lint, module boundaries, Cloudflare/Vercel Wiki builds, Wrangler dry-run, artifact inspection, and local representative probes pass or have an explicit external blocker; raw/gzip/module/asset counts and the Free/Paid gates are recorded (covers: S5, S6; depends: T11, T12, T13)
- [x] T15: Complete independent review and delivery record — acceptance: spec compliance, correctness, and codebase consistency have no critical finding after any required fixes, and this spec is finalized with reviewed commits and evidence (covers: S5; depends: T14)
- [x] T16: Preserve the character modal image handoff — acceptance: a decoded card thumbnail is visible immediately and continuously until the final shell owns the progressive image, while cancellation and terminal asset errors remain usable (covers: S8)
- [x] T17: Preserve compatible-prefetch reuse safety — acceptance: Vinext reuses a completed decoded entry only when its payload proves the current mounted-slot topology, without relaxing contextual cache isolation; eager full-prefetch activation is superseded by T20 (covers: S7)
- [x] T18: Verify deployed and local cache behavior — acceptance: focused tests, install, Wiki checks, both delivery builds, read-only deployed probes, and a production-mode browser trace pass or record an explicit external platform boundary (covers: S7, S8, S9; depends: T16, T17)
- [x] T19: Complete independent amendment review — acceptance: a fresh reviewer finds no unresolved critical/high issue in spec compliance, correctness, or codebase consistency, and the report records final commits and evidence (covers: S9; depends: T18)
- [x] T20: Make Wiki main navigation intent-prefetched — acceptance: links emit no route prefetch before pointer, focus, or touch intent; intent enables only that target while pending and navigation behavior remain stable (covers: S7)
- [x] T21: Remove rankings-page speculative fan-out — acceptance: every visible character, period, sibling, picker, and mobile-return Link is demand-driven, so idle RSC requests do not scale with rendered entries (covers: S7)
- [x] T22: Link Gallery directly to the latest weekly board — acceptance: server rendering supplies the previous Beijing week URL to desktop and mobile Gallery navigation while `/applause/rankings` retains its redirect compatibility (covers: S7)
- [x] T23: Verify and independently review the network budget — acceptance: focused tests, Wiki checks, both delivery builds, production-mode browser budgets, cache-isolation probes, and a fresh three-part review pass without unresolved critical findings (covers: S9; depends: T20, T21, T22)
- [x] T24: Lock the Gallery page cache contract with a regression test — acceptance: the test fails when the Gallery leaf loses explicit static classification or its 604800-second revalidation window (covers: S10)
- [x] T25: Restore Gallery document lazy ISR — acceptance: the Gallery leaf is explicitly force-static without changing its Redis data flow, modal slot topology, URLs, or weekly revalidation interval (covers: S10; depends: T24)
- [x] T26: Verify the three Gallery response variants — acceptance: focused tests and Wiki checks pass, a fresh Cloudflare build/local preview returns finite shared-cache policy for direct HTML and context-free RSC, and mounted RSC remains no-store without CDN cache headers (covers: S10; depends: T25)
- [x] T27: Complete independent Gallery ISR review — acceptance: a fresh reviewer reports no critical finding in spec compliance, correctness, or codebase consistency, and the amendment delivery record is finalized (covers: S10; depends: T26)
