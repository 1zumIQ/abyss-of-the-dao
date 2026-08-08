---
feature: modal-static-assets
status: in-progress
updated: 2026-08-09
branch: compose/modal-static-assets
commits: 848237ed8e432c3bbaba48b4219672613c78dcfc..<head-sha>
---

# Modal Static Assets

## Report


## [S1] Problem

Wiki canonical character pages are now served from prerendered Cloudflare Assets through a lightweight negotiation shim. Intercepted character modals remain contextual `no-store` RSC responses, but their asset references are not yet a single build artifact consumed identically by both providers: Cloudflare performs a private descriptor Assets lookup, while the no-hint fallback can still load Dataset indexes, Character files and Lore indexes, rebuild projections, and calculate SHA-256 in a Worker isolate. The browser also recalculates SHA-256 over already fingerprinted modal asset bodies. These costs and duplicate trust checks are unnecessary because the Catalog inputs are immutable build artifacts.

## [S2] Canonical prerender contract

The Cloudflare Vinext configuration enables `prerender: { routes: '*' }`. Existing canonical paths, `generateStaticParams`, metadata, redirects, content negotiation, and Vercel behavior remain unchanged. This is canonical route prerendering, not `output: 'export'`: dynamic APIs and contextual parallel-slot RSC requests remain Worker-owned.

The Cloudflare build must emit a prerender manifest and static HTML/RSC artifacts for representative published character routes. Vinext beta.5 writes those artifacts below `dist/server`; with Wrangler `no_bundle`, that turns 251 MiB of static output into Worker modules and exceeds Cloudflare's 3/10 MiB compressed Worker limit. Wiki therefore materializes rendered canonical character HTML, RSC, and their response-header metadata into a private `/_daoyuan/prerender/` Assets namespace, then removes the redundant server copies before packaging. The Worker performs only HTML/RSC content negotiation and an Assets binding read for canonical requests; contextual RSC requests with navigation/slot context continue to Vinext. Direct access to the private artifact namespace fails closed. Build verification, rather than source-text assertions, proves that the installed Vinext version accepts and applies the option and that the deployable Worker remains below the paid-plan size limit.

## [S3] Modal asset contract

One modal asset generation pass loads the checked-in Catalog artifacts, constructs and hashes every public projection, and derives a deterministic typed `modal-assets-manifest` from those exact in-memory resources before writing either output. The generated module is imported into the server bundle and contains a compact global route-name table plus per-version buckets. Together they cover canonical name lookup, alias-to-canonical resolution, missing-in-version resolution, `versionsWithCharacter`, one shared links asset identity per version, and each present character's asset identity. Runtime resolution is an O(1) lookup with no database, KV, Assets binding, filesystem, network, Catalog loader, projection builder, or cryptographic work.

The manifest is a generated TypeScript module validated by the build-time schema and checked with `satisfies` against its focused type. It is regenerated before both Vinext and Next builds from the selected provider's image-origin configuration, so its paths, revisions and timestamps are produced in the same pass as the corresponding public JSON. Request code imports only the generated data and pure route decoder. The generator remains server/build-only and is not reachable from the modal request graph.

The descriptor identifies two immutable JSON assets:

- a per-character projection containing `sourceVersion`, `generatedAt`, the character record, and the versions in which that character exists;
- a per-version shared link projection containing `sourceVersion`, `generatedAt`, character navigation entries, and the compact lore fields required to build links.

Both projections use a current-only versioned envelope owned by Wiki's app-local Catalog client-data module. `CharacterRecord` and its focused Zod schema are owned by the explicit `@daoyuan/catalog/character/domain/contracts` entry; Catalog Data reuses that schema for the Dataset Character envelope and Wiki reuses it for the browser wire codec. Readers treat response bodies as `unknown`, decode with Zod, reject unsupported schema versions, enforce the existing 2 MiB response budget, and verify `sourceVersion` and `generatedAt`. The descriptor revision must match the hash embedded in the pathname. The browser does not hash the response body again: the content-addressed URL is the immutable cache identity, while ordinary API projections retain their existing response-header revision validation.

The Wiki catalog-public sync materializes the projections under `/_daoyuan/catalog-modal/` for both `public` and the built Cloudflare client asset directory. A static `_headers` rule marks only this fingerprinted namespace as one-year immutable and `nosniff`. The namespace is deliberately absent from Cloudflare `assets.run_worker_first`, allowing matching requests to be served without invoking Wiki's Worker.

The client starts both asset requests concurrently through the existing app-local immutable SWR provider. While they load, the existing route-modal loading presentation and cancellation/history behavior remain available. On a compatible result it renders the existing `CharacterModalShell` without changing modal DOM/CSS, sequential navigation, sharing, preferences, or term links. A failed or incompatible asset shows a retryable modal error state that can also be closed; it never renders unvalidated data.

Missing-in-version modals remain a lightweight RSC-only branch because they contain no character detail payload. Alias redirects and invalid/not-found behavior stay server-owned. The obsolete private descriptor namespace and trusted request header are removed; unknown route names resolve to not-found directly from the generated manifest.

## [S4] Performance and compatibility boundaries

The contextual intercepted RSC response remains `no-store`; this change does not attempt to cache slot-dependent RSC under a canonical URL. Its optimization is reducing serialization and render work to one in-bundle O(1) manifest lookup and a descriptor shell. Canonical SSG artifacts and immutable modal JSON use separate cache identities. The canonical Worker shim remains because HTML, context-free RSC, Markdown, query-bearing requests and contextual Flight variants share route URLs and require correct content negotiation; strict canonical HTML/RSC continue to use only `ASSETS.fetch`, never Vinext rendering or its cache adapter.

Static asset generation is deterministic and derived only from checked-in Catalog artifacts and the selected provider's configured image origin. Vercel builds may serve the same public JSON files from their static CDN, but no route URL or provider-specific runtime contract changes. No deployment, cache purge, production mutation, lore-modal migration, or global Catalog data-contract migration is included.

## [S5] Verification boundaries

Tests cover the Character domain codec, envelope decoding and identity rejection without browser hashing, deterministic same-pass asset/manifest generation, O(1) manifest resolution including aliases and missing versions, concurrent client loading with success/retry behavior, and preservation of the existing visible modal result. A request-graph regression test proves intercepted modal resolution cannot call Dataset/Character/Lore loaders, projection construction, image-origin projection, or SHA-256. Verification includes focused tests, Wiki typecheck/lint, module-boundary validation, both provider builds, Wrangler size inspection, and local preview probes for canonical HTML/RSC, contextual modal RSC, immutable JSON, and private namespaces.

## Tasks

- [x] T1: Enable canonical Vinext prerendering — acceptance: the Cloudflare Wiki build succeeds with `prerender: { routes: '*' }`, emits a prerender manifest containing representative published character routes, moves canonical HTML/RSC into Assets, and keeps prerender bodies out of the Worker bundle (covers: S2)
- [x] T2: Define and materialize immutable modal projections — acceptance: catalog-public sync writes validated content-addressed character and shared-link envelopes plus an immutable `_headers` rule under the Cloudflare asset directory, without adding the namespace to `run_worker_first` (covers: S3, S4; depends: T1)
- [x] T3: Replace found-character modal RSC payloads with descriptors — acceptance: canonical-name, alias redirect, not-found, and missing-version behavior is preserved while a found route result contains asset identities rather than character/link arrays (covers: S3, S4; depends: T2)
- [x] T4: Load and render modal assets on the client — acceptance: both resources start concurrently, validated data renders the existing character modal, and failure supports retry and close without exposing unvalidated content (covers: S3; depends: T3)
- [x] T5: Verify the integrated delivery — acceptance: focused tests, Wiki typecheck/lint, and Cloudflare Wiki build pass, and emitted artifacts demonstrate both canonical prerender output and direct static modal assets (covers: S2, S3, S4, S5; depends: T4)
- [x] T6: Move the CharacterRecord codec to Catalog domain — acceptance: Catalog Data and Wiki modal codecs reuse the explicit Catalog character contract with no duplicated field schema or browser import from Catalog Data artifacts (covers: S3, S5)
- [ ] T7: Generate one typed modal asset manifest with the assets — acceptance: one deterministic generator result produces every fingerprinted JSON body and a compact typed module whose identities and timestamps are the exact resource values, covering canonical, alias, missing-version and shared-links cases (covers: S3, S4, S5; depends: T6)
- [ ] T8: Replace request-time descriptor/fallback work with manifest lookup — acceptance: both intercepted modal routes resolve from the generated module in O(1), the private descriptor request boundary is removed, and the request graph cannot invoke Catalog/Lore loaders, projection creation, image projection or SHA-256 (covers: S1, S3, S4; depends: T7)
- [ ] T9: Remove browser body hashing for fingerprinted modal assets — acceptance: asset references bind revision to pathname, the client retains bounded unknown decoding and source identity checks, ordinary API revision-header validation remains unchanged, and retry/close behavior is preserved (covers: S3, S4, S5; depends: T7)
- [ ] T10: Verify both delivery targets and runtime probes — acceptance: focused tests, Wiki checks, module boundaries, Cloudflare/Vercel builds, Wrangler dry-run and local preview probes pass or have explicitly evidenced external blockers; modal RSC size/time and absence of request-time Catalog/hash work are recorded (covers: S2, S4, S5; depends: T8, T9)
