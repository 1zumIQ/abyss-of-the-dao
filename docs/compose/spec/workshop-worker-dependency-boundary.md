---
feature: workshop-worker-dependency-boundary
status: delivered
updated: 2026-08-19
branch: preview-cf
commits: 7c0ea50ed84d1c30f81a78dc47a0afeb7d8d1bb7..9728e39b2df0f8682b45370da8e0068b3bd3915b
---

# Workshop Worker Dependency Boundary

## Report

**What was built** — Local Preview Worker production modules now import exact owning domain leaves
instead of the aggregate domain barrel. The published CardManifest facade keeps the same public API,
exact-version behavior, immutable results, and caches while lazily creating its catalog loader only
when a published operation is requested. Vite applies one module-aware Cloudflare bundle-boundary
plugin to both the main graph and each separately bundled Worker; either Local Preview Worker now
fails the build if a checked-in published CardManifest payload enters its module graph.

The fresh Cloudflare artifact reduced `resolver.worker` from 941,805 to 181,282 bytes and
`workshop-preview.worker` from 1,149,267 to 467,892 bytes. Neither Worker contains published manifest
payloads. The remaining generic chunk warning belongs only to the independent 529,142-byte Vinext
browser entry; no warning limit, manual chunk policy, or Worker code-splitting override was added.

**Verification** — PASS — the new Worker plugin first failed the unfixed Cloudflare build on
`resolver.worker` plus `published-manifests/v49.ts`. PASS — Catalog Data focused tests: 2 files / 24
tests; Workshop focused Worker tests: 4 files / 50 tests; all Local Preview tests: 51 files / 483
tests. PASS — Catalog Data and Workshop typechecks, changed-scope ESLint, `git diff --check`, and
module-boundary validation across 3,401 production sources. PASS — fresh Workshop Cloudflare build
and fresh Workshop Vercel/Next 16.2.12 build. PASS — pre-commit affected gate 42/42, including
Workshop 477 files / 3,686 unit tests, workflow 8/8, Cloudflare Worker 15/15, Catalog Data 300 passed
/ 1 skipped, and verification tooling 82/82. PASS — independent review of
`934750cd9ce1..1e8dc6d37859` found no critical, major, or minor spec-compliance, correctness, or
codebase-consistency findings. No deployment, Registry publication, database operation, R2 write,
push, or release ran.

**Journey log** —

1. A top-level Vite `generateBundle` plugin cannot inspect `?worker` module graphs; Vite gives each
   Worker its own `worker.plugins` pipeline. Registering a fresh instance there produced the intended
   pre-fix failure with the exact Worker entry and payload module.
2. The retained payloads needed both sides of the ownership path repaired: explicit Worker leaf
   entries prevent domain barrel expansion, while lazy published-loader creation makes the package
   facade tree-shakeable for consumers that never request the catalog.
3. A module-identity build invariant is more stable than a byte budget for this defect: minifier and
   content changes may alter sizes, but published payload modules never belong in either Worker.

## [S1] Problem

The Cloudflare Workshop client build succeeds but emits three JavaScript chunks above Vite's
default 500 kB warning threshold. The two material outliers are the Local Preview parent Worker
and its disposable resolver Worker. Both contain the five published CardManifest payloads even
though the resolver Worker only owns the JSON/WASM solver protocol and neither Worker loads the
build-time published manifest catalog.

The pollution crosses two broad runtime entrypoints. Worker-owned modules import the complete
`@/modules/local-preview/domain` barrel for narrow solver and protocol contracts, while that barrel
re-exports CardManifest binding code. The binding reaches the
`@daoyuan/catalog-data/workshop-card-manifests` package entry, whose published loader is initialized
at module evaluation and therefore retains its five dynamic manifest imports. Vite intentionally
emits each single-entry Worker without code splitting, so every retained dynamic manifest becomes
part of the Worker file.

Raising the warning limit or globally changing Worker code splitting would hide or redistribute the
same ownership defect. The build needs an explicit dependency boundary so future barrel growth
cannot silently reintroduce the payloads.

## [S2] Design

### [S2.1] Worker-owned leaf dependencies

Production modules under `apps/workshop/src/modules/local-preview/worker` will import their runtime
values and types from the narrow Local Preview domain leaf that owns each contract. Worker code will
not enter through the aggregate `@/modules/local-preview/domain` entry. Existing public domain
exports remain available to non-Worker consumers; this refactor changes only internal dependency
ownership, not protocols or API behavior.

The owning leaf modules remain the single implementation of solver errors, schemas, codecs, limits,
snapshots, proposals, and apply-plan inputs. No Worker-local copies, compatibility adapters, or
parallel contract definitions will be introduced.

### [S2.2] Lazy published CardManifest catalog

The published CardManifest facade will preserve its existing exports, exact-version behavior,
promise caching, immutable results, and five source loaders, but it will create the
`PublishedCardManifestLoader` only when a published catalog operation is first requested. Importing
other symbols from the package entry must not evaluate or retain the published catalog.

The supported core-version list and exact membership check will continue to derive from the
CardManifest version policy. Calls that load manifests or reviewed snapshots will share one lazily
created loader, and the exact-name index will keep its existing one-promise cache.

### [S2.3] Build-enforced Worker boundary

The Workshop Vite configuration will enforce a production bundle invariant in the module-aware
`generateBundle` boundary already used to reject Development-only providers: emitted Local Preview
Worker chunks may not contain modules beneath the published CardManifest payload directory. A
violation fails the build with the Worker output and offending module identified.

This is a dependency/ownership assertion, not a byte-size snapshot. It remains stable as minifiers,
hashes, framework chunks, and manifest content change. The normal browser graph may continue to emit
the five manifests as separate on-demand chunks for consumers that explicitly use the published
catalog. Vite's global chunk warning limit and Worker code-splitting defaults remain unchanged.

### [S2.4] Compatibility and verification

Local Preview Worker request/response schemas, cancellation, nested resolver lifecycle, WASM loading,
Registry snapshot verification, CardManifest contents, and all public package exports remain
unchanged. Verification will prove the boundary with a failing pre-fix Cloudflare build, focused
package and Worker behavior tests, typechecking/lint/module-boundary checks, and fresh Cloudflare and
Vercel production builds. The final Cloudflare artifact will be inspected to confirm both Worker
files exclude published CardManifest payloads; the unrelated Vinext browser entry may independently
remain above Vite's generic 500 kB threshold.

## [S3] Out of Scope

- No change to Local Preview, resolver, Registry, CardManifest, or Tavern wire contracts.
- No change to the Rust solver or committed WASM artifact.
- No global manual chunk policy, Worker code-splitting override, or chunk warning-limit increase.
- No package migration, historical reader, compatibility layer, deployment, Registry publication,
  database operation, R2 write, push, or release.
- No optimization of the common Vinext browser entry beyond incidental tree-shaking from the owning
  dependency repair.

## Tasks

- [x] T1: Add the module-aware Worker payload boundary and reproduce the existing violation —
  acceptance: the current Cloudflare build fails closed and identifies a Local Preview Worker plus a
  module under `published-manifests` (covers: S2.3)
- [x] T2: Replace production Worker imports of the Local Preview domain barrel with owning leaf
  imports — acceptance: Worker runtime/protocol/solver tests retain their observable behavior and no
  production Worker module imports `@/modules/local-preview/domain` (covers: S2.1, S2.4; depends: T1)
- [x] T3: Make the published CardManifest facade lazy without changing its API or caches —
  acceptance: existing loader/catalog tests pass, exact unsupported versions still fail closed, and
  explicit published loads still produce all reviewed manifests (covers: S2.2, S2.4; depends: T1)
- [x] T4: Verify both delivery builds and the final artifacts — acceptance: focused tests, Workshop
  typecheck and lint, module-boundary validation, Cloudflare build, and Vercel build pass; emitted
  Local Preview Workers contain no published CardManifest payload modules; no warning threshold or
  Worker code-splitting override is introduced (covers: S2.3, S2.4; depends: T2, T3)
