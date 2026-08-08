---
feature: modal-static-assets
status: delivered
updated: 2026-08-09
branch: compose/modal-static-assets
commits: 2a81752f3ebfac326c51cfcb6496722d9b0a0d40..2c1233565832b83d888016b65e40de5e90c75fef
---

# Modal Static Assets

## Report

**What was built** — Vinext now prerenders all eligible Wiki routes. The Cloudflare build extracts 769 canonical character HTML/RSC results and their response metadata from Vinext's server output into a private Assets namespace, removes the redundant 251 MiB server copy, and serves only strict context-free canonical requests through that path. Markdown negotiation, search-bearing requests, malformed RSC requests, and every Vinext Flight variant continue through the framework. Direct private-asset access fails closed.

Found-character modals now render a lightweight contextual RSC shell. Build-time catalog sync emits 774 content-addressed public JSON projections and 2,730 private route descriptors; a Cloudflare request reads and validates one descriptor of at most 16 KiB, while the browser concurrently fetches the two immutable public resources. Cold Workers no longer load, canonicalize, or SHA-hash the complete character/link projections. Alias redirects, missing-version behavior, modal DOM/CSS, navigation, sharing, preferences, and Vercel's provider contract remain intact.

**Verification**

- `pnpm check:affected` — PASS: 41/41 affected tasks; module boundaries passed for 3,288 production sources.
- Focused Vitest regression suites — PASS: 4 files / 11 tests for Markdown and Flight fallthrough, descriptor trust/failure behavior, and projection-loader bypass.
- Wiki typecheck and focused lint — PASS.
- `pnpm build:cloudflare` — PASS: 770 prerendered routes; 769 canonical character routes became 2,307 private prerender files; 774 public modal assets and 2,730 private descriptors were emitted; `dist/server/prerendered-routes` was removed. Vinext still reports the pre-existing dynamic `/applause/rankings` prerender error while exiting successfully; that route is not claimed as canonical SSG.
- Wrangler deploy dry-run — PASS for the paid-plan limit: 1,788 modules and 6,287 assets, 11,834.13 KiB raw / 3,148.27 KiB gzip. This is above Cloudflare Free's 3 MiB Worker limit and below the paid 10 MiB limit.
- Local Wrangler probes — PASS: canonical HTML 5 ms, strict canonical RSC 2 ms, contextual modal RSC 21 ms cold / 6 ms warm, direct immutable modal JSON about 2 ms, Markdown remained `text/markdown`, RSC without `_rsc` returned 307, and private namespaces returned 404. The contextual body contained two static asset references and no `rawText` payload.
- Final independent review of `2a81752f3..2c1233565` — PASS with no blocker or P1/P2 finding.
- Final `pnpm build:vercel` — BLOCKED twice by an external `next/font` download failure from `fonts.gstatic.com`; the pre-review implementation had passed the Vercel build and shown the character/modal routes as generated SSG paths. The final conditional Vercel provider remains typechecked but needs a successful networked build before release.

**Journey log**

- Vinext beta.5 generates non-export prerenders below `dist/server`; leaving them there with Wrangler `no_bundle` turns static content into Worker modules rather than Cloudflare Assets.
- An intercepted modal Flight response is contextual and must remain `no-store`; the reusable boundary is its immutable data, not the RSC response itself.
- Shrinking the response alone did not remove cold-start CPU: descriptor revisions also had to move from runtime projection/hashing into build-time assets.
- A canonical RSC shortcut must fail closed on every router/slot/prefetch variant and preserve Markdown negotiation plus Vinext compatibility/deployment headers.
- The final local timings are directional Worker evidence; production CDN hit rate, CPU time, and cold-isolate behavior remain release observability work.

## [S1] Problem

Wiki character pages expose canonical SSG routes, but the Cloudflare Vinext build does not currently opt into route prerendering. Direct requests therefore execute the Worker instead of being served from a canonical static artifact. Intercepted character modals have a separate constraint: their RSC response depends on the mounted parallel-slot context, so Vinext correctly marks it `no-store`; however, the response currently serializes the complete character record and cross-link indexes on every open, making an unavoidable contextual Worker request consume excessive CPU.

## [S2] Canonical prerender contract

The Cloudflare Vinext configuration enables `prerender: { routes: '*' }`. Existing canonical paths, `generateStaticParams`, metadata, redirects, content negotiation, and Vercel behavior remain unchanged. This is canonical route prerendering, not `output: 'export'`: dynamic APIs and contextual parallel-slot RSC requests remain Worker-owned.

The Cloudflare build must emit a prerender manifest and static HTML/RSC artifacts for representative published character routes. Vinext beta.5 writes those artifacts below `dist/server`; with Wrangler `no_bundle`, that turns 251 MiB of static output into Worker modules and exceeds Cloudflare's 3/10 MiB compressed Worker limit. Wiki therefore materializes rendered canonical character HTML, RSC, and their response-header metadata into a private `/_daoyuan/prerender/` Assets namespace, then removes the redundant server copies before packaging. The Worker performs only HTML/RSC content negotiation and an Assets binding read for canonical requests; contextual RSC requests with navigation/slot context continue to Vinext. Direct access to the private artifact namespace fails closed. Build verification, rather than source-text assertions, proves that the installed Vinext version accepts and applies the option and that the deployable Worker remains below the paid-plan size limit.

## [S3] Modal asset contract

For a found character, catalog sync resolves every supported canonical name and alias at build time and writes a compact, versioned route descriptor into the private `/_daoyuan/modal-descriptor/` Assets namespace. On a contextual Flight request the Cloudflare entry strips any caller-supplied internal header, reads and validates exactly one bounded descriptor, checks its route identity, and passes only the trusted result to the modal route. The runtime does not rebuild or hash either projection. Vercel uses a conditional no-op provider so its static analysis remains request-independent.

The descriptor identifies two immutable JSON assets:

- a per-character projection containing `sourceVersion`, `generatedAt`, the character record, and the versions in which that character exists;
- a per-version shared link projection containing `sourceVersion`, `generatedAt`, character navigation entries, and the compact lore fields required to build links.

Both projections use a current-only versioned envelope owned by Wiki's app-local Catalog client-data module. Readers treat response bodies as `unknown`, decode with Zod, reject unsupported schema versions, enforce the existing 2 MiB response budget, and verify `sourceVersion`, `generatedAt`, and a `sha256:` content revision. Content hashes are part of filenames, so changed content receives a new URL and unchanged content is reusable across modal opens.

The Wiki catalog-public sync materializes the projections under `/_daoyuan/catalog-modal/` for both `public` and the built Cloudflare client asset directory. A static `_headers` rule marks only this fingerprinted namespace as one-year immutable and `nosniff`. The namespace is deliberately absent from Cloudflare `assets.run_worker_first`, allowing matching requests to be served without invoking Wiki's Worker.

The client starts both asset requests concurrently through the existing app-local immutable SWR provider. While they load, the existing route-modal loading presentation and cancellation/history behavior remain available. On a compatible result it renders the existing `CharacterModalShell` without changing modal DOM/CSS, sequential navigation, sharing, preferences, or term links. A failed or incompatible asset shows a retryable modal error state that can also be closed; it never renders unvalidated data.

Missing-in-version modals remain a lightweight RSC-only branch because they contain no character detail payload. Alias redirects and invalid/not-found behavior stay server-owned. Missing descriptor assets become a validated not-found hint; corrupt, oversized, or route-mismatched descriptors return an uncached 503, and the private descriptor namespace cannot be fetched directly.

## [S4] Performance and compatibility boundaries

The contextual intercepted RSC response remains `no-store`; this change does not attempt to cache slot-dependent RSC under a canonical URL. Its optimization is reducing serialization and render work to one bounded descriptor lookup and a descriptor shell. Canonical SSG artifacts, private route descriptors, and immutable modal JSON use separate cache identities.

Static asset generation is deterministic and derived only from checked-in Catalog artifacts and the selected provider's configured image origin. Vercel builds may serve the same public JSON files from their static CDN, but no route URL or provider-specific runtime contract changes. No deployment, cache purge, production mutation, lore-modal migration, or global Catalog data-contract migration is included.

## [S5] Verification boundaries

Tests cover envelope decoding and identity rejection, deterministic content-addressed materialization, lightweight route resolution including aliases and missing versions, concurrent client loading with success/retry behavior, and preservation of the existing visible modal result. Verification includes focused tests, Wiki typecheck/lint, and a Cloudflare Wiki build inspected for prerender and static modal artifacts.

## Tasks

- [x] T1: Enable canonical Vinext prerendering — acceptance: the Cloudflare Wiki build succeeds with `prerender: { routes: '*' }`, emits a prerender manifest containing representative published character routes, moves canonical HTML/RSC into Assets, and keeps prerender bodies out of the Worker bundle (covers: S2)
- [x] T2: Define and materialize immutable modal projections — acceptance: catalog-public sync writes validated content-addressed character and shared-link envelopes plus an immutable `_headers` rule under the Cloudflare asset directory, without adding the namespace to `run_worker_first` (covers: S3, S4; depends: T1)
- [x] T3: Replace found-character modal RSC payloads with descriptors — acceptance: canonical-name, alias redirect, not-found, and missing-version behavior is preserved while a found route result contains asset identities rather than character/link arrays (covers: S3, S4; depends: T2)
- [x] T4: Load and render modal assets on the client — acceptance: both resources start concurrently, validated data renders the existing character modal, and failure supports retry and close without exposing unvalidated content (covers: S3; depends: T3)
- [x] T5: Verify the integrated delivery — acceptance: focused tests, Wiki typecheck/lint, and Cloudflare Wiki build pass, and emitted artifacts demonstrate both canonical prerender output and direct static modal assets (covers: S2, S3, S4, S5; depends: T4)
