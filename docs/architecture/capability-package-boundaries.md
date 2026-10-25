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
| `@daoyuan/domain` | Models, protocols and foundational operations for base-card components and Mod/DLC. Owns CardManifest and Draft/Entry/Manifest definitions; contract decoding, canonicalization, deterministic transformations, dependency solving, resource analysis, compilation and archive operations; `.dymod`, public Registry, Tavern and opening-preset contracts. | Shared business judgments, scenario rulesets and complete verification gates; generated-data loading, database/HTTP/R2 access, environment/private-key configuration, Workflow scheduling, feature UI and actual Tavern Host execution. |
| `@daoyuan/rules` | Shared business judgments, structured diagnostics, scenario rulesets and complete verification operations for base-card components, Mod/DLC and Tavern interoperability. Owns component membership/integrity, dependency/conflict policies, publication constraints, resource and artifact closure, Registry/signature verification, Tavern installability and opening/apply policies. | Duplicate domain models, unrelated applause/authentication/notification policies, data acquisition, application snapshots/repositories, environment lookup, signing configuration, leases/Workflow, persisted reports, localized UI and actual Host writes. |
| `@daoyuan/applause` | Applause contracts and rules, counts, quota, rankings, client state, feature UI, Redis operations and persisted codecs. | Permanent character identity authority, authentication issuance/verification composition, trusted request extraction, platform configuration and page composition. |
| `@daoyuan/previewer` | Local configuration preview: domain/session state, lifecycle, view model, feature UI, Worker execution and Rust/WASM resolver implementation and artifacts. | Registry/Auth application composition, provider bindings, configured Worker entrypoints, route/navigation and application shell. |
| `@daoyuan/editor` | Content editor state, forms, local validation integration, entry/section changes, diff and issue presentation, and independently usable editor components. | Redefinition of shared content rules or scenario policies; server queries/mutations, authorization, Review/Publication/Registry composition, submission/page shells, application Header and routing. |
| `@daoyuan/tavern-runtime` | Tavern Host/controller, installation, persistence, recovery, lifecycle, entry-index state, public Host API and browser-host HTTP/embedding capabilities. | Character Creator behavior, deployment/release configuration, final script assembly and CDN publication. |
| `@daoyuan/character-creator` | Vue character-creation UI, preset selection, Draft state/persistence, random draw/selection behavior, MVU and creation-specific Host orchestration. | Shared opening rules, original data pools/generation, general Tavern installation/recovery, final Regex/IIFE assembly and CDN publication. |

Domain includes Mod Content; there is no separate `mod-content` package.
CardManifest remains a Domain model describing component identities, membership,
dependencies/conflicts, source bindings and integrity metadata; it does not make
the base card a Mod/DLC package. Rules owns judgments over these facts, including
component completeness, relationship consistency and matching source bindings to
actual content. Drafts and immutable signed releases retain separate models and
compatibility semantics.

Domain schemas remain the authority for contract structure and their intrinsic
validity constraints, including shipped decoding behavior. Rules consumes those
schemas and diagnostics without reimplementing their constraints. Canonicalization,
hashing and projection mechanics belong to the foundational operations; the
business judgments over their results belong to Rules. Complete checked projection,
publication verification and installation verification operations belong to Rules,
composing Domain operations without a reverse dependency.

## Content, data and foundation responsibilities

| Owner | Target responsibility |
| --- | --- |
| `@daoyuan/content` | Game-version authority; character/lore/fortune models and routes; image contracts/limits; content search, agent knowledge and term domain/index; permanent character identities; Wiki Modal data contracts; content-aware portrait grouping, term popovers and term-aware Markdown; non-Workshop embed message/theme contracts and adapters. |
| `@daoyuan/data` | Original game/card/opening inputs, deterministic generators, generated artifacts, projections and loaders. Consumes Domain definitions and explicit Rules entries for generation and validation. |
| `@daoyuan/ui` | Neutral presentation primitives, including Modal frame/media/layout/entry/vertical-cover, generic messages and CSS. No content identity, term resolution or Workshop policy. |
| `@daoyuan/rule-engine` | Business-independent rule identities/bindings, ordered synchronous/asynchronous execution, exception attribution and result aggregation. No content/domain models or scenario policies. |
| Existing foundation packages | Schema owns text/canonical JSON/Envelope primitives; Search owns search infrastructure; I18N owns locale/message primitives; Auth and Monitoring retain their infrastructure responsibilities. Notifications, WebMCP, Cloudflare WAF and Config retain their established boundaries. |

Permanent character identity, including retired identities, has one authority in
Content. Applause owns eligibility and other applause-specific policies. Data
owns the derived public registry. Opening pools belong to Data, preset models and
transformation mechanics to Domain, and shared preset/mode policies to Rules.
Interactive creator selection/draw behavior belongs to Character Creator.

## Application responsibilities

Apps are independent delivery units. They own routes, configured entrypoints,
environment/provider binding, deployment configuration and final composition.
Feature packages do not import application source.

| App | Principal capability composition | Owned composition and infrastructure |
| --- | --- | --- |
| Wiki | Content, Data and Applause. | Auth issuance/Cookies; page/API routes; Gallery/Modal, sharing and preferences composition; image/cache/data providers; notification Actors and deployment wiring. |
| Workshop | Editor, Previewer, Rules and Domain, with Content/Data providers where needed. | Authorization and routes; one database schema/transaction owner, migrations and persistence adapters; Review/Publication/Registry-write and recovery/workflow composition; Registry/Auth UI integration and platform bindings. |
| Scripts | Character Creator and Tavern Runtime, plus Content/Data/Applause where Widgets use them. | Configured bootstraps and retained small Widget wrappers; final script/creator artifact assembly, fixture delivery, release metadata and explicit CDN publication. |

This table describes application composition, not a requirement to import every
transitive dependency directly. Check IP retains its existing ownership.

## Dependency direction

Arrows point from a consumer to its dependency, not along execution or data flow.
Both diagrams use target package names without the `@daoyuan/` prefix. The first
shows the shared core and data responsibilities; the second shows feature-package
dependencies on that core.

```mermaid
flowchart TB
  DATA["data<br/>Inputs, generators, artifacts and loaders"]
  R["rules<br/>Judgments, scenario rulesets and verification"]
  D["domain<br/>Models, protocols and foundational operations"]
  RE["rule-engine<br/>Generic rule execution"]
  C["content<br/>Game versions, characters, terms and presentation"]
  UI["ui<br/>Neutral presentation primitives"]

  DATA -->|Generation and validation entries| R
  DATA --> D
  DATA --> C
  R --> D
  R --> RE
  D -->|Pure entries| C
  C -->|Presentation entries| UI
```

```mermaid
flowchart TB
  CC[character-creator]
  E[editor]
  P[previewer]
  T[tavern-runtime]
  A[applause]
  R[rules]
  D[domain]
  DATA[data]
  C[content]

  CC --> T
  CC --> DATA
  CC --> R
  CC --> D
  E --> R
  E --> D
  P --> R
  P --> D
  T --> R
  T --> D
  T --> C
  A --> C
```

Presentation entries in Editor, Previewer and Applause also use UI. Other
foundation dependencies are declared where actually used; the diagrams do not
require every package to depend on every foundation. Domain uses Content's pure
entries without acquiring Content's presentation dependencies. Data's generation
and validation dependencies do not make ordinary loaders import authoring or
installation rulesets.

- Package dependencies are acyclic. Packages never import app source, and apps
  never import another app's source.
- Content does not depend on Domain or Rules. Domain does not depend on Rules,
  Rule Engine, Data, Applause, Previewer, Editor, Tavern Runtime or Character Creator.
- Rules depends on Domain and Rule Engine, not Data, apps or feature packages.
  Rule Engine depends on neither Domain nor Rules nor other business packages.
- UI does not depend on business packages. Pure Domain and Rules entries do not
  depend on UI.
- Previewer and Editor are sibling capabilities with no mutual dependency.
  Tavern Runtime does not depend on Character Creator.
- Domain operations and Rules receive data as inputs and do not load generated
  artifacts or application repositories. Rules uses Domain models without
  duplicating Draft, Entry or CardManifest representations.
- Exact game-version registration belongs to Content. Actual card/manifest data,
  generators and published-manifest loading belong to Data.

## Shared rule ownership

Rules is the shared authority for base-card, Mod/DLC and Tavern interoperability
judgments. Applause, authentication and notification policies retain their own
capability owners. The [shared rule specification](../compose/spec/workshop-rule-engine.md)
defines execution semantics and scenario-specific compatibility constraints.

- Each business invariant has one judgment implementation. Independent trust
  boundaries execute the shared judgment without copying it.
- Rule definitions own identity, semantic version, finding codes, parameters and
  locations. Standard scenario rulesets own rule selection, order and severity.
  Consumers select a scenario without locally redefining its policy.
- Bindings select required facts and map diagnostic locations. They do not add
  hidden judgments or require an application-wide snapshot, repository or context.
- Editor, import, submission and installation may have explicit differences in
  applicability and severity. Current authoring policy cannot reject historical
  signed content merely because that content predates the policy.
- Partial editor checks and unavailable facts do not establish complete submission
  or installation eligibility. Each complete verification entry owns its required
  stages and rejects missing evidence; consumers cannot turn omitted checks into
  success. Editor results do not replace server verification, and publication
  results do not replace installation verification.
- Rules receives explicit time, keys, bytes and catalog/resource facts while
  preserving their trust stages. Domain decoding alone does not establish trusted
  Registry authority or signed-content validity. Runtime adapters own acquisition,
  deadlines, leases, persistence and actual Host writes.
- Rules owns diagnostic semantics; consumers own localization, display and existing
  report/wire adapters. Display filtering does not alter authoritative eligibility.
  Shared judgments and supported scenario differences have one test owner in
  Rules; consumers own their integration behavior.

## Runtime and behavior boundaries

Capability packages may contain browser-safe, UI and server entries with explicit
runtime requirements. Pure contracts and operations remain independent of React,
Next.js, application source, environment lookup and data implementations.
Browser-safe entries exclude server-only and Node-only dependencies. Domain's
server compilation/archive capabilities are separate from its browser-safe
contracts, transformations and resolution entries. Rules exposes explicit entries
for local checks and complete verification; editor/status paths do not acquire
archive processing or server execution through a broad rules barrel.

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
