# ADR: Choose the Workshop local resolver backend

> Status: Accepted; Route A implemented
>
> Date: 2026-07-20; accepted/implemented 2026-07-21
>
> Predecessor: [Local preview and Registry](./2026-07-20-workshop-local-preview-and-registry-index.md)
>
> Specifications: [Local preview](../architecture/workshop-local-configuration-preview.md), [Content platform](../architecture/workshop-content-platform.md)

## Context

The preview ADR requires a maintained browser-Worker-compatible solver and a thin Workshop adapter. If none qualifies, return to an ADR checkpoint rather than revive naive recursion or build a generic SAT/CDCL/PubGrub kernel.

Choose one exact release per package under dependency/conflict/core/pin/exclusion/presence constraints; propagate/learn/backjump instead of declaring failure after the highest version fails. Select packages by minimum remaining candidates then full ID; versions by hard pin, installed preference, descending SemVer. Commit complete closures only; failures expose domain reasons; cancellation/exhaustion/staleness yield no verdict. Worker owns solving; strict `semver` owns ranges and graphlib owns the selected graph.

The 2026-07-20 audit found no qualifying JS/browser artifact. Route A adopted Rust PubGrub through a minimal delivery-unit WASM bridge, without changing privacy/product/Registry/Worker boundaries.

## Audit findings

### 1. Reject @cordisjs/solvent 0.1.0

The only general JS PubGrub npm candidate was small browser-compatible ESM, but reproducibly returned false UNSAT in a Chromium module Worker:

```text
root@1 -> a * + b *
a@2   -> c 2.x
a@1   -> c 1.x
b@1   -> c 1.x
c      = 2, 1
```

The valid `a@1 + b@1 + c@1` solution was rejected after incorrect range tightening following backjump. Its API also lacked dynamic MRV, direct versioned bidirectional conflicts, cancellation/watchdog/metrics hooks, and accessible derivation causes; loose ranges turned invalid syntax into empty sets. These are not thin-adapter fixes.

The audit found one release/maintainer, missing metadata/provenance and tarball source/license/readme, with gitHead pointing to a repository commit lacking solver source. Evidence: [Registry metadata](https://registry.npmjs.org/%40cordisjs%2Fsolvent), [tarball inventory](https://unpkg.com/@cordisjs/solvent@0.1.0/?meta), [resolver](https://unpkg.com/@cordisjs/solvent@0.1.0/lib/resolver/index.js), [gitHead commit](https://github.com/cordiverse/webui/commit/5f7c30e61eaf5a51a2d46890606af85d37a9bc18).

### 2. Reject thin adaptation of elm-solve-deps-wasm 2.0.0

This Rust PubGrub wrapper fixes identity/schema/version semantics to Elm and ships Node-target CJS using util/path/fs. Browser adaptation would require a fork/new WASM bridge. Its audited last release was 2024-07-09 under MPL-2.0. Evidence: [package](https://www.npmjs.com/package/elm-solve-deps-wasm), [repository](https://github.com/mpizenberg/elm-solve-deps-wasm), [Rust API](https://github.com/mpizenberg/elm-solve-deps-wasm/blob/main/src/lib.rs).

### 3. Reject other specialized JS and TS results

[The GitHub-only TypeScript implementation](https://github.com/swapnilraj/pubgrub-typescript) had no npm release/license/acceptable maintenance or advanced backtracking coverage. Other results were range intersections, greedy/topological tools, or Node-only full package-manager internals rather than embeddable Worker solvers.

### 4. Reject generic modeling backends as thin adapters

Z3/MiniZinc/CP-SAT would make Workshop own full constraint encoding, stable first-solution policy, labels/core shrinking/domain explanations, higher-version explanations, cancellation/unknown/OOM/metrics, and WASM delivery. Audited Z3 distribution was about 35.5 MiB and required SharedArrayBuffer/isolation/extra workers; third-party OR-Tools was about 333 MiB and also required isolation. The small logic-solver lacked modern maintenance/cancellation/reason graphs. Evidence: [Z3 JS](https://github.com/Z3Prover/z3/tree/master/src/api/js), [OR-Tools wrapper](https://github.com/Axelwickm/or-tools-wasm).

## Decision

Route A preserves all V1 semantics. The [capability-package amendment](./2026-10-24-capability-packages-and-domain-consolidation.md)
assigns the complete local-preview implementation to Previewer and shared solver
semantics to Domain. The backend acceptance evidence below remains historical;
it does not establish completion of the target package migration or the shared
Domain semantic-vector corpus required by the current specification:


- The accepted minimal Rust source was originally `apps/workshop/solver`; its owner is now Previewer at `packages/previewer/solver`. The audited baseline pinned Rust `1.92.0`, `pubgrub = 0.4.0` and `wasm-bindgen = 0.2.126` with a complete checksum-locked Cargo graph; checked-in toolchain/lockfiles own current versions.
- TS validates pinned Index with strict Zod/semver and compiles bounded discrete candidates/dependencies/conflicts/preferences. WASM parses neither SemVer nor Registry/user bodies.
- Rust calls upstream PubGrub with bounded watchdog/cancellation and versioned JSON results. Adapter-internal conflict encodings, synthetic nodes, panics, and derivation internals never escape domain boundaries.
- Initialize WASM lazily at first real Worker solve. Main-thread duties are constrained public I/O and React projection; no server resolver/Neon fallback/private-body uploads.
- Commit the Previewer-owned browser artifacts at `packages/previewer/generated/resolver` (originally `apps/workshop/generated/resolver`). Ordinary App builds need no Rust. Preserve the public `build:resolver-wasm` and `verify:resolver-wasm` entrypoints; the owner runs format/Clippy/tests/locked release rebuild/generated diff.
- Do not vendor/patch upstream PubGrub. Record MPL-2.0 provenance/distribution in the solver README. Upgrades repeat license/dependency audit, differential/property tests, reproducibility, real Worker, and production build verification.

Reject Route B's first-party generic JS fork/local solvent patch. Reject Route C's reduced search; adding/upgrading/latest preference/repair/cross-candidate resolution remain supported.

## Acceptance evidence

The false-UNSAT regression resolves correctly; differential tests cover 500 random graphs against bounded exhaustive oracles, and 200 input-permutation cases establish determinism. Rust/TS tests cover dependencies, conflicts, pins/exclusions, withdrawn/yanked pruning, core roots, reasons, invalid/future schemas, and hidden synthetic nodes.

Strict input/output codecs reject invalid Registry/SemVer rather than treating it as no versions. Cancellation/deadlines/watchdog/Worker/malformed results yield no verdict with bounded counters/time/memory metrics. Real runtime verifies `Index solve -> exact ReleaseDocument hydration -> atomic commit -> whole-action undo` in Chromium Worker and production build. The accepted implementation used protocol V4 with explicit V1-V3 readers and current-only writers; later lineage/retirement decisions own current support.

## Consequences

Previewer retains one Rust/WASM source boundary, with no second service/database/user-state protocol. Existing semver/graphlib/codecs/keyrings/artifact validation/layout keep their owners. The retired server-owned consumer-configuration service/storage/private-body upload remain retired; Domain's explicit pre-publication candidate solver is a separate supported operation; this ADR authorizes neither revival nor old-data deletion. Backend/toolchain/conflict-semantic changes require this audit's full evidence, not silent routine dependency updates.
