---
feature: modal-static-assets
status: delivered
updated: 2026-08-09
branch: compose/modal-static-assets
commits: e30f24a93440c7dbcdb6c004a8e79890d1f7d54a..1ce896691dd1bbb06be090f3603e52c032ed3e02
---

# Modal Static Assets

## Report

Delivered the modal request path as a build-artifact lookup. Catalog indexes, Character files and Lore indexes are now loaded only by `sync-modal-assets`; the same in-memory generation pass writes all fingerprinted character/link JSON and the typed generated manifest. Intercepted modal RSC imports only the manifest resolver, performs own-property O(1) canonical/alias/missing-version lookup, and returns two immutable asset references. Its request graph cannot import Catalog/Lore loaders, full projection construction, image-origin projection, Node crypto, or SHA-256. Share/embed retain the existing complete server projection.

The focused `CharacterRecord` codec is now owned by `@daoyuan/catalog/character/domain/contracts` and reused by Catalog Data and Wiki's modal wire codec. Fingerprinted asset reads retain the 2 MiB limit, current-envelope Zod decode, `sourceVersion`/`generatedAt` identity checks, immutable SWR behavior and retry/close UI, but no longer calculate browser Web Crypto body hashes. Normal API projections still validate their revision response header.

Verification completed on the delivered commits:

- focused modal/manifest/client/Catalog tests, Wiki typecheck and lint, the request-graph regression, and module-boundary validation passed; the final affected hook completed 41/41 tasks, with Wiki at 223 passed files / 5 skipped and 1482 passed tests / 34 skipped;
- the final Cloudflare Wiki build completed with 770 prerendered routes, 769 canonical character routes materialized into Assets, and the existing unrelated single prerender error; final Wrangler dry-run reported 1789 modules, 11,330.14 KiB module size, and 11,755.34 KiB upload / 3,165.23 KiB gzip;
- the final Vercel Wiki build compiled successfully, generated 9069/9069 static pages, and continued to classify canonical character and modal routes as SSG; route-runtime boundary verification passed;
- local Wrangler preview returned canonical HTML (301,303 B) and canonical RSC (38,181 B) from `X-Daoyuan-Prerender: ASSET`; the first contextual modal renderer response after startup returned a 154,711 B RSC payload with two modal asset references and approximately 30 ms Wrangler handling time (31 ms client TTFB); the representative JSON returned `200` with one-year immutable caching, while the retired descriptor and private prerender namespaces returned `404 no-store`;
- repeated Cloudflare syncs produced the same generated manifest digest, `0a32358d415994063dd456dc2bfd65b7e10484114058fa122d4ad525ed16c0b9`.

The independent review found four correctness risks around prototype-chain request keys, provider-specific image origins, historical additive Character fields, and stale retired descriptors. All were fixed and the reviewer confirmed them closed, with no Blocker/P1/P2 findings and a ready assessment. Its remaining P3 prototype-key build concern was then fixed in `1ce896691` with prototype-safe alias generation, own-property schema checks and focused coverage; the user waived another reviewer pass after the final checks.

Residual risks are operational: the final Worker is 93.23 KiB above the Cloudflare free 3 MiB gzip limit but remains below the paid 10 MiB limit; there is no production CDN or true cold-isolate telemetry; and the canonical shim depends on Vinext beta.5 prerender-manifest and compatibility-header behavior, so a Vinext upgrade must retain the build and protocol probes. The lightweight Worker shim remains intentional because one canonical URL must negotiate HTML, context-free RSC, Markdown and contextual Flight variants correctly; only strict canonical HTML/RSC bypass Vinext rendering through `ASSETS.fetch`.

### Journey

1. Established canonical prerender Assets and immutable modal JSON as separate cache identities.
2. Moved Character codec ownership to Catalog domain and generated the typed manifest in the asset pass.
3. Replaced request-time descriptor/projection fallback with the manifest-only asset route.
4. Removed browser body hashing while retaining protocol and identity validation.
5. Closed review findings, verified both providers and local protocols, and recorded the Worker size boundary.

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
- [x] T7: Generate one typed modal asset manifest with the assets — acceptance: one deterministic generator result produces every fingerprinted JSON body and a compact typed module whose identities and timestamps are the exact resource values, covering canonical, alias, missing-version and shared-links cases (covers: S3, S4, S5; depends: T6)
- [x] T8: Replace request-time descriptor/fallback work with manifest lookup — acceptance: both intercepted modal routes resolve from the generated module in O(1), the private descriptor request boundary is removed, and the request graph cannot invoke Catalog/Lore loaders, projection creation, image projection or SHA-256 (covers: S1, S3, S4; depends: T7)
- [x] T9: Remove browser body hashing for fingerprinted modal assets — acceptance: asset references bind revision to pathname, the client retains bounded unknown decoding and source identity checks, ordinary API revision-header validation remains unchanged, and retry/close behavior is preserved (covers: S3, S4, S5; depends: T7)
- [x] T10: Verify both delivery targets and runtime probes — acceptance: focused tests, Wiki checks, module boundaries, Cloudflare/Vercel builds, Wrangler dry-run and local preview probes pass or have explicitly evidenced external blockers; modal RSC size/time and absence of request-time Catalog/hash work are recorded (covers: S2, S4, S5; depends: T8, T9)
