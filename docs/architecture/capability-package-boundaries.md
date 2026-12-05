# Capability Package Boundaries

Status: accepted target architecture, amended 2026-10-25 to distinguish complete
App-owned features from shared and independently useful capability packages. Implementation remains partial. This specification defines responsibilities,
dependency constraints and ownership invariants. It does not describe the current
source layout. [Project structure](./project-structure.md) records the current
workspace inventory; the [capability-package ADR](../decisions/2026-10-24-capability-packages-and-domain-consolidation.md)
records the decision and its rationale.

**Script Review is partly implemented.** `@daoyuan/script-review` holds its
attempt and report contracts, attempt repositories, private report storage,
attempt admission, Workflow dispatch persistence, the analysis Workflow core
and its JS-X-Ray, webcrack, classification and Agent review stages, with the
Agent's settings policy, review SDK contract and safety frame, the attempt
Agent itself (its tools, answer checks, classifier calls and Workflow start
on Agent Runtime's attempt Agent base), the AI Gateway classifier and the
analysis wiring its Workflow calls, and its
report view model and panel, the review page's analysis view and section, the
decision's analysis record, administrator retry and the cleanup of report
objects an unpublished package's deletion hands off; Workshop admits attempts
after each committed script-bearing submission while its `workshop-script-review`
Flagship key is on, configures the Agent's bindings, model access, telemetry
name and failure reporting, and the Workflow, Sandbox, settings object,
AI Gateway binding, provider secrets and report cleanup Queue that run them,
binds Script Review's decision participant into Review's decision step and its
report cleanup participant into Editor's unpublished package deletion, and
mounts the analysis section in Review's submission workspace.

## Package boundaries

Change surface is the primary design criterion: the implementation files and
workspaces a feature change touches, the concurrent work it interferes with, and
the CI/hook tasks it invalidates. Complete ownership should improve independent
development and maintenance while shared schemas, constants and rules remain
authoritative. Package count, moved-file count and smaller individual files are
not success measures.

An App may completely own its dedicated pages and features. Related components,
state, queries, styles and tests remain cohesive. Page-local implementation stays
near its route; a complete feature used across routes lives in `src/features`;
cross-feature code is organized by its actual responsibility. A `shared`
directory may group these responsibilities, with each subdirectory naming a
specific common duty. Feature-exclusive contracts, data, state and UI stay with
their feature rather than accumulating in a general shared directory. These are
ownership choices, not exceptions to a rule that Apps may only assemble packages.

An independent package owns a shared capability or a cohesive boundary with clear
dependency, runtime, verification or maintenance benefits. Consumer count is not
the sole criterion. A package does not need two deployed consumers; a planned
cross-application capability can have a justified owner before all integrations
exist. Conversely, dependencies among mechanically extracted page packages do not
establish independent value. Do not package every page or directory, impose a
uniform service/domain/client hierarchy, or add pass-through layers.

The chosen owner keeps the capability's implementation and behavior tests together.
Explicit browser, UI, server, persistence and execution entries preserve runtime
boundaries within a package. Packages declare actual dependencies, never import
App source and do not require generic APIs or a DI framework. Shared mechanisms
and App-specific behavior may have different owners without duplicating state or
rules; an App consuming a shared capability is not an incomplete extraction.

Apps also own framework registration, deployment configuration,
environment/credential lookup, selection of concrete providers, asset
materialization and configured runtime binding. A binding connects operations;
application feature logic belongs in the App's feature, not hidden under the name
of a provider or environment adapter. The specific Workshop capability assignments
below retain their package-owned repositories and transaction/lifecycle policy.

After an ownership change, delete replaced implementations, obsolete packages and
forwarding entries. Complete ownership is measured by a cohesive change surface
and preserved behavior, not by how little code remains in an App.

| Package | Owned responsibility | Outside its boundary |
| --- | --- | --- |
| `@daoyuan/domain` | Models, protocols and foundational operations for base-card components and Mod/DLC. Owns CardManifest, Draft/Entry/Manifest and frozen submission-content definitions; contract decoding, canonicalization, deterministic transformations, content-diff models/projections/computation, the README preview cut and its byte and Markdown-node limits (`readme-preview`), dependency solving, resource analysis, compilation and archive operations; `.dymod`, public Registry, Tavern and opening-preset contracts, including the pathnames of Registry snapshot objects and the discovery path every Registry client reads; the normalized Workshop image fields (media type, edge and byte caps, placeholder, Blob identity) that `.dymod`, Registry, upload and snapshot contracts share; the one package ID schema (`mod-content/primitives`) that every versioned contract applies. | Shared business judgments, scenario rulesets and complete verification gates; generated-data loading, database/HTTP/R2 access, environment/private-key configuration, Workflow scheduling, feature UI and actual Tavern Host execution. |
| `@daoyuan/rules` | Shared business judgments, structured diagnostics, scenario rulesets and complete verification operations for base-card components, Mod/DLC and Tavern interoperability. Owns component membership/integrity, dependency/conflict policies, publication constraints, resource and artifact closure, Registry/signature verification, Tavern installability and opening/apply policies. | Duplicate domain models, unrelated applause/authentication/notification policies, data acquisition, application snapshots/repositories, environment lookup, signing configuration, leases/Workflow, persisted reports, localized UI and actual Host writes. |
| `@daoyuan/applause` | Applause contracts and rules, counts, quota, rankings, client state, feature UI, Redis operations and persisted codecs; Widget elements, gestures and embed interaction lifecycle. | Permanent character identity authority, authentication issuance/verification composition, trusted request extraction, platform configuration, configured Widget entrypoints and page composition. |
| `@daoyuan/previewer` | Local configuration preview: domain/session state, lifecycle, view model, feature UI, Worker execution and Rust/WASM resolver implementation and artifacts. | Registry/Auth application composition, provider bindings, configured Worker entrypoints, route/navigation and application shell. |
| `@daoyuan/editor` | Complete content authoring: draft/section state, forms, local validation integration, changes/imports, save/reconcile/conflict coordination, authoring queries/commands/repositories, frozen Submission admission, and authoring/diff/issue views. | Redefinition of shared content judgments; human Review decisions, Publication execution, Registry authority, global identity policy, schema ownership, configured routes and credentials. |
| `@daoyuan/tavern-runtime` | Tavern Host/controller, installation, persistence, recovery, lifecycle, entry-index state, public Host API and browser-host HTTP/embedding capabilities; bootstrap coordination, concurrent loading and existing-instance identity; the host-operations entry through which scripts reach Tavern under managed operation lifetimes. | Character Creator behavior, deployment/release configuration, configured module URLs, final script assembly and CDN publication. |
| `@daoyuan/character-creator` | Vue character-creation UI, preset selection, Draft state/persistence, random draw/selection behavior, MVU and creation-specific Host orchestration. | Shared opening rules, original data pools/generation, general Tavern installation/recovery, final Regex/IIFE assembly and CDN publication. |
| `@daoyuan/terms-widget` | Terms Widget installation/uninstallation, host scan eligibility, DOM observation, streaming highlights, popover/embed lifecycle, Preview loader run/diagnostics/retry coordination and installed Workshop-entry overlays. Reuses Content's term models and matcher, Term Popover's element, Domain's public Host contracts and Tavern Runtime's host-operations entry. | Game term authority, shared matching rules, Tavern installation/controller ownership, authentication issuance, configured entrypoints and script/CDN delivery. |
| `@daoyuan/sharing` | Share contracts and historical codecs, content normalization, link creation/read/expiry, collision handling, business storage/retention, feature UI and OG rendering, including fragment layout and expired-share presentation. Target consumers are Wiki and Workshop. | Subject-specific lookup/access decisions owned by the subject capability, Workshop content models, environment credentials, deployment origins, configured routes and platform image/cache bindings. |
| `@daoyuan/publishing` | Public reading representations: metadata and canonical-link construction, character/lore Markdown, sitemap/LLM discovery, content negotiation and public discovery policies; agent-knowledge contracts/history, HTTP client validation, continuation cursors and WebMCP presentation. Consumes Content definitions and Data readers. | OG renderer and share storage, Mod/DLC release lifecycle, application routes, environment lookup, deployment/feature flags and platform response/cache bindings. |
| `@daoyuan/publication` | Complete release lifecycle: models, frozen plans, inventories/ledger, stage ordering, fenced execution, publication repositories and atomic operation predicates, retry/recovery/cleanup, and runtime adapters. Coordinates Domain construction and Rules verification. | Duplicate content rules/builders, shared schema/migration ownership, environment/private-key lookup, configured Workflow/Cron/Queue registration, human Review approval and Registry authority. |
| `@daoyuan/script-review` (partly implemented) | Complete advisory script analysis: inputs, attempt/report persistence, retained report evidence and provenance, scanning/deobfuscation/classification/Agent coordination, failure policy, execution and report presentation. | Human approve/reject authority, mutable Draft ownership, source rewriting, publication/installation lifecycle, shared schema ownership, platform log retention, credentials and configured review routes/provider registration. |
| `@daoyuan/registry` | Registry queries, browsing/release presentation, verified consumer session and caches, persistence, private-download policy, current-pointer CAS, index/snapshot/ReleaseDocument publication, signing coordination, metadata reconciliation and Registry Queue message handling. | Domain wire definitions, shared Rules verification, Publication lifecycle, configured origins/keys and Queue/HTTP registration. |
| `@daoyuan/release-presentation` | Release-content presentation shared by Registry's release pages and Review's submission views: safe Markdown and README rendering, image gallery and lightbox, package type and theme-tag badges and labels, opening-field labels, script entry details, opening-preset values, inventory and source pagers, entry flag tones, their messages and the release-content and Workshop modal stylesheets. | Registry index, session, persistence and signing; release-document reads and page composition; README preview cutting and its limits (Domain); review and authoring state; routes. |
| `@daoyuan/review` | Review reads/views, decision policy, audit evidence and the atomic human-decision/publication-admission transaction, using frozen submission identity and offering advisory analysis an opaque view token, a decision participant port and a view slot. | Mutable authoring state, advisory analysis, technical release execution, global identity policy and shared schema ownership. |
| `@daoyuan/validation` | Authoritative validation execution: fact acquisition, snapshot/report persistence, budgets, run lifecycle and runtime adapters using Rules scenarios. | Deterministic rule definitions, editor state, script-analysis model calls and configured Workflow registration. |
| `@daoyuan/assets` | Upload/attachment/resource lifecycle, normalization coordination, ownership/quota checks, repositories, storage adapters and asset cleanup/outboxes. | Domain reference parsing, shared image transformation mechanics, Publication object lifecycle, shared schema ownership and credential lookup. |
| `@daoyuan/workshop-governance` | The Workshop policy other capabilities authorize against: identity/profile, access and RBAC, moderation operations, audit and their repositories. It renders nothing. | Shared Auth issuance/verification mechanisms, other capabilities' resource rules, management views, schema ownership and configured entrypoints. |
| `@daoyuan/workshop-administration` | The Workshop administration console over Governance's policy: the management frame Review's desk also renders in, publisher/work/release/CardManifest/cleanup/Wiki management views with their data hooks, contracts and routes, and the administration access policy, navigation and cleanup administration operations. | Identity, RBAC and moderation policy and persistence, other capabilities' resource rules, schema ownership and configured entrypoints. |
| `@daoyuan/workshop-client` | Feature-independent Workshop browser integration: scoped cache/transport, auth/embed coordination, shell/account/error views, the route error screen's failure reporting over Workshop Observability's reporters, the production access gate's state views and Tavern controls receiving explicit state/actions. Features consume narrow entries; configured App layouts supply feature children/accessories without Client importing their implementations. | Feature query keys/invalidation/queries/mutations, Registry/Previewer authoritative sessions, feature implementations, generic UI/Auth mechanisms and concrete router/provider configuration. |
| `@daoyuan/modal` | Shared content-detail frame, media, portrait controls, mobile cover, focus/scroll/close lifecycle, styles and behavior tests; the iframe frame host, status view and lifecycle bridge over Embed's protocol. | The iframe protocol itself, concrete routes, page background/history and selection policy, data acquisition, authorization, and Terms Widget scanning and host mounting. |
| `@daoyuan/term-popover` | Term popover presentation shared by the Wiki and the Term Widget: the popover custom element with its host mounting, and the Markdown section that links matched terms and opens their popovers. Consumes Content's term models, matching sources and Markdown text extraction, Modal's overlay/escape coordination and Embed's theme contract. | Term authority, index and matching rules, host scanning, page routing and data acquisition. |
| `@daoyuan/ip-badge` | IP badge request interpretation, address normalization, badge construction and behavior tests. | Configured endpoint/provider selection, deployment and WAF operator tooling. |

“Target workspace” means an accepted destination, not an existing workspace.
Existing packages can also be partial. These destinations do not create new product
features: Workshop sharing, script entries and Script Review retain their separately
documented implementation status. Foundation ownership below also introduces the
target Database workspace.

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
definition. Registry owns index queries, release presentation, Registry
read/write authority and persistence, together with the consumer session: pinned
snapshot identity, network acquisition, last-known-good storage, release caches, request deduplication,
expiry and connection lifecycle. Its complete client and server capability belongs
to Registry; Workshop binds it to the deployed service.

Previewer defines the narrow snapshot/release-access port it consumes using
Domain contracts; Registry implements that port and Workshop connects the instances.
Freshness, availability and failure facts cross the port without Registry implementation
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
implementation and owns that execution and its lifecycle. Its Rust kernel owns the resolver resource-limit profile; generated browser-safe metadata is consumed by TypeScript schemas and checked against WASM, with no second handwritten set of limits.

Content-diff models, deterministic projections and computation belong to Domain,
over Domain's submission-content definitions. Editor owns their presentation. Editor and Review own authorized retrieval of their
current content and historical baseline, using Governance identity policy; those
reads do not enter the diff engine.

Sharing owns the share lifecycle and the only OG renderer. Publishing owns public
reading representations and may supply an OG destination in metadata, but does
not resolve share records. Apps combine resolved share state with their subject
and page presentation, including page background and return navigation. Concrete
content-type implementations may remain in Sharing and Publishing; anticipated
Workshop/Scripts use does not require a speculative subject/plugin framework.

Wiki features and the relevant Workshop capability resolve and authorize share
subjects through their owning operations. Sharing receives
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
transaction, Blob, signer and execution dependencies. Its repositories and fenced
operations live in Publication, using Database's shared schema and
transaction mechanisms. Atomic database-time fencing must remain an atomic SQL
operation, never a replaceable in-memory check. Registry current-pointer CAS has
one owner in Registry; Publication consumes its outcome through a bound stage.
Registry index composition, snapshot writing/signing, ReleaseDocument publication
and metadata queues belong to Registry, regardless of their former directory names.
Workshop supplies configured resources and connects these package operations.

`@daoyuan/database` is the independent database infrastructure owner for database
schemas, migration histories, connections and transaction mechanisms. Database
schemas mean storage tables/constraints; Domain and capability owners retain their
model, wire and persisted-JSON codecs. Infrastructure ownership does not merge
physical databases or unrelated migration lineages. The existing Workshop schema
and atomic transaction boundary remain single authorities. Capability repositories own their queries and atomic
business predicates over that schema. A transaction owner invokes participating
package operations within the same transaction; package extraction cannot replace
one commit with independently committed service calls. Lower-level packages do not
import consumers to orchestrate them; use concrete injected operations at genuine
cross-capability seams to preserve an acyclic graph.

Script Review and Publication are sibling capabilities composed by Workshop.
Script Review analyzes committed frozen script-bearing Submissions as advisory
evidence for the human decision; Publication executes releases already approved
by that decision.
Script Review uses Domain content models and necessary Rules policies without
depending on Publication, and Publication does not depend on Script Review.
Analysis attempts and publication attempts have separate identities and lifecycles.

The Agent's trusted instructions, runtime source and project documents live in the
private review SDK repository, which Script Review consumes by published commit.
Those references retain their existing code/contract owners and do not redefine
Domain/Rules policy: the SDK's project documents are a copy of named sections,
refreshed by a script from the owning documents.

Script entry support does not depend on Script Review. Editor owns the
transaction admitting a frozen Submission and admits no analysis attempt.
Validation's submission promotion still runs that transaction and records the
Submission from its verified run. It reaches the Draft only through Editor's
Draft admission, which Workshop binds: that port locks the Draft after its
package and workflow, releases its private image references and freezes it in
the same transaction. Validation's run preparation, retention and run reads
use the same port. Assets' upload, normalization, attachment and
entry-content admission declare their own Draft port, which Workshop binds to
the same Draft admission, so among packages Editor alone queries its Draft
tables. Script
Review, delivered separately, owns its own attempt admission, dispatch/recovery
and attempt/report persistence for committed submissions. Review owns the human
decision/audit transaction and invokes Publication admission atomically through
the shared transaction. Apps bind provider resources and register dispatch
entrypoints; they do not implement these admission policies or recovery flows.
Analysis state never blocks approve or reject. Scriptless submissions do not
start analysis or model calls. A decision records its submission/hash identity
and any analysis attempt/report it showed: Review's decision step calls a
neutral participant port in its transaction, and Script Review's participant,
which Workshop binds, records the view the reviewer saw. Later analysis retries do
not rewrite that evidence or start publication, and publication retries do not
rerun analysis. Derived analysis views never replace frozen or published source.

Formal reports and displayed evidence snippets are permanent private R2 business
data. PostgreSQL stores attempt state and exact report descriptors/review references,
not duplicate report bodies. Script Review uses Database's shared primitives and
Blob's generic storage operations without Publication dependencies. Cloudflare's
native observability owns ordinary logs, errors and model/tool-call tracing with
platform retention; SDK/runtime facilities own temporary Agent state and
workspaces. Additional persisted analysis artifacts need a concrete use and an
explicit lifecycle; failure to save optional extras cannot block the formal report
or human review.

Script entry support is implemented (milestones M1 to M4: content contracts,
authoring through Registry presentation, preview and installation, and end-to-end
readiness) and awaits its deployment sequence. Its model/protocol/construction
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
| `@daoyuan/content` | Game-version authority; character/lore/fortune models and content routes; image contracts/limits and term domain/index; permanent character identities, Wiki Modal asset contracts and version/alias semantics; content-specific constraints for admitted versions and entity/index membership; the Workshop ID grammar, including the package type list, the package local name and the length cap on a new package's local name, from which Domain's package type and local-name schemas derive, and the one composition, split and check of package IDs (the type an ID names, its name and publisher, a MOD's binding to its publisher, a stated identity); the pathnames of published release objects (ReleaseDocument, artifact and images) that the Wiki reads without Domain; the zone URL space of the main origin: the base path and asset prefix of each zone other than the Wiki and the zone a path belongs to, which proxies and cross-zone links derive from; the paths of the Workshop pages other zones link to or frame (package and release pages, entry and opening-preset embeds, embed status paths). No search engine, index format, provider cache or generated-data access, and no view: Content depends on no presentation workspace. |
| `@daoyuan/data` | Original game inputs, including base-card source exports and decoders; deterministic generators, generated artifacts and data readers. Extracts search fields from character/lore/fortune records, applies project content constraints, invokes Search build/verification and saves products. Depends on Content, Search and foundations, not Domain or Rules, and not operator tooling: the CLI provisions over Data and Card Data are `tooling/data-operations`. |
| `@daoyuan/search` | Query processing, matching, ranking, index construction/restoration, search document/manifest formats, resource integrity checks, provider caching and fallback. Content/Data integration supplies project version and entity-membership constraints; Search never depends on Content, Data or App source. |
| `@daoyuan/card-data` | Actual CardManifest data, character pools and opening inputs derived from Data's base-card source exports, with their deterministic generators, generated artifacts and loaders, including published-manifest loading. Consumes Domain definitions, explicit Rules entries for generation and validation, and Data/Content inputs. |
| `@daoyuan/ui` | Neutral presentation primitives, ordinary Dialog/Drawer/SideDrawer, text/Markdown/code-input controls reused by Editor and Notifications, generic messages and CSS. Shared content-detail Modal behavior has its own Modal owner, and host mechanisms that render nothing belong to Embed. No content identity, term resolution or Workshop policy. |
| `@daoyuan/embed` | React-free embedding primitives: the common iframe message and theme protocol (codecs, theme query contract, host theme resolution) and business-free host mechanisms (capability detection, random identifiers, parent-window lookup and the SillyTavern `#chat` page predicate, window-module injection, iframe permissions, abort-signal composition, frame copy and diagnostics). Depends on Schema alone, so Domain, Auth and Widgets use it without entering the UI or Modal change surface. No frame, view, hook or business policy. |
| `@daoyuan/rule-engine` | Business-independent rule identities/bindings, ordered synchronous/asynchronous execution, exception attribution and result aggregation. No content/domain models or scenario policies. |
| `@daoyuan/redis` | Explicit configuration validation, provider client construction, narrow command/store contracts, Lua execution mechanisms, the shared site request limiter, cancellation/deadline propagation and readiness probes. Feature keyspaces, retention, scripts, domain codecs and application environment lookup stay with their owners. |
| `@daoyuan/database` | Database infrastructure: database schemas and constraints, immutable migration histories, connection and transaction mechanisms and shared atomic primitives. Preserves the single Workshop PostgreSQL lineage and each independently owned datastore's lifecycle. Feature repositories and business transaction policies remain with their complete capability owners. No reverse imports of feature implementations. |
| `@daoyuan/wiki-observability`, `@daoyuan/workshop-observability` | Complete failure reporting and diagnostic capabilities for their respective consumers, including failure identities/contracts, sanitization, classification, privacy and browser reporting. Wiki Observability also holds the Wiki's route-error reporting hook; Workshop's is in Workshop Client, because server capabilities consume Workshop Observability and it must depend on no UI workspace. Both reuse Monitoring mechanisms. Apps own deployment configuration, environment reads, SDK/provider installation and framework registration. Keep package/runtime isolation according to dependency and maintenance benefits; names alone justify neither merging nor returning a capability to an App. |
| `@daoyuan/auth` | Complete Auth mechanisms, including OAuth/session/grant/issuance, persisted stores and browser coordination through explicit runtime entries. Wiki alone exposes configured issuer/Cookie routes and owns its sign-in dialog; Workshop remains a verifier. Auth depends on no UI workspace. |
| `@daoyuan/notifications` | Complete notification/poll rules, voting, persistence, gateway, Durable Objects and feature UI, with separate browser, Worker and administration entries. `apps/notification-worker` registers the configured classes and routes. |
| Existing foundation packages | Schema owns text/canonical JSON/Base64/Envelope primitives, the canonical JSON hash identity of persisted envelopes and Workshop's deployment-environment parsing (server entries); I18N owns locale/message primitives; Monitoring owns telemetry mechanisms and health/readiness policy over an explicitly supplied App environment reader. WebMCP, Cloudflare WAF and Config retain their infrastructure boundaries. Business readiness queries stay with the capability they assess. |

Permanent character identity, including retired identities, has one authority in
Content. Applause owns eligibility and other applause-specific policies. Data
owns the derived public registry. Opening pools belong to Card Data, preset models and
transformation mechanics to Domain, and shared preset/mode policies to Rules.
Interactive creator selection/draw behavior belongs to Character Creator.

Wiki owns its Modal asset projection, manifest generation, materialization and
HTTP delivery, consuming Content's version/alias semantics and Data's authoritative
readers. Its React providers, SWR hooks, page data requests, image-origin projection
and error presentation belong with the App features they support. There is no
intermediate Catalog Data capability package.

Search owns the existing search format and algorithms without importing the game
version registry or business entity models. Content/Data integration validates
registered versions, index scope and expected entity membership on generation and
consumption; Search validates bytes, hashes, format identity, document uniqueness
and exact membership against those admitted inputs. Browser and server consumers
preserve these checks before either the primary index or fallback becomes usable.
Moving ownership preserves index bytes, schema versions, engine/tokenizer/ranking
fingerprints, ordering, cache identity and failure semantics. Wiki owns resource
URLs and HTTP delivery, search controls, filters, result presentation and page
state. Publishing owns knowledge response contracts, HTTP client validation,
continuation cursors and public links, as well as converting search results into
those responses. Its client/contracts entries are React-free; WebMCP mounting
uses a separate UI entry. Character/Lore/version models remain in Content.

Redis provides execution mechanisms; Applause, Sharing, Auth and Registry
retain their own keys, TTLs, atomic business scripts and result codecs. Consumers
select operation budgets, retry and decoding policies; extracting infrastructure
does not unify distinct deadline scopes or alter shipped deserialization behavior.
Script-cache misses and unknown write outcomes remain distinct: generic execution
does not turn a timeout into permission to repeat a mutation. Runtime-specific
facilities, including Node deadline context, have explicit server entries. Apps
own environment/credential lookup and instance binding; readiness aggregation and
business error classification remain with their callers.

## Application responsibilities

Apps remain independent delivery units. Package ownership does not create a
service, public API or separately deployed process. Apps own dedicated features, import explicit shared-package entries and bind
runtime instances; they never retain a second implementation of the same capability. `pages`, `routes` and `bindings` describe responsibilities rather than
requiring those literal directory names.

| App | Package-owned implementation | App-owned features and delivery |
| --- | --- | --- |
| Wiki | Content/Data, Search, Modal, Term Popover, Auth, Applause, Sharing, Publishing, Notifications, Wiki Observability and supporting foundations. | Complete dedicated browsing, preference, page-data and navigation features with their tests; page/API/proxy entrypoints, registered Auth issuer and Cookie transport, environment/origin/font/image/cache configuration, retired notification class registration and Wiki asset projection/materialization. |
| Workshop | Editor, Previewer, Validation, Review, Publication, Registry, Assets, Governance, Workshop Administration, Workshop Client, Database and shared packages; Script Review (partly implemented). | Page/API/embed/proxy entrypoints, environment/provider/signer instances, configured Worker/Workflow/Cron/Queue/Actor/Agent registration, router integration and deployment. |
| Scripts | Character Creator, Tavern Runtime, Terms Widget and Applause Widget with their complete lifecycle and tests. | Configured startup/module/asset URLs, final artifact assembly, fixture delivery, release metadata and explicit CDN publication. |
| Check IP | IP Badge. | Configured request endpoint, provider selection, deployment and WAF operator commands. |
| Notification Worker | Notifications. | Registered Worker entry, Durable Object classes, routes, configuration and deployment. |

Only actual direct consumers declare dependencies. Wiki preference persistence
belongs to its complete App feature, independently of Sharing. Public Publishing and
release Publication are distinct capabilities. Review owns its decision and
publication-start transaction; Registry owns both consumption and write authority.
Do not introduce a second Registry Client package or cache. Dedicated App features
and shared capabilities follow the same cohesive-ownership and no-duplication rules.

## Directory ownership and completion

The following is a target mapping of current business directories, not a claim
that the new workspaces exist. Existing package locations and current App paths
remain authoritative until code and tooling move together.

| Current implementation | Complete target owner |
| --- | --- |
| Workshop `modules/authoring`, `content` | Complete in `@daoyuan/editor`: authoring read models, queries, commands and repositories (`/authoring/*`), including the section command and read tables, route locators and error presentation Workshop's Draft routes bind, and the Draft storage and slice repositories (`/drafts/*`); trusted catalog acquisition is in `@daoyuan/validation/resolution/server/*`, content-diff computation in `@daoyuan/domain/content-diff/computation`, package-tag and opening-field labels in `@daoyuan/release-presentation/domain/package-tags` and `/domain/opening-preset-fields`, and review feedback in `@daoyuan/review/domain`. Authoritative shared models/judgments remain Domain/Rules. |
| Workshop `modules/local-preview` | Complete in `@daoyuan/previewer/workshop/*`: the preview session, panel, Tavern client and Worker entry seam. Workshop binds browser auth, pinned Registry bytes, exact-resource reads, failure presentation and the configured Worker snapshot acceptor, and connects Previewer installation state to Registry action slots. Previewer has no direct Registry or Auth package dependency; Workshop Client still supplies shared Auth integration. App composition selects the Auth artifact-consumer policy and supplies the existing authorization port; shared failure facts and artifact HTTP contracts belong to Domain. Cross-capability integration suites live with App composition. |
| Workshop `modules/review`, `registry`, `publication`, `validation`, `assets` | Complete in their respective capability packages, including repositories and orchestration. |
| Workshop `modules/access`, `identity`, `moderation`, `administration` | Workshop Governance for identity, access policy and moderation, and Workshop Administration for the administration console, consuming other capabilities' operations for management actions. Complete in `@daoyuan/workshop-governance` and `@daoyuan/workshop-administration`; the access gate's state views are in `@daoyuan/workshop-client/access-gate`. Moderation defines the Registry availability port and cleanup administration receives Assets, Publication and Script Review operations from App composition. |
| Workshop `modules/client-data`, feature `shell` | Generic scoped cache/transport/auth integration and feature-independent shell views to Workshop Client; capability query keys, invalidations, clients and hooks to their feature owners. Neutral controls to UI, Auth mechanisms to Auth, notification UI to Notifications. App layouts supply feature children/actions/accessories. Complete: `@daoyuan/workshop-client` renders an injected navigation model with search, notification and menu slots; feature keys live with their features; Registry owns the directory header search. |
| Workshop `modules/cleanup` | Asset and Publication own resource cleanup, and Script Review owns its report cleanup ledger and lane; Database owns the shared Outbox messages, transaction scheduling, send-before-delete publishing and bounded reconciliation through separate leaves. Workshop Administration owns scheduled lane orchestration and overdue-resource evidence. App Cron/Queue entrypoints bind database, Queue, request lifecycle, failure reporting and Registry wakeup. Behavior tests follow these owners; App tests verify configured delivery. |
| Workshop `platform/database` | Database. Complete: schema, migration history, contract, executor/transaction mechanisms and lineage tooling are in `@daoyuan/database`; credential lookup, the selected runtime connection binding and credentialed operator commands remain App delivery. |
| Wiki browsing and former `catalog-*` / `wiki-ui` packages | Complete dedicated features return to Wiki: Gallery, Lore, Rankings, Preferences and Modal navigation/views span routes in `src/features`; Fortune page/API contracts and data belong to `features/fortune`, while its page UI, Changelog and standalone character-page implementation colocate with their routes. Cross-feature code keeps clear duties in `src/shared`: Wiki search delivery/provider/hooks/UI are together in `shared/search`; generic content reads/resource transport stay in `shared/catalog`; feature-exclusive Modal assets/codecs/diagnostics stay in `features/modal`. Content retains models/version semantics; Data retains readers and game-data generation; Search owns search format/algorithms/verification/provider state; Modal owns shared detail and iframe mechanics. Publishing retains knowledge/Markdown output and Sharing retains link/storage/OG behavior; Wiki composes page background and return navigation. Replaced packages and forwarding entries are removed. |
| Wiki `modules/auth`; Wiki/Workshop `modules/notifications` | Auth and Notifications respectively, including server implementation and persistence. Auth is complete: the Wiki issuer and consumer are in `@daoyuan/auth/wiki/*`, whose repositories receive a store opener and whose callback pages and avatar proxy receive the no-store headers; `platform/auth` binds them with the route wrapper and environment-backed config. Notifications is complete: Wiki's consumer API, rules, socket upgrade and SQLite Actors are in `@daoyuan/notifications/server` and `/worker`, which receive Wiki's Actor bindings and failure recorder. Workshop's part is in `@daoyuan/notifications/administration/*`: the management HTTP adapter receives the zone flag, identity classification, JSON encoding and failure reporting from Workshop's route binding, and the management page, form, client and preview receive the API path, administration frame, sign-in, failure presentation, session and reporting through a host the Workshop page supplies. |
| Wiki `community-monitoring`; Workshop `modules/monitoring` | Capability-owned readiness queries and telemetry mechanisms in Monitoring; App endpoint binds configured probes without business classification. Workshop's part is complete: Registry generation and download-fact verification are in `@daoyuan/registry/server/readiness` and `/readiness/downloads`; `apps/workshop/src/platform/monitoring` binds the configured database, Blob, Redis, signer and trust inputs. Wiki's part is complete: `apps/wiki/src/platform/monitoring` binds the community probe, which checks the Applause configuration and Redis readiness through Redis's provider probe. Neither App keeps a `src/modules` layer; both registries retire it. |
| Scripts Widget entrypoint lifecycle | Owning Widget packages. Check IP's former `modules/ip-badge` is complete in IP Badge. |
| App `platform` / `shared` helpers | Platform code owns framework registration, environment selection and configured runtime wiring. App-owned feature and shared page code remains local where it has a concrete responsibility; shared capabilities and foundations retain their mechanisms and tests. Directory names do not determine ownership. |

A capability is complete when its implementation and behavior tests have one
cohesive owner, replaced implementations and forwarding entries are removed,
consumers use appropriate concrete entries, and focused checks exercise its behavior.
App tests cover App-owned features, delivery and real integration; package tests
cover their owned state transitions, persistence and execution. Moving ownership
moves the corresponding behavior coverage without discarding distinct regressions.
Graph checks must cover actual runtime closures and dependency direction. Same-App
features and tests may import concrete local leaves without a public-entry barrel
or an artificial per-feature edge registry. Package-to-App and cross-App imports
remain forbidden, including type-only imports. Local feature cycles and client
closures that reach server-only code remain checked; Embed must exclude React,
UI, Modal, framework and host-runtime implementations. The
Domain-owned solver corpus runs against both TS and Worker/WASM implementations;
existing property and failure-lifecycle tests retain their independent coverage.

For each implemented extraction, record representative before/after change
surface and task-dependency evidence in its review/validation record. Use the
existing change-surface report and Turbo task graph/cache results to check which
workspaces rerun for a feature-only edit and which correctly rerun for a shared
contract change. Include production, test, development and tooling dependencies,
explicit task inputs and shared registration files. A feature-only change should
primarily stay with its owner; unrelated invalidations or repeated cross-owner
edits need a concrete explanation. Cache gains must come from correct
boundaries, not omitted inputs, disabled checks or lost integration coverage.

Compatibility, database transaction/fence semantics, URLs, generated bytes,
Widget assembly and supported historical readers must remain verified. Builds and
browser/provider checks follow the repository's existing requirements. Passing the
current graph registry or creating a package does not prove complete ownership.

## Dependency direction

Arrows point from a consumer to its dependency, not along execution or data flow.
The diagrams use target package names without the `@daoyuan/` prefix. They show
the shared core and data, feature dependencies, and public presentation/storage
dependencies separately. They illustrate selected constraints rather than an exhaustive
workspace inventory; the ownership tables include the additional target packages.
Application composition is recorded in the table above.

```mermaid
flowchart TB
  CD["card-data<br/>Card, manifest and opening inputs, generators and loaders"]
  DATA["data<br/>Content inputs, generators, artifacts and loaders"]
  R["rules<br/>Judgments, scenario rulesets and verification"]
  D["domain<br/>Models, protocols and foundational operations"]
  RE["rule-engine<br/>Generic rule execution"]
  C["content<br/>Game versions, characters and terms"]
  UI["ui<br/>Neutral presentation primitives"]
  M["modal<br/>Shared detail and iframe lifecycle"]
  E["embed<br/>React-free iframe protocol and host mechanisms"]
  TP["term-popover<br/>Term popover presentation"]
  S["search<br/>Formats, algorithms and index execution"]

  CD -->|Generation and validation entries| R
  CD --> D
  CD --> DATA
  CD --> C
  DATA --> C
  DATA --> S
  C -->|Content admission contracts| S
  TP --> C
  TP -->|Popover coordination| M
  TP --> UI
  M --> UI
  M --> E
  D -->|Protocol values| E
  R --> D
  R --> RE
  D --> C
```

```mermaid
flowchart TB
  CC[character-creator]
  E[editor]
  P[previewer]
  T[tavern-runtime]
  TW[terms-widget]
  PUB[publication]
  SR["script-review<br/>Partly implemented"]
  A[applause]
  R[rules]
  D[domain]
  CD[card-data]
  C[content]

  CC -->|host-operations| T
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
  TW -->|host-operations| T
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
  S[search]

  SH -->|Content-specific contracts| C
  SH -->|Storage entries| REDIS
  SH -->|Presentation entries| UI
  WEB --> C
  WEB --> DATA
  WEB --> S
  A -->|Storage entries| REDIS
  AUTH -->|Redis-backed adapters| REDIS
```

Registry's storage adapters also use Redis, with App-selected credentials and
Registry-owned business storage policy. Sharing and Publishing reuse the
content side of the graph; neither introduces Workshop's release dependencies
into Wiki. Publication has no dependency on those presentation capabilities.

Presentation entries in Editor, Previewer and Applause also use UI. Other
foundation dependencies are declared where actually used; the diagrams do not
require every package to depend on every foundation. Content has no presentation
dependency, so Domain and Data acquire none through it. Card Data's
generation and validation dependencies do not make its ordinary loaders import
authoring or installation rulesets.

Script Review's report presentation may use UI, Release Presentation's safe
Markdown and Workshop Client's data and mutation helpers, through its own client
entries over browser-safe view models. Its server entries use Workshop
Governance's identity policy for the administrator capability that retries
analysis.
Its analysis runtime is separate from report reading and presentation; this does
not introduce a dependency from Publication to analysis execution.

Terms Widget consumes the public installed-entry API supplied by the Host and
the message/event contracts in Domain. It reaches Tavern Helper events, message
reads and the streaming message ID only through Tavern Runtime's host-operations
entry, the only part of Runtime the boundary registry allows it. It does not import Tavern
installation internals merely to observe an event or read installed entries.
Content does not own the Workshop-entry overlay.

- Package dependencies are acyclic. Packages never import app source, and apps
  never import another app's source.
- Content and Data do not depend on Domain, Rules or Card Data. Domain does not
  depend on Rules, Rule Engine, Data, Card Data, Applause, Previewer, Editor,
  Tavern Runtime, Character Creator, Terms Widget, Sharing, Publishing, Publication
  or Script Review.
- Wiki depends on neither Domain nor Rules, directly or through another package.
- Sharing and Publishing do not depend on each other, Domain, Rules, Card Data or
  Publication. Subject capabilities prepare their inputs through configured bindings
  without adding those dependencies to Sharing or Publishing.
- Publication depends on Domain/Rules and Database for its persistence,
  not App source or Registry execution. Registry is connected as a bound stage.
  Redis depends on no business package or App source.
- Script Review depends on Domain and necessary Rules entries, not application
  source, Publication or Tavern Runtime. Script Review and Publication do not
  depend on each other; Workshop supplies their distinct runtime bindings. Its
  report panel alone also uses Release Presentation's safe Markdown UI entry;
  Script Review does not depend on Registry, and the panel's runtime closure
  reaches no Registry or Publication code (runtime boundary case G13).
- Review and Script Review take release-content views from Release
  Presentation, not Registry, so Registry changes stay outside their change
  surface. Release Presentation depends on no Workshop capability package
  (Registry, Review, Script Review, Editor, Publication or Validation)
  ([release presentation ADR](../decisions/2026-12-04-release-presentation-workspace.md)).
- Rules depends on Domain and Rule Engine, not Data, Card Data, apps or feature
  packages. Rule Engine depends on neither Domain nor Rules nor other business packages.
- Search depends on neither Content, Data nor App source. Project version and
  entity/index admission remain in the content/data integration; Search owns
  format, integrity, cache and fallback mechanics.
- Modal does not depend on Content, Domain or App source. The iframe protocol it
  bridges belongs to Embed, which depends on Schema alone and imports no React; concrete page routing/data/auth and Widget host
  scanning/mounting stay with their owners.
- UI does not depend on business packages. Domain and Rules depend on no
  presentation workspace (see [Change surface](#change-surface)).
- Previewer and Editor are sibling capabilities with no mutual dependency.
  Tavern Runtime does not depend on Character Creator.
- Domain operations and Rules receive data as inputs and do not load generated
  artifacts or application repositories. Rules uses Domain models without
  duplicating Draft, Entry or CardManifest representations.
- Exact game-version registration belongs to Content. Base-card source exports
  belong to Data; actual CardManifest data, its generators and published-manifest
  loading belong to Card Data.

Wiki features consume Content/Data, Search, Modal and complete presentation
capabilities; those packages never depend on Wiki. Search has no Content/Data/App
dependency. Embed's protocol stays React-free and independent of App routing or
authorization; common UI entries do not acquire the concrete Wiki/Workshop pages. Workshop features may consume narrow
Workshop Client infrastructure/control entries; Workshop Client never imports feature
implementations. Configured App layouts pass feature children, navigation/actions,
notification menu/unread facts and Tavern session facts into its shell. Shared
Notifications stays independent of Workshop Client: its management view receives
authorized context through configured composition and reuses Auth/UI primitives.
Governance owns
identity policy; Administration accepts concrete management operations without
lower-level capabilities importing its administrative orchestration. Review's decision and
Editor's submission operations bind participating capabilities explicitly; neither
creates reverse dependencies from Publication or Script Review. Database
must remain independent of feature implementations and Domain/Rules so consumers
do not acquire unrelated business dependencies. Datastore/runtime entries keep
PostgreSQL connection code separate from SQLite/Actor storage mechanisms. Capability
repositories decode stored values using their owning contracts; moving storage
schema does not transfer those contracts into Database.
Notifications and Auth keep server persistence outside their browser-safe closures.
Notifications must not depend on Editor: Wiki consumes Notifications, and an Editor
workspace dependency would pull Domain/Rules into Wiki's task graph even with a
separate management entry. Neutral editing controls shared by the two capabilities
belong to UI; their business forms/state/services remain with their respective owners.
IP Badge does not depend on other application features.

## Change surface

Task-cache boundaries follow workspace dependencies, even when consumers import
narrow public entries. Wiki's dependency closure, including Modal, Search, Auth,
Notifications, Content, Data, Applause, Sharing and Publishing, stays outside
Domain/Rules/Card Data/Publication/Script Review, transitively over every
package.json dependency kind; the
[workspace boundary test](../../tooling/verification/tests/workspace-boundaries.test.ts)
checks it. Separate runtime entries cannot repair an unwanted workspace dependency.
Package boundaries account for independent change patterns as well as capability
ownership; runtime entry isolation alone does not provide
independent task-cache invalidation.

- Shared base-card, Mod/DLC and Tavern constants, limits, schemas and contracts
  belong to Domain; their shared business judgments belong to Rules. Their broad
  change surface is accepted: a change there reruns every dependent. Other
  capabilities retain their own constants, schemas, codecs and rules, including
  Applause, Auth, Notifications, Sharing and publication lifecycle policy.
  Business-independent text/canonical JSON/Base64/Envelope primitives belong to
  Schema.
  Reuse within or across consumers does not by itself move a definition into
  Domain/Rules. Feature state, lifecycle and presentation remain with the feature.
- Tasks that declare explicit upstream inputs instead of following the workspace
  dependency graph, such as Card Data's build, list exactly their upstream
  closure. Stale input lists produce incorrect cache hits.
- A workspace declares only packages whose capabilities it uses. A dependency
  added for one helper places the consumer in the provider's whole change surface.
- An additional package requires a cohesive responsibility and evidence of a useful
  dependency or independent-change boundary. Unrelated invalidations inform that
  decision; directory size or a single consumer count does not decide it.
  The evidence is a replay of merged pull requests (`pnpm report:change-surface
  --replay`): the new workspace must remove a dependency edge from a frequently
  edited producer to its consumers, or isolate a file that unrelated changes edit
  together. Relocating code without removing an edge does not qualify; replays
  rejected separate Wiki Dataset and Tavern-contract workspaces on this ground
  ([measured boundaries ADR](../decisions/2026-11-13-measured-change-surface-boundaries.md)).
- Deployed Apps never depend on operator tooling. An App depends on the App
  manifest contract that declares it (`@daoyuan/app-manifest`); the CLI depends
  on the same contract and reads declarations from disk.
- Presentation workspaces stay out of model and server closures. UI, Modal,
  Term Popover, Release Presentation, Workshop Client and Workshop
  Administration are what design work edits most. A workspace that holds only
  models, rules, data, persistence or server operations (Content, Data, Search, Domain, Rules, Card Data, Embed,
  Auth, Database, Blob, Workshop Observability, Workshop Governance, Assets,
  Validation, Publication, Publishing and Wiki Authoring) reaches none of them, and
  neither does Tavern Runtime, which draws its own host dialog,
  over any package.json dependency kind; the workspace boundary test checks it
  and prints the dependency path. Such a workspace takes a protocol value or a
  render-free helper from Embed. A view that a package would hold for one App
  belongs to that App, as the Wiki's sign-in dialog does, and a console over a
  policy is its own workspace, as Workshop Administration is over Workshop
  Governance
  ([presentation and operator edges ADR](../decisions/2026-11-24-presentation-and-operator-edges.md)).
- Packages never depend on operator tooling. No workspace under `packages/`
  reaches the App manifest, the CLI SDK or the CLI: the CLI provisions over
  Data and Card Data are `tooling/data-operations`, which declares them as an
  App does. The workspace boundary test checks it.
- A test that compares two owners' definitions lives in a workspace that
  already depends on both and adds no dependency to either: Workshop Governance
  compares the database's publisher display-name projection with Auth's
  derivation.
- The boundary validator walks every workspace's `src`, the top-level roots
  its registry names and its `additionalSourceRoots`. A new workspace or a root
  under `src` registers nothing in Verification; a root outside `src` also needs
  a glob in the `validate:module-boundaries` inputs of
  `tooling/verification/turbo.json`, and the workspace boundary test fails until
  it is hashed.
- No workspace depends on Verification, which changes with every new check;
  the workspace boundary test checks it. App build plugins import the import
  graph, static-chunk closure and client syntax baseline from
  `@daoyuan/build-analysis`, which Verification's boundary validation also
  uses. E2E owns the pixel analysis of its Android modal runner.
- Failure-chain serialization limits belong to Monitoring:
  `REPORTED_FAILURE_LIMITS` in `@daoyuan/monitoring/failure-limits` bounds the
  causes a report covers beyond the reported error, the serialization depth and
  each reported string. Sentry clients, Workers Logs exception records, the
  Local Preview Worker exception, operator and copyable failure text, and the
  lookups that read a report's facts from its causes use it. Bounds of a
  different quantity keep their owner: the Workshop failure record's projection
  depth and length (rejected, not truncated) and the search depth of a
  classifier that decides a response or retry.

### Entry-kind behavior

Workshop entry kinds have one content owner and no central behavior registry.
The [entry-content contract](../compose/spec/workshop-entry-content-contract.md)
in `@daoyuan/domain/entry-content` owns the kind vocabulary, each kind's content
schemas and its contract facts (order group, archive directory, label, local ID,
default switch, installable, entity, resource, Wiki kind). Projection code reads
facts through `/facts` and never branches on a kind. The named subsets have one
definition each, derived from the facts: the entity kinds Worldbook and Character
(`WorkshopEntityEntryKind`, `isWorkshopEntityEntryKind`), the resource kinds Regex
and script (`WORKSHOP_ENTRY_RESOURCE_KINDS` in `/resource`), and the kinds the Wiki
documents with their Wiki document kind (`workshopEntryWikiKind`,
`WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS`), the one mapping from Workshop entry kinds
to Content's `WIKI_ENTRY_KINDS`. A kind's order group is the Tavern collection its
entries live in. Base-card source types belong to Domain `card-manifest`
(`CARD_SOURCE_TYPES`). Schemas and lists of kinds or order groups outside the
owner derive from an entry-content version (`workshopEntryKindsAt`,
`workshopEntryKindSchemaAt`, `installableWorkshopEntryKindsAt`,
`workshopEntityEntryKindSchemaAt`, `workshopEntryOrderGroupSchemaAt`): frozen
schemas pin the version they shipped with, current-only ones use the current
version. Database's PostgreSQL enums
stay frozen literals, which the
[storage agreement test](../compose/spec/workshop-entry-content-contract.md#52-validator)
compares with the vocabulary in order.

What a capability does differently per kind lives in that capability: one plain
table per capability, checked with `satisfies` against a type keyed by the kinds
it supports, with each kind's implementation in its own module of one kind
directory (Rules entry, Tavern projection and Tavern apply; Editor domain and
client forms; Review; Registry; Previewer; Tavern Runtime; Domain submission).
Each workspace registers its kind directories in its own `module-boundaries.ts`
as members of Domain's `entry-kind-behavior` family, the only areas that may
import the live vocabulary (`/kinds`) and per-kind content (`/kind-content`,
`/draft-content`); Domain `tavern` is the `entry-kind-host-abi` member that
composes per-kind host schemas. Both families are exclusive: no explicit edge may
grant their targets, and kind narrowing outside them fails lint. No
cross-capability registry object, runtime registration or table of tables
exists, and no capability imports another capability's table.

Script Review stays a sibling: EC and every `entry-kind-behavior` member, Editor,
Validation, Review and Publication are forbidden to import `@daoyuan/script-review`,
and script entry support does not depend on it.

## Shared rule ownership

Rules is the shared authority for base-card, Mod/DLC and Tavern interoperability
judgments. Applause, sharing, authentication, notification, script-analysis and release-lifecycle
policies retain their own capability owners. The [shared rule specification](../compose/spec/workshop-rule-engine.md)
defines execution semantics and scenario-specific compatibility constraints.

- Each business invariant has one judgment implementation. Independent trust
  boundaries execute the shared judgment without copying it.
- Decode untrusted input at its owning boundary, then rely on established internal
  invariants. Do not add consumer-specific limits, schema copies or fallback
  validation merely because data crosses a package. A genuinely distinct trust
  boundary or supported scenario difference remains explicit and verified.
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

Script Review's analysis execution and tool/model integrations belong to its
explicit server/runtime entries; its SDK-free Workflow core (`/workflow/*`)
sequences the stages behind interfaces those runtimes implement. Models,
findings and report UI do not import Workflow, Agent or Sandbox execution: the
report panel (`/ui/ReportPanel`, over the `/domain/report-view` view model)
reaches only Script Review's domain contracts, i18n, shared UI primitives and
Release Presentation's safe Markdown, and the analysis section (`/ui/AnalysisSection`, with its data hook
`/ui/data/hooks`) adds only shared UI and Workshop Client helpers, which runtime
boundary case G13 checks. The review page's analysis view and retry routes
reach no analysis execution, decision operation or Publication execution
(case G14), and the decision route reads no private report. Long
analysis stays outside deterministic Rules checks and Validation's runner; model
calls do not expand that runner's per-binding budget. Workshop binds SDK
resources, credentials and configured entrypoints; it does not retain a second
analysis orchestrator or the Agent's behavior. The JS-X-Ray and webcrack stages
(`/workflow/tool-stages`) run in Workshop's Sandbox Durable Object, and the
classification stage (`/workflow/classification-stage`, with its Decisions
contract in `/workflow/classifier`) calls the classifier (`/agent/classifier`)
through Workshop's AI binding and AI Gateway; the Agent review stage
(`/workflow/agent-stage`) runs one Think turn in the attempt's Agent
(`/agent`), and `/agent/analysis` wires the stages to that Agent for the
Workflow Workshop exports.

Publication's Workflow orchestration (`/workflow/orchestration`) names each
durable step and the operation it runs; `/workflow/operations` holds those
operations and the step retry policy. Workshop binds the steps to the Workflow
step, the loopback step entrypoint and the Registry Queue once, and keeps the
Workflow and entrypoint classes, the instance check, the step results' transport
across the loopback and failure reporting. Registry's Queue consumer
(`/server/publication/metadata-queue-consumer`) decides how each delivered
message is applied, redriven, refreshed and retried; Workshop routes its
environment's queue to it and binds the writer, maintenance, consumer page
refresh, redrive send and Wiki start. The ten-minute Workflow reconciliation
reads each unsettled execution's Workflow status in Workshop and calls the
owning capability's listing, settlement and start.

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
to Domain. Shared Modal frame/media/cover and iframe lifecycle belong to Modal;
term matching and term-specific interaction policy belong to Content, and the
popover element and its Markdown section to Term Popover. Modal exposes neutral
overlay/escape coordination for those popovers without importing Content, and generic UI remains independent of business rules.

Neutral Workshop shell primitives that feature packages use, such as section
headings, notices, help hints, loading indicators and copy-error controls, belong
to UI. Auth owns browser authentication mechanisms; Workshop Client owns embed/account
and Tavern-control integration. Workshop features may consume its narrow entries;
its controls receive feature state/actions explicitly and never own a second
Previewer/Registry session. App layouts only configure and mount these entries.

Shared external-auth message validation, capability binding and bridge lifecycle
belong to Auth's browser entries. Concrete host discovery/navigation belongs to
the host adapter and is supplied explicitly. Embed owns the shared iframe message
and theme protocols; Modal owns their observation, status presentation and
lifecycle bridges, so a protocol value never brings React or host mounting code. The shared backdrop
press/dismiss recognizer is used by both the frame and Wiki route backdrop; page
close/history policy remains in Wiki. Feature packages reuse these owners without importing App `platform` modules or pulling
the Tavern installation runtime into unrelated Widgets. Distinct iframe lifecycle
and failure semantics remain with their capability owners.

Host locale detection belongs to I18N's browser entries. Each Widget package owns
its own message resources; Scripts keeps no shared message catalog. Neutral
host-embedding mechanisms belong to Embed's host entries: embed capability
detection, random identifiers, predicate-based parent-window lookup and the
SillyTavern `#chat` page predicate, window-module injection and iframe permission
lists. They carry no business policy, so Widget packages use them without
depending on Tavern Runtime; Applause, in Wiki's dependency closure, must not.
Widgets that do work with Tavern hosts use Runtime's host-operations entry, never
its installation runtime. The entry declares an entry closure, so
`validate:module-boundaries` rejects any value import that leaves its kernel or
reaches a schema library. ESLint reserves host globals, SillyTavern context and
Tavern Helper access, and, in Tavern script code, SillyTavern `/api` paths to that
kernel.

Shared Tavern message/event identities belong to Domain. Host state, dispatch,
installation and persistence belong to Tavern Runtime. Creator and Widget
consumers do not maintain a second authoritative Host entry index.

Each schema, state and business rule has one owner. Public URLs, protocols,
persisted values, signing semantics, historical readers and independent delivery
lifecycles retain the constraints in [schema evolution](./schema-evolution.md).
Package ownership does not change those contracts or CDN publication authority.
