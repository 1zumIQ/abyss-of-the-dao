# Capability Package Boundaries

Status: accepted target architecture. This specification defines responsibilities,
dependency constraints and ownership invariants. It does not describe the current
source layout. [Project structure](./project-structure.md) records the current
workspace inventory; the [capability-package ADR](../decisions/2026-10-24-capability-packages-and-domain-consolidation.md)
records the decision and its rationale.

**Script Review is not implemented.** `@daoyuan/script-review` is a target
capability only. This specification does not create its workspace, runtime or
configuration, and this documentation change includes no implementation.

## Package boundaries

A package owns a cohesive business capability or infrastructure responsibility and
may serve a single app. Consumer count does not determine package eligibility.
Implementation and relevant tests share the same owner. Packages declare their
actual dependencies and runtime requirements and expose explicit capability
entries; a package does not require a generic API or a separate service layer.

| Package | Owned responsibility | Outside its boundary |
| --- | --- | --- |
| `@daoyuan/domain` | Models, protocols and foundational operations for base-card components and Mod/DLC. Owns CardManifest, Draft/Entry/Manifest and frozen submission-content definitions; contract decoding, canonicalization, deterministic transformations, content-diff models/projections/computation, dependency solving, resource analysis, compilation and archive operations; `.dymod`, public Registry, Tavern and opening-preset contracts. | Shared business judgments, scenario rulesets and complete verification gates; generated-data loading, database/HTTP/R2 access, environment/private-key configuration, Workflow scheduling, feature UI and actual Tavern Host execution. |
| `@daoyuan/rules` | Shared business judgments, structured diagnostics, scenario rulesets and complete verification operations for base-card components, Mod/DLC and Tavern interoperability. Owns component membership/integrity, dependency/conflict policies, publication constraints, resource and artifact closure, Registry/signature verification, Tavern installability and opening/apply policies. | Duplicate domain models, unrelated applause/authentication/notification policies, data acquisition, application snapshots/repositories, environment lookup, signing configuration, leases/Workflow, persisted reports, localized UI and actual Host writes. |
| `@daoyuan/applause` | Applause contracts and rules, counts, quota, rankings, client state, feature UI, Redis operations and persisted codecs; Widget elements, gestures and embed interaction lifecycle. | Permanent character identity authority, authentication issuance/verification composition, trusted request extraction, platform configuration, configured Widget entrypoints and page composition. |
| `@daoyuan/previewer` | Local configuration preview: domain/session state, lifecycle, view model, feature UI, Worker execution and Rust/WASM resolver implementation and artifacts. | Registry/Auth application composition, provider bindings, configured Worker entrypoints, route/navigation and application shell. |
| `@daoyuan/editor` | Content editor state, forms, local validation integration, entry/section changes, diff and issue presentation, and independently usable editor components. | Redefinition of shared content rules or scenario policies; server queries/mutations, authorization, Review/Publication/Registry composition, submission/page shells, application Header and routing. |
| `@daoyuan/tavern-runtime` | Tavern Host/controller, installation, persistence, recovery, lifecycle, entry-index state, public Host API and browser-host HTTP/embedding capabilities; bootstrap coordination, concurrent loading and existing-instance identity. | Character Creator behavior, deployment/release configuration, configured module URLs, final script assembly and CDN publication. |
| `@daoyuan/character-creator` | Vue character-creation UI, preset selection, Draft state/persistence, random draw/selection behavior, MVU and creation-specific Host orchestration. | Shared opening rules, original data pools/generation, general Tavern installation/recovery, final Regex/IIFE assembly and CDN publication. |
| `@daoyuan/terms-widget` | Terms Widget installation/uninstallation, host scan eligibility, DOM observation, streaming highlights, popover/embed lifecycle and installed Workshop-entry overlays. Reuses Content's term models, matcher and popover, and Domain's public Host contracts. | Game term authority, shared matching rules, Tavern installation/controller ownership, authentication issuance, configured entrypoints and script/CDN delivery. |
| `@daoyuan/sharing` | Share contracts and historical codecs, content normalization, link creation/read/expiry, collision handling, business storage/retention, feature UI and OG rendering, including fragment layout and expired-share presentation. Shared by Wiki and Workshop. | Subject lookup/access decisions, Workshop content models, environment credentials, deployment origins, route/navigation and platform image/cache bindings. |
| `@daoyuan/publishing` | Public reading representations: metadata and canonical-link construction, character/lore Markdown, sitemap/LLM discovery, content negotiation and public discovery policies. Consumes Content definitions and Data readers. | OG renderer and share storage, Mod/DLC release lifecycle, application routes, environment lookup, deployment/feature flags and platform response/cache bindings. |
| `@daoyuan/publication` | Mod/DLC release lifecycle and execution: state/attempt models, frozen plans, object inventories/ledger, stage ordering, fenced operation coordination, retry/recovery/cleanup policies and execution core. Coordinates Domain construction and Rules verification. | Duplicate content rules/builders, concrete database schema/Drizzle, atomic SQL fencing implementation, environment/private-key lookup, platform Workflow/Cron/Queue bindings, Review approval and Registry read/write authority. |
| `@daoyuan/script-review` (not implemented) | Advisory script-analysis inputs, attempt/status and report contracts; source/derived-view provenance; scanning, deobfuscation, classification and Agent coordination; bypass/completeness/failure policies; analysis execution core and report presentation. | Human approve/reject authority, mutable Draft ownership, source rewriting, publication/installation lifecycle, concrete DB/R2/provider bindings, environment credentials and application review routes/actions. |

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

Registry wire contracts, snapshot-index and release-document models and their
decoding belong to Domain, so Workshop, Previewer and Tavern Runtime share one
definition. Workshop owns Registry index queries, release presentation, Registry
read/write authority and persistence, together with the consumer session: pinned
snapshot identity, network acquisition, last-known-good storage, release caches, request deduplication,
expiry and connection lifecycle. Registry consumption remains an App capability.

Previewer defines the narrow snapshot/release-access port it consumes using
Domain contracts; Workshop implements and binds that port to its Registry session.
Freshness, availability and failure facts cross the port without application client
types, React contexts or repositories entering Previewer. Previewer owns its Worker
and preview-session lifecycle; it does not maintain a second Registry acquisition
session or authoritative release cache. Cross-realm verification still follows the
shared Rules contract.

Dependency solving has one semantics, owned by Domain. Pre-publication candidate
resolution and local preview resolution agree on satisfiability for equivalent
normalized requests, catalog facts and declared constraints. Scenario admission
policies belong to Rules; explicit selection preferences may choose different
valid solutions. Cancellation, timeout and execution failure are not unsatisfiable
results. While server and Worker implementations both exist, Domain owns one
semantic vector corpus that covers both. Previewer runs it against its Worker/WASM
implementation and owns that execution and its lifecycle.

Content-diff models, deterministic projections and computation belong to Domain,
over Domain's submission-content definitions. Editor owns their presentation. Workshop owns authorization and retrieval of the
current content and historical baseline; those reads do not enter the diff engine.

Sharing owns the share lifecycle and the only OG renderer. Publishing owns public
reading representations and may supply an OG destination in metadata, but does
not resolve share records. Apps combine resolved share state with their subject
and page presentation.

Wiki and Workshop resolve and authorize their own share subjects. Sharing receives
the supported subject references, public destinations and display facts required
by its contracts; Workshop Draft/ReleaseDocument objects and repositories do not
enter the shared package. Content-specific entries reuse Content definitions.
Existing share URLs, persisted revisions and historical readers retain their
semantics. Sharing owns expiry/retention and Redis key/codecs; Apps bind storage
instances, origins, font/image providers and route responses. This boundary does
not require a dynamic subject registry or plugin framework.

Publication's lifecycle policies belong to Publication, not Rules. Rules owns
content/artifact compliance and complete verification; Domain owns construction.
Publication coordinates these operations with frozen release facts and explicit
persistence, transaction, Blob, signer and execution dependencies. It preserves
fence/lease and recovery semantics without importing Workshop providers. Atomic
database-time fencing remains part of the App persistence contract, never a
replaceable in-memory check. Registry current-pointer CAS has one Workshop owner;
Publication consumes its outcomes through the App's operation binding. Registry
index composition, snapshot writing and signing, release-document object
publication and metadata queues also remain with Workshop's Registry write
authority, whatever their source directory is named. Publication sees them only
as a bound stage.

Script Review and Publication are sibling capabilities composed by Workshop.
Script Review analyzes frozen script-bearing Submissions before the human
decision; Publication executes releases already approved by that decision.
Script Review uses Domain content models and necessary Rules policies without
depending on Publication, and Publication does not depend on Script Review.
Analysis attempts and publication attempts have separate identities and lifecycles.

Workshop owns the transaction that admits a frozen Submission and its associated
analysis, post-commit dispatch/recovery binding, concrete report storage and the
human decision transaction. Pending/running analysis prevents both approve and
reject; completed/failed analysis restores human decision authority. Scriptless
submissions do not start analysis or model calls. A decision records its exact
analysis attempt/report and submission/hash identity. Later analysis retries do
not rewrite that evidence or start publication, and publication retries do not
rerun analysis. Derived analysis views never replace frozen or published source.

Script entry support is also unimplemented. Its model/protocol/construction
responsibilities belong to Domain; deterministic content and installability
policies to Rules; editing/import interaction to Editor; local selection/planning
to Previewer; host capture, writes and durable confirmation to Tavern Runtime;
approved artifact publication to Publication. Native script execution remains
Tavern Helper's responsibility. The [Script support specification](../compose/spec/workshop-package-scripts.md)
and [Script Review specification](../compose/spec/workshop-script-security-review.md)
own these future behavior contracts; no separate script runtime or tool-framework
package is implied.

## Content, data and foundation responsibilities

| Owner | Target responsibility |
| --- | --- |
| `@daoyuan/content` | Game-version authority; character/lore/fortune models and routes; image contracts/limits; content search, agent knowledge and term domain/index; permanent character identities; Wiki Modal data contracts and version/alias semantics; content-aware portrait grouping and display preference policies, term popovers and term-aware Markdown; non-Workshop embed message/theme contracts and adapters. |
| `@daoyuan/data` | Original game inputs, including the base-card source exports and their decoders, and content inputs (versions, characters, lore, terms, images and search metadata); deterministic generators, generated artifacts, projections and loaders, plus shared source/path helpers. Owns Wiki Modal asset projections and immutable manifests. Depends on Content and foundations, not Domain or Rules. |
| `@daoyuan/card-data` | Actual CardManifest data, character pools and opening inputs derived from Data's base-card source exports, with their deterministic generators, generated artifacts and loaders, including published-manifest loading. Consumes Domain definitions, explicit Rules entries for generation and validation, and Data/Content inputs. |
| `@daoyuan/ui` | Neutral presentation primitives, including Modal frame/media/layout/entry/vertical-cover, generic messages and CSS, plus business-free browser host-embedding mechanisms. No content identity, term resolution or Workshop policy. |
| `@daoyuan/rule-engine` | Business-independent rule identities/bindings, ordered synchronous/asynchronous execution, exception attribution and result aggregation. No content/domain models or scenario policies. |
| `@daoyuan/redis` | Explicit configuration validation, provider client construction, narrow command/store contracts, Lua execution mechanisms, cancellation/deadline propagation and readiness probes. No business keyspaces, retention, scripts, domain codecs or application environment lookup. |
| Existing foundation packages | Schema owns text/canonical JSON/Envelope primitives; Search owns search infrastructure; I18N owns locale/message primitives; Auth and Monitoring retain their infrastructure responsibilities. Notifications, WebMCP, Cloudflare WAF and Config retain their established boundaries. |

Permanent character identity, including retired identities, has one authority in
Content. Applause owns eligibility and other applause-specific policies. Data
owns the derived public registry. Opening pools belong to Card Data, preset models and
transformation mechanics to Domain, and shared preset/mode policies to Rules.
Interactive creator selection/draw behavior belongs to Character Creator.

Wiki Modal generators consume Content's version/alias semantics without defining
another interpretation. Data receives generation inputs explicitly; deployment
origin selection, output-directory materialization, HTTP delivery and application
SWR/provider binding belong to Wiki.

Redis provides execution mechanisms; Applause, Sharing, Auth and Workshop Registry
retain their own keys, TTLs, atomic business scripts and result codecs. Consumers
select operation budgets, retry and decoding policies; extracting infrastructure
does not unify distinct deadline scopes or alter shipped deserialization behavior.
Script-cache misses and unknown write outcomes remain distinct: generic execution
does not turn a timeout into permission to repeat a mutation. Runtime-specific
facilities, including Node deadline context, have explicit server entries. Apps
own environment/credential lookup and instance binding; readiness aggregation and
business error classification remain with their callers.

## Application responsibilities

Apps are independent delivery units. They own routes, configured entrypoints,
environment/provider binding, deployment configuration and final composition.
Feature packages do not import application source.

| App | Principal capability composition | Owned composition and infrastructure |
| --- | --- | --- |
| Wiki | Content, Data, Applause, Sharing and Publishing, with Redis-backed capabilities. | Auth issuance/Cookies; page/API routes; Gallery/Modal navigation; share subject lookup/access and landing-page composition; favorites/preference state, storage recovery and Cookie binding; origin/font/image/cache/data bindings; notification Actors and deployment wiring. |
| Workshop | Editor, Previewer, Rules, Domain, Publication and Sharing, plus the unimplemented Script Review target; Content/Data/Card Data providers and Redis-backed capabilities where needed. | Authorization and routes; one database schema/transaction owner, migrations and persistence adapters; atomic SQL fencing; submission/analysis admission and human decision/audit/publication-start transactions; Registry consumer sessions, browsing and write authority; provider/signer/Workflow/Cron/Queue/Agent/Sandbox bindings; share subject lookup/access and route composition. |
| Scripts | Character Creator, Tavern Runtime and Terms Widget, with Card Data and Content/Data/Applause where needed. | Configured startup entrypoints and module/asset URLs; final script/creator artifact assembly, fixture delivery, release metadata and explicit CDN publication. |

This table describes application composition, not a requirement to import every
transitive dependency directly. Check IP retains its existing ownership.

Wiki preference persistence remains independent of Sharing. Public publishing and
release publication are different capabilities; common naming does not establish
a dependency between them. Review approval and publication startup retain their
single App transaction owner, while Publication owns the release lifecycle that
the transaction initiates. Registry consumption remains Workshop-owned as defined
above; no separate Registry Client package is introduced.

## Dependency direction

Arrows point from a consumer to its dependency, not along execution or data flow.
The diagrams use target package names without the `@daoyuan/` prefix. They show
the shared core and data, feature dependencies, and public presentation/storage
dependencies separately. Application composition is recorded in the table above.

```mermaid
flowchart TB
  CD["card-data<br/>Card, manifest and opening inputs, generators and loaders"]
  DATA["data<br/>Content inputs, generators, artifacts and loaders"]
  R["rules<br/>Judgments, scenario rulesets and verification"]
  D["domain<br/>Models, protocols and foundational operations"]
  RE["rule-engine<br/>Generic rule execution"]
  C["content<br/>Game versions, characters, terms and presentation"]
  UI["ui<br/>Neutral presentation primitives"]

  CD -->|Generation and validation entries| R
  CD --> D
  CD --> DATA
  CD --> C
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
  TW[terms-widget]
  PUB[publication]
  SR["script-review<br/>Not implemented"]
  A[applause]
  R[rules]
  D[domain]
  CD[card-data]
  C[content]

  CC --> T
  CC --> CD
  CC --> R
  CC --> D
  E --> R
  E --> D
  P --> R
  P --> D
  T --> R
  T --> D
  T --> C
  TW --> C
  TW --> D
  PUB --> R
  PUB --> D
  SR --> R
  SR --> D
  A --> C
```

```mermaid
flowchart TB
  SH[sharing]
  WEB[publishing]
  A[applause]
  AUTH[auth]
  REDIS[redis]
  DATA[data]
  C[content]
  UI[ui]

  SH -->|Content-specific contracts| C
  SH -->|Storage entries| REDIS
  SH -->|Presentation entries| UI
  WEB --> C
  WEB --> DATA
  A -->|Storage entries| REDIS
  AUTH -->|Redis-backed adapters| REDIS
```

Workshop's Registry storage adapters also use Redis, with application-selected
configuration and business storage policy. Sharing and Publishing reuse the
content side of the graph; neither introduces Workshop's release dependencies
into Wiki. Publication has no dependency on those presentation capabilities.

Presentation entries in Editor, Previewer and Applause also use UI. Other
foundation dependencies are declared where actually used; the diagrams do not
require every package to depend on every foundation. Domain uses Content's pure
entries without acquiring Content's presentation dependencies. Card Data's
generation and validation dependencies do not make its ordinary loaders import
authoring or installation rulesets.

Script Review's report presentation may use UI through its own browser-safe entry.
Its analysis runtime is separate from report reading and presentation; this does
not introduce a dependency from Publication to analysis execution.

Terms Widget consumes the public installed-entry API supplied by the Host and
the message/event contracts in Domain. It does not import Tavern installation
internals merely to observe an event or read installed entries. Content does not
own the Workshop-entry overlay.

- Package dependencies are acyclic. Packages never import app source, and apps
  never import another app's source.
- Content and Data do not depend on Domain, Rules or Card Data. Domain does not
  depend on Rules, Rule Engine, Data, Card Data, Applause, Previewer, Editor,
  Tavern Runtime, Character Creator, Terms Widget, Sharing, Publishing, Publication
  or Script Review.
- Wiki depends on neither Domain nor Rules, directly or through another package.
- Sharing and Publishing do not depend on each other, Domain, Rules, Card Data or
  Publication. Workshop prepares their inputs without adding those dependencies.
- Publication depends on Domain and Rules, not application source or Registry
  implementations. Redis depends on no business package or application source.
- Script Review depends on Domain and necessary Rules entries, not application
  source, Publication or Tavern Runtime. Script Review and Publication do not
  depend on each other; Workshop supplies their distinct runtime bindings.
- Rules depends on Domain and Rule Engine, not Data, Card Data, apps or feature
  packages. Rule Engine depends on neither Domain nor Rules nor other business packages.
- UI does not depend on business packages. Pure Domain and Rules entries do not
  depend on UI.
- Previewer and Editor are sibling capabilities with no mutual dependency.
  Tavern Runtime does not depend on Character Creator.
- Domain operations and Rules receive data as inputs and do not load generated
  artifacts or application repositories. Rules uses Domain models without
  duplicating Draft, Entry or CardManifest representations.
- Exact game-version registration belongs to Content. Base-card source exports
  belong to Data; actual CardManifest data, its generators and published-manifest
  loading belong to Card Data.

## Change surface

Task-cache boundaries follow workspace dependencies, even when consumers import
narrow public entries. Wiki's dependencies through Content, Data, Applause, Sharing
and Publishing stay outside the Domain/Rules/Card Data/Publication/Script Review dependency graph.
Package boundaries account for independent change patterns as well as capability
ownership; runtime entry isolation alone does not provide
independent task-cache invalidation.

- Shared constants, limits, schemas, contracts and rules are centralized in
  Domain and Rules to keep one source of truth. Their broad change surface is
  accepted: a change there reruns every dependent. Domain and Rules do not absorb
  feature behavior merely because several features use it; feature-specific
  state, lifecycle and presentation stay in feature packages.
- Tasks that declare explicit upstream inputs instead of following the workspace
  dependency graph, such as Card Data's build, list exactly their upstream
  closure. Stale input lists produce incorrect cache hits.
- A workspace declares only packages whose capabilities it uses. A dependency
  added for one helper places the consumer in the provider's whole change surface.
- An additional package requires a cohesive responsibility and evidence of a useful
  dependency or independent-change boundary. Unrelated invalidations inform that
  decision; directory size or a single consumer count does not decide it.

## Shared rule ownership

Rules is the shared authority for base-card, Mod/DLC and Tavern interoperability
judgments. Applause, sharing, authentication, notification, script-analysis and release-lifecycle
policies retain their own capability owners. The [shared rule specification](../compose/spec/workshop-rule-engine.md)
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
  Registry authority or signed-content validity. Runtime owners supply acquisition,
  deadline/lease enforcement, persistence and actual Host writes.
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

Sharing's UI/contracts and server storage/OG entries remain separate. Publishing
rendering does not initialize share persistence. Redis provider clients and
Publication execution are server capabilities and do not enter unrelated browser
or read-only paths. Font/image loading and response/cache provider binding remain
explicit inputs; packages do not infer deployment origins or read App secrets.

Script Review's future analysis execution and tool/model integrations belong to
its explicit server/runtime entries. Models, findings and report UI do not import
Workflow, Agent or Sandbox execution. Long analysis stays outside deterministic
Rules checks and Workshop's Validation runner; model calls do not expand that
runner's per-binding budget. Workshop
binds SDK resources, credentials and configured entrypoints; it does not retain
a second analysis orchestrator. No analysis runtime is implemented by this document.

Complete import closures define runtime boundaries. Root barrels must not combine
unrelated capabilities or server/client implementations. A read/status operation
must not require unrelated authentication, mutation, compilation or Worker runtime
initialization. Package names alone do not establish isolation.

Applause read/ranking entries expose the required query capability without
initializing authentication, mutation or scheduling composition. Widget lifecycle
belongs to the owning capability even when its source is named `entrypoint` or
`bootstrap`; configured origins, build identity and delivery bindings belong to
Scripts. Shared Host bootstrap coordination preserves one authoritative controller.

Wiki Modal data contracts belong to Content; Workshop Modal data contracts belong
to Domain. Neutral Modal presentation belongs to UI; term matching and
term-specific interaction policy belong to Content. Generic UI does not depend
on business rules to implement its own lifecycle.

Neutral Workshop shell primitives that feature packages use, such as section
headings, notices, help hints, loading indicators and copy-error controls, belong
to UI. Browser authentication, embed mode and Tavern session controls remain
Workshop composition and reach Previewer and Editor as explicit inputs.

Shared external-auth message validation, capability binding and bridge lifecycle
belong to Auth's browser entries. Concrete host discovery/navigation belongs to
the host adapter and is supplied explicitly. Content owns shared embed-theme
protocols and observation; UI owns neutral frame/status presentation. Feature
packages reuse these owners without importing App `platform` modules or pulling
the Tavern installation runtime into unrelated Widgets. Distinct iframe lifecycle
and failure semantics remain with their capability owners.

Host locale detection belongs to I18N's browser entries. Each Widget package owns
its own message resources; Scripts keeps no shared message catalog. Neutral
host-embedding mechanisms belong to UI's browser entries: embed capability
detection, random identifiers, predicate-based parent-window lookup, window-module
injection and iframe permission lists. They carry no business policy, so Widget
packages use them without depending on Tavern Runtime.

Shared Tavern message/event identities belong to Domain. Host state, dispatch,
installation and persistence belong to Tavern Runtime. Creator and Widget
consumers do not maintain a second authoritative Host entry index.

Each schema, state and business rule has one owner. Public URLs, protocols,
persisted values, signing semantics, historical readers and independent delivery
lifecycles retain the constraints in [schema evolution](./schema-evolution.md).
Package ownership does not change those contracts or CDN publication authority.
