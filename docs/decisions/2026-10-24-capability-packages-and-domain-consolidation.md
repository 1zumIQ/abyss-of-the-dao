# ADR: Define capability packages and shared rule ownership

> Status: Accepted
>
> Date: 2026-10-24
>
> Amended: 2026-10-25 to separate shared rules, card data, Widget runtimes,
> sharing/public presentation, release publication, script review and Redis infrastructure.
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

A package may serve a single application. Package boundaries follow cohesive
business or infrastructure responsibility, explicit dependencies, change surface
and independent development ownership. Each package owns its implementation and
relevant tests. Application-specific capabilities do not need speculative
generalization.

Name the game-content package `@daoyuan/content`, replacing `@daoyuan/catalog`.
Split `@daoyuan/catalog-data` into `@daoyuan/data`, for original game inputs
(including base-card source exports), content generators, artifacts and loaders,
and `@daoyuan/card-data`, for the CardManifest, character-pool and opening data
derived from those exports. Alongside Content, Data and Card Data, define
twelve capability packages:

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

Define `@daoyuan/redis` as a foundation package for Redis infrastructure.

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

Shared constants, limits, schemas, contracts and rules are centralized in Domain
and Rules even though a change there reruns every dependent. One source of truth
outweighs cache isolation for them. Feature behavior does not move into these
packages merely because several features use it.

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
capability, including fragment and expired-share presentation. Each App owns
subject lookup, access policy, canonical destinations and route composition.
Workshop supplies resolved shareable facts without introducing a Domain/Rules
dependency into Sharing or Wiki.

Publishing owns public reading representations: metadata, canonical-link
construction, character/lore Markdown, sitemap/LLM discovery and presentation
policies. It references OG destinations without owning another renderer or reading
Sharing storage. Sharing and Publishing are sibling capabilities composed by Apps.

Publication owns release lifecycle and execution: frozen plans, attempts, object
inventories, fenced operation coordination, retry, recovery and cleanup. It uses
Domain construction and Rules verification without duplicating them. Workshop
owns concrete persistence, atomic database fencing, provider/Workflow bindings,
review transactions and Registry read/write authority. Publication does not depend
on Publishing or Sharing.

Script Review is an independent target capability, not an implemented package.
It owns analysis inputs, attempt/status and report contracts, source/derived-view
provenance, scanning/deobfuscation/classification/Agent coordination, bypass and
partial-failure policies, and the analysis execution core. It uses Domain's frozen
content definitions and necessary deterministic Rules entries. It has no authority
to approve, modify submitted content, publish or install it.

Workshop composes Script Review and Publication as siblings; neither depends on
the other. Workshop owns atomic submission/analysis admission, configured dispatch
and storage bindings, the human decision gate and audit transaction, and creation
of an approved Publication. Decisions retain their specific analysis attempt/report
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

Workshop retains Registry consumption sessions and browsing. Previewer receives
snapshot/release access through a narrow port implemented by Workshop, without
owning a second Registry session. Wiki retains preference state/persistence;
content-specific display policies belong to Content. Apps own delivery,
environment/provider binding and cross-capability composition.
The [specification](../architecture/capability-package-boundaries.md)
defines the complete target responsibilities and dependency constraints.

## Goals

- Give each capability a clear owner and one source of truth for its state and rules.
- Prevent rule drift through shared judgments and explicit scenario policies,
  preserving the distinction between partial checks and complete verification.
- Keep application delivery concerns separate from business capabilities, without
  requiring multiple consumers or a package for every internal module.
- Support independent development and verification through explicit, acyclic
  package boundaries and runtime-specific entries.
- Limit each change's surface to workspaces that use the changed capability, so
  concurrent work conflicts less and CI and hooks reuse Turbo caches.
- Preserve existing delivery units and [shipped contracts](../architecture/schema-evolution.md).
