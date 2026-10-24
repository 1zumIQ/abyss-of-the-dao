# Capability Package Boundaries

Status: accepted target architecture. This specification defines responsibilities,
dependency constraints and ownership invariants. It does not describe the current
source layout. [Project structure](./project-structure.md) records the current
workspace inventory; the [capability-package ADR](../decisions/2026-10-24-capability-packages-and-domain-consolidation.md)
records the decision and its rationale.

## Package boundaries

A package owns a cohesive business capability or infrastructure responsibility and
may serve a single app. Consumer count does not determine package eligibility.
Implementation and relevant tests share the same owner. Packages declare their
actual dependencies and runtime requirements and expose explicit capability
entries; a package does not require a generic API or a separate service layer.

| Package | Owned responsibility | Outside its boundary |
| --- | --- | --- |
| `@daoyuan/domain` | Composition, validation and Tavern interoperability contracts for base-card components and Mod/DLC. Owns CardManifest definitions and rules; Draft/Entry/Manifest models, deterministic transformations, dependency resolution, pure validation and resource analysis, compilation and archiving; `.dymod` and public Registry contracts/verification; Tavern protocols and shared apply rules; opening presets and rules. | Generated-data loading, database access, HTTP/R2/Registry I/O, environment lookup, private-key configuration, Workflow scheduling, feature UI and actual Tavern Host execution. |
| `@daoyuan/applause` | Applause contracts and rules, counts, quota, rankings, client state, feature UI, Redis operations and persisted codecs. | Permanent character identity authority, authentication issuance/verification composition, trusted request extraction, platform configuration and page composition. |
| `@daoyuan/previewer` | Local configuration preview: domain/session state, lifecycle, view model, feature UI, Worker execution and Rust/WASM resolver implementation and artifacts. | Registry/Auth application composition, provider bindings, configured Worker entrypoints, route/navigation and application shell. |
| `@daoyuan/editor` | Content editor state, forms, local validation, entry/section changes, diff and issue presentation, and independently usable editor components. | Server queries/mutations, authorization, Review/Publication/Registry composition, submission/page shells, application Header and routing. |
| `@daoyuan/tavern-runtime` | Tavern Host/controller, installation, persistence, recovery, lifecycle, entry-index state, public Host API and browser-host HTTP/embedding capabilities. | Character Creator behavior, deployment/release configuration, final script assembly and CDN publication. |
| `@daoyuan/character-creator` | Vue character-creation UI, preset selection, Draft state/persistence, random draw/selection behavior, MVU and creation-specific Host orchestration. | Shared opening rules, original data pools/generation, general Tavern installation/recovery, final Regex/IIFE assembly and CDN publication. |

Domain includes Mod Content; there is no separate `mod-content` package. Its scope
is the composition, validation and Tavern interoperability contracts for base-card
components and Mod/DLC. CardManifest defines the base card's component identities,
membership, dependencies/conflicts, source bindings and integrity rules within
this domain; it does not make the base card a Mod/DLC package. Drafts and immutable
signed releases retain separate models and compatibility semantics.

## Content, data and foundation responsibilities

| Owner | Target responsibility |
| --- | --- |
| `@daoyuan/content` | Game-version authority; character/lore/fortune models and routes; image contracts/limits; content search, agent knowledge and term domain/index; permanent character identities; Wiki Modal data contracts; content-aware portrait grouping, term popovers and term-aware Markdown; non-Workshop embed message/theme contracts and adapters. |
| `@daoyuan/data` | Original game/card/opening inputs, deterministic generators, generated artifacts, projections and loaders. CardManifest definitions are consumed from Domain. |
| `@daoyuan/ui` | Neutral presentation primitives, including Modal frame/media/layout/entry/vertical-cover, generic messages and CSS. No content identity, term resolution or Workshop policy. |
| Existing foundation packages | Auth, Schema, Search, Rule Engine, I18N, Monitoring and the other established foundations retain their specific responsibilities. |

Permanent character identity, including retired identities, has one authority in
Content. Applause owns eligibility and other applause-specific policies. Data
owns the derived public registry. Opening pools are data; shared preset/mode
rules belong to Domain; interactive creator selection/draw behavior belongs to
Character Creator.

## Application responsibilities

Apps are independent delivery units. They own routes, configured entrypoints,
environment/provider binding, deployment configuration and final composition.
Feature packages do not import application source.

| App | Owned composition and infrastructure |
| --- | --- |
| Wiki | Auth issuance/Cookies; page/API routes; Gallery/Modal, sharing and preferences composition; image/cache/data providers; notification Actors and deployment wiring. |
| Workshop | Authorization and routes; one database schema/transaction owner, migrations and persistence adapters; Review/Publication/Registry-write and recovery/workflow composition; Registry/Auth UI integration and platform bindings. |
| Scripts | Configured bootstraps and retained small Widget wrappers; final script/creator artifact assembly, fixture delivery, release metadata and explicit CDN publication. |

Check IP retains its existing delivery and capability ownership.

## Dependency direction

Arrows indicate dependencies. These are principal capability relationships;
existing neutral foundation dependencies are declared where actually used.

```mermaid
flowchart TD
  D[domain] --> C[content pure entries]
  DATA[data] --> C
  DATA --> D
  A[applause] --> C
  P[previewer] --> D
  E[editor] --> D
  T[tavern-runtime] --> D
  T --> C
  CC[character-creator] --> D
  CC --> DATA
  CC --> T
```

- Package dependencies are acyclic. Packages never import app source, and apps
  never import another app's source.
- Content does not depend on Domain. Domain does not depend on Data,
  Applause, Previewer, Editor, Tavern Runtime or Character Creator.
- UI does not depend on Content or Domain. Pure domain entries do not depend on UI.
- Previewer and Editor are sibling capabilities with no mutual dependency.
  Tavern Runtime does not depend on Character Creator.
- Data generators/loaders depend on domain definitions. Domain algorithms receive
  data as inputs and do not load generated artifacts or application repositories.
- CardManifest schemas, component identity/membership, dependency/conflict rules,
  source bindings, integrity and canonicalization/hash rules belong to Domain.
  Exact game-version registration belongs to Content. Actual card/manifest data,
  generators and published-manifest loading belong to Data.

## Runtime and behavior boundaries

Capability packages may contain browser-safe, UI and server entries with explicit
runtime requirements. Pure contracts and operations remain independent of React,
Next.js, application source, environment lookup and data implementations.
Browser-safe entries exclude server-only and Node-only dependencies. Domain's
server compilation/archive capabilities are separate from its browser-safe
contracts, validation and resolution entries.

Complete import closures define runtime boundaries. Root barrels must not combine
unrelated capabilities or server/client implementations. A read/status operation
must not require unrelated authentication, mutation, compilation or Worker runtime
initialization. Package names alone do not establish isolation.

Wiki Modal data contracts belong to Content; Workshop Modal data contracts belong
to Domain. Neutral Modal presentation belongs to UI; term matching and
term-specific interaction policy belong to Content. Generic UI does not depend
on business rules to implement its own lifecycle.

Shared Tavern message/event identities belong to Domain. Host state, dispatch,
installation and persistence belong to Tavern Runtime. Creator and Widget
consumers do not maintain a second authoritative Host entry index.

Each schema, state and business rule has one owner. Public URLs, protocols,
persisted values, signing semantics, historical readers and independent delivery
lifecycles retain the constraints in [schema evolution](./schema-evolution.md).
Package ownership does not change those contracts or CDN publication authority.
