# ADR: Narrow page dependencies while retaining shared client infrastructure

> Status: Frozen. Decision baseline frozen on 2026-07-28; the first implementation slice and regression gates landed from that date, with further slices ongoing.
>
> Date: 2026-07-28.
>
> Scope: App Router pages, layouts, and client composition in `apps/wiki` and `apps/workshop`.
>
> Stable summary: [project structure](../architecture/project-structure.md).

## Context

At the original baseline, Wiki and Workshop composed App-local Providers, shells and interactive leaves from Server layouts. Under the [capability-package amendment](./2026-10-24-capability-packages-and-domain-consolidation.md), complete feature and client-integration implementations move to their owners while Apps mount them from route/layout adapters; the remaining migration is not claimed complete. Shared `@daoyuan/catalog`, `@daoyuan/ui`, and `@daoyuan/auth` entries do not imply identical Catalog/Modal/Preferences and Registry/Preview/Browser Auth lifecycles.

The targets are provable sibling-page coupling and route-specific heavy dependencies imported through aggregated entries. Genuine cross-route Auth, Preferences, navigation history and Modal state have a persistent layout lifetime; their implementation belongs to the owning capability package mounted by that layout. Shared content-hashed chunks can remain cached across navigation; root placement or warm-cache transmission alone does not justify runtime redesign. This decision defines boundaries and scope, rather than claiming every repair is complete.

## Decision drivers

Retain default Server pages, SSR/metadata/policy, URLs, Modal/history, Auth, caching, DOM/CSS, and behavior. Remove unrelated dependencies demonstrated by graphs and fresh production artifacts. Use small reversible leaves/route-owned splits; do not create a shared Wiki/Workshop route-shell runtime.

## Decision

### 1. Route and data ownership

`page.tsx` and `layout.tsx` remain Server Components by default. Route adapters or page-local Server sections parse params, call package-owned reads, metadata construction and authorization operations, and apply framework response/not-found handling. They do not implement business queries or policy. Mount those operations/providers from a layout only when all children need their navigation-persistent lifetime. Pass compact serializable DTOs across client boundaries or compose Server results through `children`/named slots.

### 2. Retain genuine global Providers

Narrow persistent client dependency graphs without banning root Client Providers. Genuine global state remains in its capability package, mounted persistently through leaves and Server-rendered children/slots. App layout placement does not transfer state ownership to the App. Global composition must not statically import editors, Markdown renderers, or other page runtimes. Preserve each application's distinct lifecycles. Target Workshop Client and Catalog Browser may own their respective client integration and complete feature state; this does not authorize a universal Wiki/Workshop session, locator or route-shell runtime. Apps retain configured mounting and route composition.

### 3. Remove clear sibling-page coupling

Use route-owned leaves, exact wrappers, or resolvers when a static graph reaches a mutually exclusive sibling page, a wrapper imports several page implementations, a resolver imports unrelated projections/queries, or a barrel adds unused client references/server traces. Split along existing ownership without plugins, factories, or configuration protocols.

| Boundary | Policy |
| --- | --- |
| Pages, layouts, global Providers, Client Components | Leaf imports that avoid siblings |
| Lightweight same-runtime internal primitives | Narrow barrels may remain |
| Old broad app-internal barrel | Update consumers/tests and delete; no shim |
| Public `@daoyuan/*` API | Explicit compatible subpath exports |
| Old entry with real external consumers | Temporary one-to-one leaf re-export with retirement deadline |

The original example imported `RegistryPage` from an App-local concrete leaf instead of the aggregate Registry barrel. The target uses an explicit leaf of `@daoyuan/registry` with the same narrow closure; moving that broad barrel into a package would not satisfy this rule. Static imports from `'use client'` enter the client graph. Tests are not compatibility consumers; migrate them with internal entry changes. Compatibility is reserved for real public contracts and cannot reaggregate sibling pages.

### 4. Remove accidental Markdown dependencies

Only routes that render/edit Markdown statically import its parser/renderer. Directories, filters, ordinary creation forms, and non-README editors must not carry it through wrappers or barrels.

Isolation does not require universal Server rendering. First repair route ownership. Move presentation server-side only when it needs no browser state/events/live input, preserves safety policy and HTML/plugin trust, retains DOM/CSS/accessibility/rendering semantics, and creates no parallel renderer or cross-app abstraction. Editors/live previews remain client leaves. Lightweight summaries are judged by actual dependencies; server-only Markdown safety parsing remains with its own runtime.

Prefer natural route segments, Server Components, and leaves. Dynamically load browser-only, noninitial heavy editors/graphs/Worker/WASM at the owning route or first real interaction; do not dynamically load every small component.

### 5. Avoid speculative changes to cached shared infrastructure

Shared Provider semantics, persistent root layouts, warm content-hashed caches, neutral UI, and the mere presence of shared modules are not enough to justify refactoring. Require separate production evidence of cold-start, main-thread, hydration, or unrelated import-chain cost before moving Providers or rewriting state/runtime.

### 6. Implementation slices

Implement and verify Wiki/Workshop separately. Each slice handles one chain reproducible in a fresh production build, prioritizing heavy Markdown/CodeMirror leakage over lightweight coupling at equal risk. Repair, static graph gate, and post-build manifest gate belong to one slice. Do not preemptively clean unrepeatable candidates, neighboring barrels, Providers, or shared infrastructure. This decision's sequence is not itself runtime-edit authorization.

## Initial implementation candidates

Reconfirm all candidates against current source and a fresh build. The initial audit identified Wiki root Modal/Gallery aggregation and shared Lore directory/body composition; Workshop consumer wrappers and authoring/registry UI aggregation could import README, CodeMirror, and unrelated editor pages. These are candidates, not proof of current defects or completed repairs.

## Validation

Each implemented slice must prove removal from the target production client-reference manifest/server trace/bundle, retention on actual Markdown routes, and unchanged URL/metadata/Modal/history/Auth/cache/SSR/DOM/CSS/interactions. Run owning-workspace typecheck, relevant behavior tests, and production build, recording comparable before/after bytes and chains.

Reuse `tooling/verification` static graphs and existing Next manifest/Workshop budget readers for a few exact regression gates. Assert stable route/package/runtime identities, not chunk names, content hashes, exact bytes, or bundler IDs. Cover repaired recurrence-prone chains without a universal route/barrel framework.

Static gates run in normal architecture tests and `pnpm check`, independent of `.next` or a prior build. Artifact gates read fresh completed builds in `verify:local` and CI build verification. `pnpm check` must not implicitly run production builds for artifact assertions.

## Considered alternatives

### Extract a unified Wiki/Workshop route shell

Rejected: different state semantics would require optional Provider unions, configuration registries, or locators and enlarge boundaries.

### Remove every Client Provider from root layouts

Rejected: cross-route state must survive navigation; relocating it changes lifecycles or duplicates instances.

### Dynamically load every Client Component

Rejected: adds requests/loading/complexity without fixing ownership.

### Rely entirely on tree shaking

Rejected: client aggregates, CSS side effects, traces, and bundler boundaries need evidence from exact leaves and actual production artifacts.

## Consequences

### Positive

Unrelated pages avoid sibling/Markdown costs while preserving global state and cache reuse. Import graphs explain ownership, and each chain can be repaired and rolled back independently.

### Costs

Imports need mechanical updates, some aggregates become page leaves, public compatibility entries need retirement conditions, and each slice needs fresh build evidence.

### Guardrails

Preserve URL/API/Auth/cache/Modal/history/DOM/CSS/accessibility. Do not rewrite shared state, create a common route shell/empty shared package, ban all barrels, mask ownership with dynamic imports, or treat this ADR alone as runtime implementation authority.

## Decision log

| ID | Status | Decision |
| --- | --- | --- |
| D-001 | Rejected | No shared Wiki/Workshop route-shell runtime |
| D-002 | Rejected | Do not lift every read to layout; lift only stable all-child semantics |
| D-003 | Rejected | Do not ban root Client Providers |
| D-004 | Accepted | Remove proven sibling coupling and Markdown leakage with leaves and artifact evidence |
| D-005 | Rejected | Do not refactor cached infrastructure without independent cost evidence |
| D-006 | Rejected | Do not apply dynamic imports universally |
| D-007 | Accepted | Reuse graph/build gates for actually repaired chains |
| D-008 | Accepted | Graphs in `pnpm check`; manifest assertions after builds |
| D-009 | Accepted | Separate apps and handle one proven chain per slice, heavy runtime first |
| D-010 | Rejected | No blanket barrel ban; boundary leaves and explicit public exports |
| D-011 | Rejected | Markdown isolation does not require universal Server rendering |
