# ADR: Define capability packages and shared rule ownership

> Status: Accepted
>
> Date: 2026-10-24
>
> Amended: 2026-10-25 to separate shared rules, card data, Widget runtimes,
> sharing/public presentation, release publication, script review and Redis infrastructure,
> then clarified to require complete capability ownership with pages/routes/bindings
> in Apps. The earlier allowance for permanently App-owned halves is replaced.
>
> Implementation status: Partial. This amendment changes documentation only.
> Target workspace names are not evidence that packages or features exist.
>
> Script Review status: Not implemented. This decision defines its target
> ownership only; it does not implement the capability or create its workspace.
>
> Specification: [Capability package boundaries](../architecture/capability-package-boundaries.md).
>
> Amends the package admission and ownership decisions in the [monorepo ADR](./2026-07-16-monorepo-turborepo-multi-zone.md).

## Context

Catalog combines game content with applause, Workshop artifacts, Tavern
protocols and opening presets. Wiki, Workshop and Scripts also contain cohesive
business capabilities whose ownership is broader than their delivery concerns.
The former requirement for two consuming applications makes consumer count a
constraint on architecture even when a single-app capability has a clear boundary.

Workspace-level cache inputs couple dependents to upstream source changes,
whichever exports they import. The repository change review for 2026-08-25 through
2026-10-25 identified 54 of 114 Catalog-source commits as touching only
Workshop/Tavern protocol or opening code. Although Wiki does not consume those
capabilities, those sources participate in its upstream check hashes. Catalog Data
has the same coupling: Wiki loads its content artifacts, while its card-manifest
and opening generators consume the Workshop/Tavern protocol.

Base-card components and Mod/DLC share models, composition operations and Tavern
interoperability contracts. These belong to one Domain package, including Mod
Content. Their business rules need a distinct owner: editing, import, publication,
preview, data generation and installation must share judgments while retaining
explicit differences in applicability, severity and historical compatibility.
Sharing an execution engine alone does not prevent consumers from duplicating
judgments or independently redefining their rulesets.

The Terms Widget owns a complete scanning, highlighting and embed lifecycle. It
combines game terms with installed Workshop entries, so it cannot belong to
Content without reversing the Content/Domain dependency. Sharing and OG rendering,
public reading formats, and release publication also have distinct lifecycles.
Workshop needs the same sharing capability as Wiki without making Wiki depend on
Workshop content models. Redis command and script execution is shared
infrastructure; storage keys, retention and atomic business operations remain with
their capability owners.

Script analysis consumes a frozen Submission before human review. Release
publication begins only after human approval. These are distinct lifecycles:
analysis retries must not become publication retries or change a recorded human
decision. Their common content models do not require one execution owner.

## Decision

The default end state is complete business and infrastructure capabilities in
packages, with pages, routes and configured bindings in Apps. A capability may
serve one App. Its UI, state, services, orchestration, repositories, runtime adapters
and relevant tests move together. Pure/client/server/execution entries preserve
runtime isolation within that owner. Extracting only models or helpers while
keeping the feature's lifecycle in an App is an incomplete intermediate state.

A genuinely delivery-bound capability may remain wholly App-local when its owning
specification records the concrete reason and complete source/test boundary.
Single-App usage, SQL or server execution alone is not such a reason. An exception
cannot leave the same capability half in a package and half in the App. No such
exception is granted here. Temporary split implementation is migration debt.

Apps select environments/providers, register framework routes and runtime
entrypoints, adapt requests/responses and mount package-owned views. They do not
retain business services under names such as bindings, composition or platform.
Package operations own cross-capability workflow and transaction policy; App
bindings connect those operations. Delete former business directories and forwarding
barrels after extraction. This does not require one package per old subdirectory,
a generic API, a DI framework or a service layer for each function.

Name the game-content package `@daoyuan/content`, replacing `@daoyuan/catalog`.
Split `@daoyuan/catalog-data` into `@daoyuan/data`, for original game inputs
(including base-card source exports), content generators, artifacts and loaders,
and `@daoyuan/card-data`, for the CardManifest, character-pool and opening data
derived from those exports. The initially selected capability packages remain:

- `@daoyuan/domain`
- `@daoyuan/rules`
- `@daoyuan/applause`
- `@daoyuan/previewer`
- `@daoyuan/editor`
- `@daoyuan/tavern-runtime`
- `@daoyuan/character-creator`
- `@daoyuan/terms-widget`
- `@daoyuan/sharing`
- `@daoyuan/publishing`
- `@daoyuan/publication`
- `@daoyuan/script-review`

Define `@daoyuan/redis` as a foundation package for Redis infrastructure. Complete
the target ownership with Registry, Review, Validation, Assets, Workshop Governance,
Workshop Client, Catalog Browser and IP Badge packages, plus the independent `@daoyuan/database` infrastructure package to own database
schemas, migration histories, connections and transaction mechanisms. Their exact target names and complete
directory mapping are in the [specification](../architecture/capability-package-boundaries.md#directory-ownership-and-completion).
These additional destinations are not implemented by this documentation amendment.
Auth and Notifications expand to own their complete existing capabilities, including
server persistence and runtime implementations; configured issuer/Actor registration
stays with the independently deployed App. Neutral editing controls shared by Editor
and Notifications belong to UI. Notifications must not depend on Editor and thereby
introduce Domain/Rules into Wiki's workspace dependency closure.

Domain owns models, protocols and foundational operations for base-card components
and Mod/DLC. It includes Mod Content, CardManifest definitions, Draft/Entry/Manifest
and frozen submission-content models, decoding, canonicalization, deterministic transformations, content-diff
models/projections/computation, dependency solving, resource analysis, compilation
and archive operations. Draft and signed release models retain distinct semantics.
Schema-owned contract constraints and historical decoding remain authoritative;
shared rules reuse them.

Rules owns shared business judgments, structured diagnostics, scenario rulesets
and complete verification operations for this domain. This includes component
membership and integrity, dependency/conflict policies, publication constraints,
Tavern installability, artifact trust and closure, and opening/apply policies.
Rulesets own rule selection, order and severity. Consumers adapt facts and result
presentation without redefining judgments. Rules does not own unrelated applause,
authentication or notification policies.

Rules depends on Domain and the existing `@daoyuan/rule-engine`. Domain and Rule
Engine are independent foundations and do not depend on Rules or each other.
Rule Engine owns generic rule definitions/bindings, ordered execution and result
aggregation; it has no business-model dependency. Data owns the base-card source
exports because content extraction also reads them. Card Data owns actual
CardManifest data, character pools, opening inputs and their generators, generated
artifacts and loaders, consuming Data's exports, Domain definitions and the Rules
entries needed for generation and validation. Data depends on neither Domain nor
Rules, so Wiki stays outside their change surface.

Shared base-card, Mod/DLC and Tavern constants, limits, schemas and contracts
belong to Domain, with their shared judgments in Rules, even though a change there
reruns every dependent. Other capabilities retain their own schemas, constants,
codecs and rules; business-independent text/canonical JSON/Envelope primitives
belong to Schema. One authoritative owner outweighs cache isolation, but reuse
alone does not make a definition part of Domain/Rules or move feature behavior
into them.

Rules receives explicit inputs and preserves each trust boundary. Editor results
do not replace publication verification; publication verification does not replace
installation verification. Runtime bindings supply acquisition, clocks, concrete
persistence and execution/signing providers. Lifecycle policies stay with their
capability owners; Rules does not acquire scheduling or Host write authority.

Content owns game content and its content-specific semantics. UI owns neutral
presentation primitives. Data owns deterministic Wiki Modal asset generation;
Wiki owns deployment origins, output materialization and provider binding.
Terms Widget owns scanning, streaming highlights, popover/embed lifecycle and
the installed-entry term overlay. It consumes Content's term capabilities and
Domain's public Host contracts, without importing Tavern installation internals.
Applause owns its Widget interaction runtime; Tavern Runtime owns Host bootstrap
coordination and lifecycle. Scripts owns their configured delivery entrypoints.
Shared embedding mechanisms leave Scripts' `platform` modules: I18N owns host
locale detection, each Widget package owns its messages, and UI owns business-free
host-embedding mechanisms.

Sharing owns share contracts and historical codecs, link creation/read/expiry,
storage policy and implementation, feature UI and the single OG rendering
capability, including fragment and expired-share presentation. Subject capabilities
own lookup, access policy and resolved display facts; Apps supply configured origins
and route bindings. Workshop capabilities supply shareable facts without introducing
Domain/Rules into Sharing or Wiki. Workshop sharing remains an unimplemented product
integration; relocating existing code does not claim that feature is delivered.

Publishing owns public reading representations: metadata, canonical-link
construction, character/lore Markdown, sitemap/LLM discovery and presentation
policies. It references OG destinations without owning another renderer or reading
Sharing storage. Sharing and Publishing are sibling capabilities composed by Apps.

Publication owns release lifecycle and execution: frozen plans, attempts, object
inventories, fenced operation coordination, retry, recovery and cleanup. It uses
Domain construction and Rules verification without duplicating them. Publication
also owns its repositories, atomic fenced operation predicates and runtime adapters.
Database owns the shared schema, immutable migrations and transaction
mechanisms; Review owns its human-decision/publication-admission transaction;
Registry owns its complete read/write/session capability. Workshop supplies configured
provider/Workflow bindings. Publication does not depend on Publishing or Sharing.
A single SQL transaction remains a single commit across participating package
operations; moving files does not authorize replacing fencing with memory checks
or splitting atomic admission into independently committed service calls.

Script Review is an independent target capability, not an implemented package.
It owns analysis inputs, attempt/status and report contracts, source/derived-view
provenance, scanning/deobfuscation/classification/Agent coordination, bypass and
partial-failure policies, and the analysis execution core. It uses Domain's frozen
content definitions and necessary deterministic Rules entries. It has no authority
to approve, modify submitted content, publish or install it.

Script Review and Publication remain siblings; neither depends on the other.
Editor owns atomic frozen-submission/analysis admission and invokes Script Review's
post-commit dispatch/recovery operations. Script Review owns analysis repositories.
Review owns the human-decision/audit/publication-admission transaction. Workshop
registers configured runtime endpoints and connects these operations. Decisions retain their specific analysis attempt/report
and frozen-content identity. Publication consumes approved frozen content without
rerunning analysis; analysis retries cannot rewrite earlier decisions. Script
models, deterministic policies, editing, preview and native installation retain
their Domain, Rules, Editor, Previewer and Tavern Runtime owners. The
[Script support specification](../compose/spec/workshop-package-scripts.md) and
[Script Review specification](../compose/spec/workshop-script-security-review.md)
define the target behavior; both features remain unimplemented and are outside
this documentation change's implementation scope.

Redis owns explicit configuration validation, provider clients, narrow command
interfaces, script execution, cancellation/deadline mechanisms and readiness
primitives. Business keys, TTLs, Lua programs, persisted codecs and retry policies
belong to their capability owners. Apps select environments and instances and
supply credentials and runtime configuration; Redis has no business dependency.

Registry owns complete consumption sessions, browsing and persistence. Previewer
owns its entire preview-session/Worker lifecycle and receives snapshot/release access
through a narrow port implemented by Registry, without a second acquisition cache.
Editor owns complete authoring UI/state and server queries/commands/repositories;
Review and Validation retain their distinct decision and execution responsibilities.
Catalog Browser owns Wiki browsing and preference state/persistence; content-specific
semantics remain in Content and deterministic generators in Data. Apps own delivery
and configured wiring rather than these capabilities' execution or state.
The [specification](../architecture/capability-package-boundaries.md)
defines the complete target responsibilities and dependency constraints.

## Goals

- Drive boundaries by change surface: reduce the workspaces and shared files a
  feature change touches so concurrent tasks can progress independently.
- Give each complete capability one implementation/test owner, deleting obsolete
  App business directories rather than leaving permanent split ownership.
- Prevent rule drift through shared judgments and explicit scenario policies,
  preserving the distinction between partial checks and complete verification.
- Keep application delivery concerns separate from business capabilities, without
  requiring multiple consumers or a package for every internal module.
- Support independent development and verification through explicit, acyclic
  package boundaries and runtime-specific entries.
- Limit each change's surface to workspaces that use the changed capability, so
  concurrent work conflicts less and CI and hooks reuse Turbo caches.
- Lower maintenance cost through cohesive ownership and existing concrete
  operations rather than additional wrappers, package count or fewer lines.
- Preserve existing delivery units and [shipped contracts](../architecture/schema-evolution.md).

## Completion and retained constraints

Completion is assessed per capability: its implementation and behavior tests are
co-located, independent verification is runnable, consumers use explicit runtime
entries, old App forwarding/implementation directories are gone, and remaining App
files are delivery or documented complete-capability exceptions. Existing graph
checks passing does not establish these ownership facts. Core tests move with their
implementation; App route/provider/integration tests remain with their delivery.

This decision changes source ownership, not public URLs, APIs, framework topology,
Auth issuer authority, schema versions, migration history, atomic transaction/fence
semantics, generated bytes, CDN release authority or supported historical readers.
New package destinations do not authorize creating Script Review, script support or
Workshop sharing features as part of a relocation. Current inventories and migration
status must remain distinguishable from this accepted target.
