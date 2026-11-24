# ADR: Define capability packages and shared rule ownership

> Status: Accepted
>
> Date: 2026-10-24
>
> Amended: 2026-10-25 to separate shared rules, card data, Widget runtimes,
> sharing/public presentation, release publication, script review and Redis infrastructure,
> then clarified to require cohesive capability ownership.
>
> Further amended: 2026-10-25 to allow complete App-owned page features, return Wiki
> browsing to the App, and consolidate shared Modal and Search responsibilities.
> This replaces the universal packages-first/App-exception rule, while retaining
> the specific shared and independent capability boundaries below.
>
> Amended: 2026-11-24 by [presentation and operator edges](./2026-11-24-presentation-and-operator-edges.md).
> The iframe message and theme protocol and the business-free host-embedding
> mechanisms belong to `@daoyuan/embed`, not Modal and UI as stated below, and
> the administration console belongs to `@daoyuan/workshop-administration`.
>
> Implementation status: See [project structure](../architecture/project-structure.md)
> for the current inventory. Target names do not establish feature delivery.
>
> Script Review status: Partly implemented. Its workspace holds attempt and
> report contracts and persistence, attempt admission, dispatch persistence,
> the analysis Workflow core with its stages, its report presentation, the
> review page's analysis view, the decision's analysis record and
> administrator retry; observability, retention and environment rollout remain
> target ownership defined by this decision.
> Since 2026-10-26 Submission admission admits no analysis: Script Review
> admits its own attempts after the Submission commit, and Editor does not
> invoke it.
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

The initial Wiki extraction applied the packages-first rule to browsing pages,
preferences and navigation. Their code remained coupled to Wiki routing and page
state, while manifests, public entries, styles and check configuration multiplied.
The original cache evidence justifies separating Wiki content from Workshop/Tavern
protocols; it does not prove a useful package boundary for each Wiki page. Shared
Modal mechanics already serve Wiki and Workshop, and Search has one format and
execution responsibility spread across several owners. Those are concrete shared
boundaries worth retaining and consolidating.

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

Apps may completely own dedicated pages and features. Related components, state,
queries, styles and tests stay together. Page-local code belongs near its route;
complete features spanning routes belong in `src/features`; cross-feature code
follows its actual responsibility. No universal layering or forwarding layer is
required.

Independent packages own shared capabilities or boundaries with concrete dependency,
runtime, verification or maintenance benefits. Consumer count is not the sole
criterion, and packages are not created mechanically for pages or directories.
Planned cross-App uses of Sharing, Publishing, Observability and UI justify their
shared boundaries before every integration exists. Existing mutual references
among extracted page packages are not evidence that those boundaries are useful.

Cohesion applies to either owner: state, operations, relevant presentation and
behavior tests move together. Packages never import App source; explicit runtime
entries and acyclic dependencies keep consumers from acquiring unrelated code.
Shared mechanisms may be consumed by complete App features without treating their
composition as an unfinished migration. Remove replaced implementations, unused
packages and forwarding entries after ownership changes.

Apps additionally own configured environments/providers, framework registration,
runtime entrypoints and deployment. The specific Workshop capability assignments
below preserve their repository, workflow and transaction authority; allowing
App-owned features does not relocate those established package responsibilities.

The initial foundation split renamed `@daoyuan/catalog` to `@daoyuan/content`
and separated the original data package into `@daoyuan/data`, for original game inputs
(including base-card source exports), content generators, artifacts and loaders,
and `@daoyuan/card-data`, for the CardManifest, character-pool and opening data
derived from those exports. The later Wiki-facing package also named
`catalog-data` is dissolved by the ownership amendment below; it is not another
data foundation. The initially selected capability packages remain:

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
Workshop Client and IP Badge packages, plus the independent `@daoyuan/database` infrastructure package to own database
schemas, migration histories, connections and transaction mechanisms. Their exact target names and complete
directory mapping are in the [specification](../architecture/capability-package-boundaries.md#directory-ownership-and-completion).
The current implementation inventory records which destinations are implemented.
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
presentation primitives. Wiki owns its Modal asset projections, generation and
delivery over Content definitions and Data readers. Shared Modal frame/media/cover
behavior, focus/scroll/close lifecycle and iframe protocols/bridges belong to
`@daoyuan/modal`, with React-free protocol entries. Concrete routes, data and
authorization stay with their owners.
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

Script Review is an independent capability whose package currently holds its
attempt and report contracts and persistence, attempt admission, dispatch
persistence, the analysis Workflow core with its stages, and report presentation.
It owns analysis inputs, attempt/status and report contracts, source/derived-view
provenance, scanning/deobfuscation/classification/Agent coordination, bypass and
partial-failure policies, and the analysis execution core. It uses Domain's frozen
content definitions and necessary deterministic Rules entries. It has no authority
to approve, modify submitted content, publish or install it.

Script Review and Publication remain siblings; neither depends on the other.
Editor owns atomic frozen-submission/analysis admission and invokes Script Review's
post-commit dispatch/recovery operations. Script Review owns attempt/report
persistence and evidence views. Review owns the human-decision/audit/publication-admission
transaction. Workshop registers configured runtime endpoints and connects these
operations. Decisions retain their specific analysis attempt/report
and frozen-content identity. Publication consumes approved frozen content without
rerunning analysis; analysis retries cannot rewrite earlier decisions. Script
models, deterministic policies, editing, preview and native installation retain
their Domain, Rules, Editor, Previewer and Tavern Runtime owners. The
[Script support specification](../compose/spec/workshop-package-scripts.md) and
[Script Review specification](../compose/spec/workshop-script-security-review.md)
define the target behavior. Script support is implemented; Script Review holds
its attempt and report persistence, admission, dispatch persistence, analysis
Workflow core with its stages, report presentation and review integration, and
its remaining behavior is outside this documentation change's implementation
scope.

Formal reports and displayed snippets are permanent private business data in R2;
PostgreSQL stores attempt state, exact report descriptors and review references
rather than duplicate reports. Script Review reuses generic Blob storage and
Database primitives without importing Publication. Ordinary logs, errors and
model/tool-call tracing use Cloudflare's native observability and platform
retention. Temporary Agent state/workspaces use SDK/runtime capabilities and are
released safely. Extra analysis artifacts require a concrete use and explicit
lifecycle; failure to save optional extras cannot block reports or human decisions.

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
Wiki owns complete browsing, preference, page-data and navigation features.
The `catalog-changelog`, `catalog-gallery`, `catalog-fortune`, `catalog-lore`,
`catalog-rankings`, `catalog-preferences`, `catalog-modal`, `catalog-data` and
`wiki-ui` extraction does not provide sufficient independent benefit and is
replaced by cohesive App ownership plus the existing shared capabilities.

Search owns query processing, matching, ranking, index construction/restoration,
search document formats, resource-integrity checks, provider caching and fallback.
It does not depend on Content, Data or an App. Content owns game models, versions
and content constraints. Data projects game records into search fields, validates
project version/index membership, calls Search and saves products. Wiki owns
search URLs/HTTP delivery, controls, filters, results and page state; Publishing
maps search results into knowledge responses, cursors and public links. Move
format/algorithm code out of Content rather than reverse the dependency to create
a Search/Content cycle. Preserve format, fingerprints, hashes, exact entity
coverage and validation at both generation and consumption boundaries.

Wiki and Workshop observability retain their capability boundaries and share
Monitoring mechanisms. Apps own only the deployment configuration and framework
registration portions of that capability. Whether the capabilities use separate
packages or isolated entries is decided by dependency and maintenance benefits,
not name symmetry or an application prefix.
The [specification](../architecture/capability-package-boundaries.md)
defines the complete target responsibilities and dependency constraints.

## Goals

- Drive boundaries by change surface: reduce the workspaces and shared files a
  feature change touches so concurrent tasks can progress independently.
- Give each complete App feature or shared capability a cohesive implementation
  and test owner, deleting replaced implementations and forwarding entries.
- Prevent rule drift through shared judgments and explicit scenario policies,
  preserving the distinction between partial checks and complete verification.
- Keep deployment/framework wiring distinct from feature implementation, while
  allowing complete App-owned features and packages with justified boundaries.
- Support independent development and verification through explicit, acyclic
  package boundaries and runtime-specific entries.
- Limit each change's surface to workspaces that use the changed capability, so
  concurrent work conflicts less and CI and hooks reuse Turbo caches.
- Lower maintenance cost through cohesive ownership and existing concrete
  operations rather than additional wrappers, package count or fewer lines.
- Preserve existing delivery units and [shipped contracts](../architecture/schema-evolution.md).

## Completion and retained constraints

Completion is assessed per owner: implementation and behavior tests are cohesive,
focused verification is runnable, consumers use appropriate runtime entries, and
replaced implementations, obsolete packages and forwarding entries are gone. App
features are supported owners rather than documented exceptions. Existing graph
checks passing does not establish these ownership facts. Core tests move with their
implementation; App route/provider/integration tests remain with their delivery.

This decision changes source ownership, not public URLs, APIs, framework topology,
Auth issuer authority, schema versions, migration history, atomic transaction/fence
semantics, generated bytes, CDN release authority or supported historical readers.
New package destinations do not authorize creating Script Review, script support or
Workshop sharing features as part of a relocation. Current inventories and migration
status must remain distinguishable from this accepted target.
