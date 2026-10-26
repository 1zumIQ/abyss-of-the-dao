# ADR: Use one-way Workshop modules and explicit runtime composition

> Status: Superseded. The mechanism is implemented and enforced by `pnpm check`; current entries and entry-family policy are owned by [the entry-family ADR](./2026-08-24-module-boundaries-entry-family-policy.md) and [Workshop quality hardening](../architecture/workshop-quality-hardening.md). The [capability-package decision](./2026-10-24-capability-packages-and-domain-consolidation.md) also supersedes the original two-consumer and App-local final-ownership rules below. This record retains the original graph evidence and rejected DI alternatives, not authority to leave a capability split between an App and a package.
>
> Date: 2026-07-27.
>
> Detailed specification: [Workshop quality hardening](../architecture/workshop-quality-hardening.md).
>
> Parent decision: [modular monolith](./2026-07-15-modular-monolith.md).

## Context

File-level validation found no cross-app source imports, workspace deep imports, or cycles. Aggregating by business module nevertheless exposed a cycle among shell, content-diff, publication, validation, resolution, identity, review, authoring, assets, dymod, registry, and local-preview.

Broad client barrels imported editor/preview code into static pages; server barrels mixed public APIs with database/Workflow/Blob singleton construction; App Router `_lib` owned business orchestration; HTTP codecs, permissions, last-admin rules, and Markdown safety had competing production owners. The observed public first load was about 1.02 MiB gzip, most function traces exceeded 20 MiB, and the structure increased future schema fail-open risk. Splitting files alone cannot repair dependency direction.

## Decision drivers

Retain the modular monolith without a DI framework. Align bundles, traces, and tests with runtime ownership; give persisted/cross-process contracts one strict codec; statically distinguish delivery, application, domain, adapter, and composition responsibilities. Migrate incrementally while preserving public behavior. The original requirement to keep reuse App-local until two delivery units consumed it is superseded; complete capability ownership now follows the capability-package specification.

## Considered options

### 1. Split large files while retaining root barrels

Rejected: fewer lines do not repair client/server boundaries, side effects, or dependency direction.

### 2. Introduce a DI container and global service registry

Rejected: existing ports and adapters suffice. A global container adds indirect dependencies, test assembly, and runtime failure modes.

### 3. Retain the modular monolith with explicit entries and focused composition roots

Selected: assign identity, status, codecs, policies, and application services to their existing bounded contexts and enforce direction through focused exports and static gates.

## Decision

1. `app/**` owns delivery adapters: decode requests/params with strict codecs, apply route auth/cache policy, call the owning application behavior, and construct responses. Cross-transaction orchestration, Workflow dispatch, retries, projections, and business policy belong to the owning module.
2. Publication owns publication identity, attempts, and release status; review consumes its contracts one-way. Temporary narrow re-exports may bridge old locations but cannot duplicate schemas.
3. Persisted, HTTP, Worker, and cross-process codecs follow their owning domain/transport. Writers and readers share the codec; unknown future `schemaVersion` values fail closed.
4. UI modules expose server-safe/static leaves, narrow client entries, and type/pure-presentation entries as needed. A root `'use client'` directive must not turn all exports into client boundaries.
5. Server modules separate side-effect-free domain/application/port APIs, focused adapters, and explicit `server/runtime` composition. Low-level adapters cannot import a helper back from a composition root.
6. Construct runtime singletons only in explicit route, workflow, worker, or owning-module composition entries. Ordinary imports must not open databases, read environment configuration, or import unrelated providers.
7. Validate both file and source-area/module graphs. Unregistered module SCCs are forbidden; temporary re-exports need retirement conditions.
8. Correctness-critical policy has one production implementation per owning context. Callers reuse the policy/query rather than copying SQL predicates or regexes.
9. Preserve existing public facades while extracting pure reducers/projections, I/O coordination, and lifecycle/lease/cancellation ownership. Do not rewrite protocol, UI, and persistence in the same slice.
10. Historical admission rule, superseded: the original design required two delivery-unit consumers and left Workshop helpers/policies App-local. The current ownership rule permits complete App-owned page features and packages with demonstrated shared, dependency, runtime, verification or maintenance benefits. Components, state, queries, styles and tests stay cohesive; packages never depend on App source.
11. Separate consumer lifecycles: long-lived `RegistrySession` owns a verified, pinned-generation public Registry handle, public projection queries, and on-demand ReleaseDocument reads. Lazy `PreviewSession` loads Solver Worker, WASM, Tavern, and the local closure on first join, lock, import, dependency preview, or local configuration, using snapshot bytes from that same RegistrySession. These are focused registry/local-preview compositions, not a general session framework. Do not create a second Registry Worker unless reproducible measurements show public main-thread queries exceed budget; a later execution-location change must preserve contracts.

## Consequences

### Positive

Import graphs express route and client/server ownership. Public bundles and lightweight functions avoid unrelated editors, Sharp, and Workflow. Contracts and policies have one owner; services/adapters can be tested independently and large units split incrementally.

### Costs

Migration requires focused entries, bounded temporary re-exports, SCC inventory and removal order, import updates, and reproducible bundle/trace measurements.

### Guardrails

Do not create universal root utils/services/components barrels, wrap every pure function in DI, split files solely for line counts, introduce speculative package APIs, hide poisoning with type assertions/dynamic imports, duplicate implementations in re-exports, or change URL, HTTP, Auth, RBAC, Registry, or DOM/CSS behavior.

## Decision log

| ID | Question | Status | Outcome |
| --- | --- | --- | --- |
| D-001 | May `app/**` own cross-transaction orchestration? | Proposed | Delivery adapters only |
| D-002 | Who owns publication/review identity and status? | Proposed | Publication; review consumes one-way |
| D-003 | May UI/routes define codec subsets independently? | Proposed | Writers/readers share the owning codec |
| D-004 | Explicit static/client/server/runtime entries? | Proposed | Yes; no mixed root barrel |
| D-005 | General DI container? | Rejected | Explicit composition functions/entries |
| D-006 | Module SCC validation? | Proposed | Alongside file-cycle checks |
| D-007 | Move Workshop helpers to shared packages by default? | Superseded | Original two-consumer rejection replaced by complete capability ownership; see the capability-package decision |
| D-008 | Eager Worker for both Registry and Preview? | Accepted | Lightweight RegistrySession plus lazy PreviewSession, one pinned generation, no second prebuilt Worker |
