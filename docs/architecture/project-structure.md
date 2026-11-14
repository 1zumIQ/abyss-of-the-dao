# Monorepo, Multi-Zone, and Module Boundaries

Status: current delivery architecture and implementation inventory. This document owns repository and delivery boundaries. The accepted ownership principles and remaining target capabilities are defined in [capability package boundaries](./capability-package-boundaries.md). Checked-in workspace, package-export, route, Turbo, Wrangler, and deployment configuration owns the exact command and resource inventory. The [monorepo ADR](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md) records the original migration; later accepted decisions amend its historical platform assumptions.

Workshop shipped on 2026-08-30. Production migrations, Registry/R2 artifacts, public APIs, browser/Tavern durable values, and Workshop/Scripts protocols are shipped compatibility surfaces. Follow [schema evolution](./schema-evolution.md) and the [post-launch compatibility decision](../decisions/2026-08-30-workshop-post-launch-compatibility.md). Earlier pre-launch rebaseline exceptions do not authorize new changes.

## 1. Architecture principles

- One pnpm lockfile covers `apps/*`, `packages/*`, and `tooling/*`.
- Apps are independent delivery units and may completely own their dedicated pages and features, alongside framework registration, runtime/provider bindings, deployment configuration and delivery tooling. Components, state, queries, styles and tests stay cohesive. Tooling is never deployed.
- Packages own shared capabilities or boundaries with clear dependency, runtime, verification or maintenance benefits; consumer count is not the sole criterion. Keep implementation and behavior tests together with explicit runtime entries and acyclic dependencies. Page-local App code stays near its route; features used across routes live in `src/features`; cross-feature code follows its actual responsibility. Do not mechanically package pages or directories, impose a uniform layering scheme, or retain replaced implementations and forwarding entries.
- Cross-workspace imports use explicit `@daoyuan/*` exports. Apps never import another app's source; packages never depend on apps. Broad root barrels and filesystem deep imports are prohibited.
- Pure domain, contract, route, and protocol entries remain independent of React, Next.js, app source, and data implementations. A capability package may also contain explicitly separated UI or server entries; their complete import closures must respect the declared runtime. Business UI follows its owning capability; generic primitives belong to `packages/ui`.
- Data adapters and generators depend on domain definitions, never the reverse. Data depends on Content; Card Data depends on Content, Domain, Rules and Data. Content, Domain and Rules never depend on generated artifacts or data adapters, and Data depends on neither Domain nor Rules.
- Scripts owns configured Widget entrypoints, artifact assembly, and CDN release tooling. Capability packages own the Tavern runtime, Term Widget, character creator and Applause Widget; Term contracts remain in Content; target ownership is defined in the capability-package specification.
- Wiki alone exposes Auth issuer endpoints. Auth owns issuance/session/verification implementations; Workshop Governance owns profiles/RBAC/penalties, Registry owns download capability policy, and resource owners enforce their limits. Apps configure the deployed authorities without retaining the business implementations.
- Configuration and graph validation enforce route, task, environment, runtime, and publication ownership.

The [capability-package decision](../decisions/2026-10-24-capability-packages-and-domain-consolidation.md) replaces the former two-app admission requirement. The [capability-package specification](./capability-package-boundaries.md) owns the accepted target responsibilities and dependency constraints. The inventories below describe existing code. A listed package can still be partial; [directory ownership and completion](./capability-package-boundaries.md#directory-ownership-and-completion) defines the target and the conditions for completing an ownership change. New target workspace names are not claimed to exist here.

## 2. Behavioral contracts

Preserve page URLs, route parameters, metadata, static generation, cache semantics, parallel/intercepted navigation, APIs, Auth/session behavior, attestation, Redis keyspace/TTL/Lua/atomic operations, generated data and ordering, public registries, Widget filenames/CDN paths/global APIs/elements/attributes/events/parts/messages, DOM semantics, CSS/BEM contracts, focus/gestures/responsiveness, environment meanings, public pnpm commands, and release ordering unless the requested change explicitly alters them.

Internal workspace locations, import paths, module/chunk identities, build hashes, and tooling locations may change within their owning boundaries. Product interface language follows a saved preference or the browser's supported language preference (`en`/`zh`), with English as the fallback and source language. Domain content and frozen historical compatibility bytes retain their original identities.

## 3. Repository layout

```text
apps/        wiki, workshop, scripts, check-ip, notification-worker
packages/    agent-runtime, applause, assets, auth, blob, cache, card-data,
             character-creator, cloudflare-waf, config, content, crypto, data, database,
             domain, editor, http, i18n, ip-badge, modal, monitoring, notifications,
             previewer, publication, publishing, redis, registry, review, rule-engine,
             rules, schema, script-review, search, sharing, tavern-runtime, terms-widget,
             ui, validation, webmcp, wiki-authoring, wiki-observability, workshop-client,
             workshop-governance, workshop-observability
tooling/     app-manifest, build-analysis, cli, daoyuan-ops-cli, dev, response-store, verification, workers-builds; codex contains non-workspace worktree setup scripts (Codex and Claude); turbo-cache holds the remote cache Worker's deployment overrides
e2e/         non-deployed browser acceptance, android, auth, cross-zone, fixtures
artifacts/   ignored local build artifacts
assets/ docs/ patches/ third-party/
```

The root package schedules public commands and declares no internal workspace dependency. Browser acceptance and engineering tooling stay in their own workspaces so unrelated application tasks do not share a root dependency hash.

## 4. Apps

### 4.1 Wiki

`apps/wiki` delivers the default zone, global `/api/auth/**` and `/api/v1/**`,
and Catalog/embed/share/Markdown/sitemap/robots/llms pages and routes. Wiki retains
exclusive configured Auth issuer/Cookie endpoints; Auth owns their complete
implementation. Wiki owns its dedicated browsing and preference features.
Gallery, Lore, Rankings, Preferences and Modal navigation/views live in
`src/features/{gallery,lore,rankings,preferences,modal}`. Fortune data, contracts
and route helpers used by its page and API belong to `src/features/fortune`;
Fortune page UI and Changelog implementation stay near their routes. Standalone
character-page views, portrait controls and page assembly likewise stay near their route.
The character-detail projection shared by standalone and share-modal delivery
lives in `shared/catalog/character-detail-projection`.
Components, state, queries, styles and tests remain cohesive without a uniform
client/server/domain hierarchy or forwarding layer. The former `catalog-*` and
`wiki-ui` packages are removed.

`src/shared` remains the home for actual cross-feature responsibilities. Its
subdirectories have specific duties; feature-exclusive code belongs with that
feature even when a shared component calls it or an App layout mounts it.

| Wiki shared directory | Common responsibility |
| --- | --- |
| `catalog` | Content reads, the standalone/share character-detail projection and deployment asset-origin projection; immutable resource HTTP/SWR acquisition; canonical byte/revision responses and common budget/identity validation. Fortune and Modal codecs, data projections and feature diagnostics remain with their features. |
| `search` | Wiki search HTTP delivery, provider integration and hooks, controls, query/location state and highlighting across browsing features. Search algorithms, formats, integrity, cache and fallback remain in `@daoyuan/search`. |
| `character` | Character presentation used across Gallery, details, Modal, Rankings and Changelog, including portrait source/image handoff helpers. Page-exclusive portrait controls stay with the standalone character page. |
| `shell` | Cross-feature loading/result states, main-navigation links, grid measurements, hydration and common control styles. Modal-only actions remain in `features/modal`. |
| `terms` | Wiki term-aware Markdown with search highlighting and intent-prefetched links across detail, Lore and Modal views. |
| `routing` | Public Wiki route typing over the framework's internal localized routes. |
| `assets` | Shared TypeScript declarations for image and font imports used by Wiki features. |
| `styles` | Wiki document frame, layout, topbar and Tailwind/style assembly. |
| `testing` | Image and inline-asset fixtures used across Wiki tests. |

These directories expose concrete leaves without a shared root barrel or an
additional application-wide service layer.

Applause's HTTP handlers and the Wiki embed client are in `@daoyuan/applause`
(`/server/http`, `/embed`); the rankings boards, their presentation and views are in
`src/features/rankings`. `platform/applause` composes the Applause runtime
(environment config, request identity, Redis, the ranking cache provider, DPoP and
session authentication), binds the handlers to Wiki's failure log, trusted origins
and CDN headers, resolves boards over that runtime and the catalog, and runs the
weekly cron revalidation. Sharing owns share landing and OG behavior; Publishing owns
reading/discovery representations and agent knowledge. XML sitemap construction
remains in the App route as page-specific public route inventory.
Wiki retains configured route, origin, font, image and cache bindings. Redis owns
execution mechanisms, capability repositories own keys/retry/decoding policy, and
Wiki selects credentials/instances. The root `pnpm test:redis:provider` command
uses Wiki's environment loader and runs each suite in its owning package:
Auth, Redis, Applause and Sharing.

Wiki request mechanisms (bounded and strict JSON bodies, origin parsing and
browser-write attestation) are in `@daoyuan/http`; `platform/http/server` keeps
only Wiki's configured request-origin and trusted-origin policy. Wiki failure
logging/classification, request failure records, the consented browser failure
channel, route failure reporting and the Sentry event sanitizer remain in
`@daoyuan/wiki-observability`. `instrumentation.ts` adapts Next request/context
facts to the package reporter; the Worker uses Monitoring's response lifecycle
directly. `platform/observability/browser-reporting` reads configured availability
and `browser-sentry` binds the lazy Sentry SDK. Workshop likewise keeps environment
selection and browser-reporting availability in its App; its observability package
retains failure contracts, sanitization, classification and reporting behavior.

`apps/notification-worker` serves `/api/notifications*` on the main origin and registers
the SQLite Durable Objects and administration entrypoint implemented by
`@daoyuan/notifications/worker`. Wiki and Workshop topbars connect over WebSockets, and
Workshop administration uses a service binding. Wiki declares tombstones for the
retired Actors. See [site notifications and polls](./site-notifications-and-polls.md).
A source migration does not establish deployment status.

Wiki owns its client-data providers and SWR transport, resource URLs and HTTP
responses, image-origin projection, Modal asset projections and generated manifest.
Content revisions remain cache keys. Content owns game models and version/admission
constraints; Data owns source/artifact reads and projects game records into search
fields. Search owns format, matching, ranking, index build/restoration, byte and
entity-set integrity checks, provider cache and fallback. Search does not import
Content, Data or App source. Content/Data integration retains registered-version
and entity/index membership validation on generation and consumption.

The configured `#wiki/provider/catalog-search` binding selects Node data loading
or Cloudflare private ASSETS. Wiki binds resource acquisition; the shared Search
implementation verifies and executes it. Publishing maps search hits into knowledge
responses, stable cursors and public links. The
`/api/v1/catalog/agent/search` route retains V2 pagination and canonical Markdown
URLs. Workshop consumes that public API without a second index, proxy or renderer.

The `(route-modal)` group keeps the parallel slot for Gallery, Rankings, Changelog
and Share; the root layout has no named modal slot. Gallery, Rankings and Changelog
use the shared `/modal/{targetVersion}/**` transport while showing canonical detail
URLs. Canonical `(.)` routes remain available for native intercepted navigation.
`src/features/modal` owns Wiki modal state, source mapping, content composition,
portrait prefetch and background/history behavior. `@daoyuan/modal` owns shared
frame/media/portrait/cover mechanics, focus/scroll/close lifecycle and iframe
protocol/bridge; its protocol entry remains React-free. Wiki and Workshop keep
concrete routes, data, authorization and page actions; Terms Widget keeps scanning
and host mounting. UI remains neutral, and Wiki binds router/cache resources and
the configured image adapter (`platform/image/client`).

Cloudflare main-site CN restrictions include Workshop paths at the same ingress. See [geo redirect](../compose/spec/wiki-main-site-geo-redirect.md), [modal routing](../decisions/2026-08-06-gallery-canonical-intercepted-modal-routes.md), and [Wiki runtime](./wiki-cloudflare-runtime.md).

`src/app` contains framework routes and cohesive page-local implementation. Cross-route Wiki features live in `src/features`; platform bindings remain configuration and runtime integration. `DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel|cloudflare` strictly selects one build/runtime family; a missing or invalid selection fails the build. Vercel generates `.next`, Next/image, Vercel analytics and Multi-Zone rewrites. Cloudflare generates vinext `dist`, Cloudflare assets/cache/analytics and the Images binding. Both adapters must not enter one runtime bundle.

Wiki keeps its default Worker entry uncached so access control and routing execute on every request. The generated `ResponseStoreBinding` and public immutable-image `WikiImageBinding` entries enable Workers Cache; the image entry reuses canonical URL validation and transformation. [Wiki runtime](./wiki-cloudflare-runtime.md#61-image-delivery) owns the image-cache contract and verification.

### 4.2 Workshop

`apps/workshop` owns `/workshop`, `/workshop/**`, `/workshop/api/**`, and `/workshop-static/**`, using `assetPrefix=/workshop-static`. The zone admits requests only when `DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"`, before authentication, route execution, or provider I/O; otherwise direct origin also returns 404.

Workshop builds only for Cloudflare, using vinext/Vite and Cloudflare Workflows. `DAOYUAN_WORKSHOP_PLATFORM_PROVIDER` stays an explicit build selection that accepts only `cloudflare`; the Vercel target and its Workflow DevKit path are [retired](../decisions/2026-10-20-retire-workshop-vercel-target.md). Cloudflare preparation still deletes a stale generated `/.well-known/workflow/**` tree left by older Vercel builds and registers no WDK handlers. Disabled local verification may use an empty trust root only when the zone is disabled and both Registry trust-root and public Blob inputs are absent. Enabled builds fail for missing, invalid, or mismatched inputs.

Deployment CLI arguments explicitly select provider and `preview|production`; ordinary builds read no platform token, publish nothing, and run no Neon migrations. Root `workshop:deploy:{prepare,publish,check}:cloudflare:<target>` and `workshop:deploy:cloudflare:<target>` own orchestration. [Workshop runtime](./workshop-cloudflare-runtime.md) owns its lifecycle and secret boundaries.

Production Workshop uses the existing managed RDS PostgreSQL 17 instance through its stable, cache-disabled Production Hyperdrive binding. Preview and local development retain Neon. Production operator commands use the explicit `workshop_owner` connection; the Worker uses `workshop_runtime` with verified TLS and mTLS. The [Production PostgreSQL migration record](./workshop-postgres-supabase-migration-spec.md) owns the 2026-10-22 transfer/cutover evidence and remaining native recovery limitations. The 2026-10-31 [release runbook](https://github.com/1zumIQ/abyss-of-the-dao/issues/393) records RDS as the Production maintenance target; verify the actual target and journal before operations. Business migration history and existing Auth, R2, Redis, and Workflow contracts are preserved.

`DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` is an explicit environment-specific canonical HTTPS origin without path/query/fragment/trailing slash. Runtime cannot infer it from a token, Store ID, or object URL. Pure URL/pathname identity is package-owned; current App adapters must reuse that owner without granting storage I/O to Domain. Configured Blob origins and credentials remain App inputs.

Exact entry embeds at `/workshop/embed/packages/[packageId]/releases/[version]/entries/[entryId]` use the separate `(embed)` group and read-only `modal-entry` composition. They pin and verify Index, exact ReleaseDocument, and a single entity before encoding ModalAsset v4. Their complete static closure excludes writes/CAS, Publication, Draft, executable Validation, Worker/WASM, Tavern apply, and database mutation. Shared path builders live in `@daoyuan/domain/entry-index`.

Wiki owns OAuth and Cookie issuance; Workshop verifies principals locally. Primary `__Host-` Cookies never become cross-subdomain Cookies for debugging. Production direct-origin mutation fails closed. The explicit Development/Preview exception accepts same-origin mutation and manually injected environment-valid Cookies; read-only `/workshop/api/auth/session` exists only there and grants no page/data/mutation access. Its introspection alone bypasses the access flag; zone, identity, penalties, RBAC, and capability checks remain.

Administration documents require primary Cookie and send one CSP with `frame-ancestors 'none'` plus `X-Frame-Options: DENY`. Main-site routing preserves those headers. Embed management links open an isolated top-level page with `noopener noreferrer`; embed Cookie is never promoted by messages, URL grants, copying, or relay. Missing primary identity uses constrained Wiki login and exact `returnTo`.

Consumer configuration preview is browser-owned and anonymous. Cards, LocalSnapshot, actual SourceBinding values, body text, and proposals never enter APIs, server logs, or durable storage. One tab pins signed Registry Index, lazily loads ReleaseDocuments, and shares one Worker/session across directory/detail/preview/configuration. SSR may read its own current generation; it does not bind the browser by lease, URL, Cookie, or server session. [Local preview](./workshop-local-configuration-preview.md) owns these contracts.

Private `.dymod` delivery belongs to Registry: current authority, capability Envelope, subject limiter, counts, private-object facts, and signer. The canonical first hop returns a short-lived capability with 200; the browser independently reads Blob without Cookie/Auth/DPoP headers. Exact method rules, `50/10s` edge cost limits, environment-isolated emergency controls, dry-run/sync/readback tooling belong to Workshop.

Capability extraction status:

- Previewer is complete. `@daoyuan/previewer` contains the preview models, view
  model, Worker runtime/protocols, graph/inspector/diff UI and Rust/WASM at
  `packages/previewer/solver` and `packages/previewer/generated/resolver`, and the
  Workshop preview session, panel, Tavern client and Worker entry seam
  (`/workshop/*`) with their behavior suites. Workshop keeps the
  `WorkshopPreviewProvider` composition of browser auth, pinned Registry bytes,
  exact-resource reads and Registry failure presentation, the Registry action-slot
  bridge and the configured Worker snapshot acceptor. Previewer does not depend
  on Registry implementations or React contexts. Workshop also keeps the browser
  observability reporting suites and the compiled character-creator signed-artifact
  and Tavern-projection integration test that composes Scripts' CLI. Native
  controller install/restore/CAS browser acceptance belongs to Tavern Runtime. Domain owns TS solving semantics and shared semantic
  vectors exercised by both the TS solver and Previewer's real adapter/WASM path.
- Database is complete for the Workshop PostgreSQL lineage. `@daoyuan/database`
  owns the schema and constraints (`/workshop/schema`), the immutable migration
  history in `packages/database/migrations/workshop`, the contract and configuration
  error, the operation-scoped executor, transaction and PostgreSQL error mechanisms
  (`/workshop/contract`, `/workshop/server`), drizzle-kit generation and
  `db:check`, the migration contract, safe runner, local PGlite/PG17 lineage
  verification and the PGlite test harness. It also owns the shared cleanup
  outbox (`/workshop/cleanup-outbox`): topic messages, in-transaction scheduling,
  send-before-delete handoff (`/publisher`) and bounded reconciliation
  (`/reconciliation`). The request-side publisher does not import reconciliation.
  Workshop binds the database, Queue, request lifecycle and failure reporting in
  `platform/cleanup`. Workshop keeps the selected
  connection binding (`platform/database` over the Hyperdrive or Node session
  factory) and the credentialed operator libraries in `tooling/database`, which
  `daoyuan db migrate|preflight|verify-remote` call through the `database`
  provision Workshop's `daoyuan.config.ts` declares.
- `.dymod` artifact operations are complete outside the App: Domain's server
  `/dymod/compiler`, `/dymod/archive` and `/dymod/signing` entries own compilation,
  signed-output closure, the deterministic container and Ed25519 signing over
  supplied keys; Rules' `/dymod-archive` owns closure, the hostile-input verified
  read and the verified build, with their behavior tests. Workshop keeps only the
  configured key binding in `platform/dymod-keys` (trust domain, public key registry,
  signing keyring and key independence); the append-only published-key preflight
  moves with Registry.
- Workshop Client is complete. `@daoyuan/workshop-client` owns the scoped SWR
  data plane (`/data`), the browser JSON response contract (`/server/browser-json`),
  browser session history and timers, the typed public-page route builder
  (`/navigation`), Workshop auth/embed coordination, the shell frame, header, mobile
  shell, account/error/confirmation views, the mutation command state and client
  request IDs that feature forms share, and Tavern controls (`/shell/*`). The shell
  renders an injected navigation model and search, notification and menu slots; the
  App's `(site)/_components` composition derives the navigation from Workshop's
  routes and binds Registry's directory search and the Notifications center. Feature
  query keys and invalidations live with their features.
- Governance is complete. `@daoyuan/workshop-governance` owns identity and
  profiles, RBAC and request identity (`/identity/*`), the production access policy
  and gate views (`/access/*`), package and release moderation (`/moderation/*`)
  and administration views, routes, card-manifest and cleanup administration
  (`/administration/*`). Moderation writes through its own Registry availability
  port and cleanup administration receives the Assets private-image transition,
  the Publication failure decoder and Script Review's report cleanup overdue and
  lock reads, so Governance stays below the capabilities it manages. Cleanup's scheduled lane orchestration and overdue-resource evidence
  also belong to Governance; Workshop supplies Outbox reconciliation and the
  Registry wakeup. Workshop composes those operations (`api/admin/**/_lib`), binds the
  access flag provider and keeps the proxy route classification in
  `platform/access`. Integration suites that exercise Registry, Assets or Publication together
  remain in the App to verify their configured composition.
- Assets is complete. `@daoyuan/assets/server/*` owns upload, attachment,
  normalization, preview and maintenance operations with their repositories and
  the private-image GC transition, and runs the image-normalizer resource check
  (`verify:image-normalizer-resources`). `@daoyuan/blob` owns Workshop's object
  storage layout and server-owned pathnames (Registry objects take theirs
  from Domain's Registry contract), Blob ports, bounded and ETag-checked
  reads, provider errors, the R2 presigner and R2 configuration validation.
  Workshop keeps the R2 binding adapters, which use the Workers runtime types,
  with its Cloudflare providers. Shared image input, signature, dimension and
  compute-budget admission lives in Assets; Cloudflare Images and Sharp retain
  separate execution adapters. Assets owns its maintenance repository suite over
  Database fixtures. Tests of Authoring/Assets transactions and lock ordering
  remain in the App without adding a reverse Assets-to-Editor dependency.
- Validation is complete. `@daoyuan/validation` owns the run contracts and author
  transport (`/domain`), snapshot admission, execution, recovery, run reads and
  submission projection with their repositories (`/server/*`), trusted package
  catalog acquisition (`/resolution/server`), the Workflow step operations
  (`/workflow/*`). It reads Draft
  content through an injected reader and names its catalog cache slot through the
  database provider. Workshop starts the existing Workflow for a committed
  run using its stable business ID. Integration suites that exercise Authoring
  or Review together with Validation remain in the App.
- Publication owns the approval-to-release lifecycle (`/domain/*`), the
  publication and cleanup repositories, guarded asset and artifact writes,
  administration reads, manual retry, terminal reconciliation and the Registry
  business port (`/server/*`). Its Workflow builds and hands a committed
  request to Registry: the orchestration (`/workflow/orchestration`) names each
  step and the operation it runs, and `/workflow/operations` holds those
  operations and the step retry policy. Workshop's `platform/publication` binds
  the database, Blob, Images and signing keys, and `platform/providers/cloudflare`
  binds the steps to the Workflow step, the loopback step entrypoint and the
  Registry Queue; Registry Queue owns the pointer switch and finalization.
  Integration suites that exercise Publication alongside other capabilities
  remain in `platform/publication`.
- Registry is complete. `@daoyuan/registry` owns its wire-adjacent contracts and
  browsing/release presentation, including package-tag and opening-field labels
  (`/domain/*`), the verified consumer client and session (`/client/*`), the
  materialized reads, private-download policy, download rankings, history adoption,
  snapshot publication, signing coordination, metadata reconciliation, the
  Registry Queue consumer (`/server/publication/metadata-queue-consumer`) and the
  governance producer (`/server/*`), and the directory, package, publisher and
  release views (`/ui/*`, `/messages`, `/action-slots`). Its materialized runtime
  receives the resolved trust root, content origin, fetch and current-pointer
  store; its key-id reader receives the database executor. Workshop resolves the
  configured origin and keys and holds the runtime singletons and request caches in
  `platform/registry`, which also binds the metadata Queue, CDN purge, publication
  runtime, preview access and the entry-preview, opening-directory and public-cache
  HTTP adapters; `platform/providers/cloudflare` routes its environment's Registry
  Queue to the consumer. Package views render images through the
  `@daoyuan/ui/image/client` adapter context that the Workshop root layout binds.
  Registry also owns its readiness verification (`/server/readiness`,
  `/server/readiness/downloads`); `platform/monitoring` binds the configured
  database, Blob, Redis, signer and trust inputs behind `api/readyz/*`.
- Review is complete. `@daoyuan/review` owns the review contracts and feedback
  (`/domain/*`), the review diff and content-diff baseline reads
  (`/content-diff/*`), the queue and submission reads, asset previews, the atomic
  decision and publication admission and reviewer publication reads
  (`/server/*`), and the queue, submission, decision and publication views with
  their route builders (`/ui/*`). The decision step receives the validation
  catalog, the publication plan selection, an advisory analysis participant
  (`/server/decision-participant`) and the committed Workflow starter, and the
  submission view offers an analysis slot after its entries;
  publication reads receive Publication's administration reads. Workshop composes
  them in `platform/review` over its database cache namespace and Publication
  bindings.
- Script Review is in progress. `@daoyuan/script-review` owns the analysis
  attempt and formal report contracts (`/domain/*`), the attempt repositories,
  private report storage, attempt admission and terminal reconciliation
  (`/server/*`), and the analysis Workflow core with its stage
  interfaces, the JS-X-Ray and webcrack stages and their Sandbox runner
  protocol, the classification stage and its Decisions contract, and the Agent
  review stage with its safety frame, tool allow-list and answer schema
  (`/workflow/*`); the Agent settings policy, the review SDK manifest and
  contract and the report view model are in `/domain/*`, and the client
  report panel is `/ui/ReportPanel`. The review page's analysis view
  (`/domain/analysis-view`, `/server/analysis-read`), the decision's analysis
  record (`/domain/decision-evidence`, `/server/decision-participant`), the
  administrator retry (`/domain/transport`, `/server/retry`) and the client
  analysis section with its data hook (`/ui/AnalysisSection`,
  `/ui/data/hooks`) integrate it with Review. Report cleanup
  (`/server/report-cleanup-participant`, `/server/report-cleanup`,
  `/server/drizzle-report-cleanup-persistence`) receives the report descriptors
  Editor's unpublished package deletion hands off through its neutral port
  (`@daoyuan/editor/authoring/server/package-deletion-participant`) and deletes
  those objects. Its private `src/sandbox` runner is the Node
  program the Sandbox image runs, and `/testing/script-fixtures` and
  `/testing/report-fixtures` are the script corpus and formal reports that unit
  tests share. The attempt Agent (`/agent`, on Agent Runtime's attempt
  Agent base), its AI Gateway classifier (`/agent/classifier`) and the analysis
  wiring the Workflow calls (`/agent/analysis`) hold the Agent's tools, answer
  checks, classifier calls and stage composition. Workshop binds admission
  after each committed submission and the analysis's database and private
  bucket in `platform/script-review`, and configures the attempt Agent's class
  (bindings, model access, telemetry name, failure reporting), the analysis
  Workflow, Sandbox Durable Object, Agent settings Durable Object, model
  providers and the AI binding and gateway in `platform/providers/cloudflare`;
  image tooling stages the tested runner
  alongside the pinned Docker inputs from `apps/workshop/containers/script-review`, and
  `apps/workshop/tooling/script-review` publishes the review SDK.
  Workshop binds the decision participant in `platform/review`, the analysis
  view, retry, package deletion participant and report cleanup runtime in
  `platform/script-review`, serves the view and retry under
  `api/review/submissions/[submissionId]/script-review`, mounts the section
  through the review page's `ReviewSubmissionWithAnalysis` wrapper while the
  `workshop-script-review` Flagship key is on (`platform/access/script-review`),
  consumes the report cleanup Queue in `platform/providers/cloudflare`, and
  `apps/workshop/tooling/storage` keeps the optional-artifact lifecycle rule.
- Editor is complete. `@daoyuan/editor` owns, besides the draft change model and
  reusable editor components, the authoring read models and contracts
  (`/authoring/domain`), the authoring queries, commands, Submission admission
  and repositories (`/authoring/server/*`, including the section command and
  read tables Workshop's Draft routes bind), the Draft storage and slice
  repositories (`/drafts/*`) and the dashboard, create and editor workbench views
  (`/authoring/ui/*`). Editor queries receive the validation catalog that
  Workshop binds once in `platform/validation/catalog`; workbench images render
  through the UI image adapter context.
- Notification management is complete in `@daoyuan/notifications/administration/*`;
  Workshop binds its route adapter and supplies the page host (administration
  frame, sign-in, failure presentation, session and reporting).
- Workshop has no `modules/*` directory: every business capability lives in its
  package, and `src/platform` holds only configured bindings.

Normal builds consume committed WASM and generated resolver-profile metadata without installing Rust. The Rust kernel is the profile authority; bindgen emits the pure metadata entry used by TypeScript schemas, and WASM parity tests cover the shared limits. Package migration
preserves SQL fencing, atomic admission, public Registry authority, database lineage,
server/browser separation and all [shipped contracts](./schema-evolution.md).

### 4.3 Scripts

`apps/scripts` owns `/scripts/**`, `/scripts/api/**`, `/scripts-static/**`, `assetPrefix=/scripts-static`, configured build entrypoints (`src/entrypoints`, which bind build-time origins, release and build identity), esbuild/Vite assembly, fixture delivery and composed-artifact/performance checks, and R2/CDN release/promotion/purge. `@daoyuan/tavern-runtime` owns the Tavern host/controller, bootstrap and the public `DaoyuanWorkshopAPI` (`open`, `getEntry`, `getImages`); `@daoyuan/terms-widget` owns the Term Widget; `@daoyuan/character-creator` owns the Vue character creator; `@daoyuan/applause/widget` owns the Applause Widget elements, gestures and embed lifecycle. Character Creator's behavior E2E lives in `packages/character-creator/e2e`; Tavern Runtime's native install/restore E2E lives in `packages/tavern-runtime/e2e`. These suites consume built artifacts and isolated fixture manifests, without importing App build or fixture code. Scripts retains the build CLI, fixture startup/seeding and the Character Creator authentication-return composition suite, which verifies Auth, the Workshop consumer bridge and the compiled artifact together. Each package owns its own message catalog. Host locale detection belongs to `@daoyuan/i18n/browser`, neutral host-embedding mechanisms to `@daoyuan/ui/embed/*`, the host-theme observer to `@daoyuan/modal/embed/protocol/host-theme`, and the constrained external Auth host bridge to `@daoyuan/auth/external-auth-host`.

`DAOYUAN_SCRIPTS_ZONE_ENABLED` must equal `true`; disabled business/static/function paths return 404. Enabled fixture assets are anonymous, read-only, no-store, and noindex. Builds/deployments never publish CDN assets.

Immutable `/scripts/{channel}/releases/{releaseId}/**` uses one-year immutable cache. Mutable `/latest/**` requires browser revalidation and allows at most one day at the edge. Repository-managed Cache Rules make all file types, including JSON, eligible and respect origin TTL. Publish must purge channel latest after writes, then verify public query-free bytes, Content-Type, and Cache-Control; failure means release failure.

Preview diagnostics are a loader variant using the same runtime. Terms Widget owns the Preview loader run through `@daoyuan/terms-widget/loader/preview-diagnostics`, including display-window selection, diagnostics mounting, concurrent-run coalescing, retry and failure settlement. The Scripts entrypoint only binds its window and runtime/index delivery URLs. Both readable/minified Preview loaders contain its marker; prod loaders exclude diagnostics. Build and pre-write publish checks enforce this. Diagnostics remain local to the host document and never upload chat bodies.

The [compatibility matrix](./compatibility.md) records browser requirements, host restrictions and verification limits. Shared embed capability primitives report engine facts; each script owns requirements and failure behavior. Diagnostics cannot become authorization or compatibility evidence.

Term Widget merges accepted Workshop entry revision into its existing Wiki matcher/registry/popover. Same API identity/revision is a no-op; absent, invalid, rejected-origin, failed, stale, or uninstalled API removes only Workshop records. Literal primary keys/display names participate; secondary keys, bodies, and Regex do not. There is no second widget, renderer, poller, or subscription API.

Fixture deployments materialize prod and preview assets, but only the channel matching `VERCEL_ENV` embeds its own `.dymod` trust-root registry. The other channel has an empty root. Explicit release builds only its selected channel and resolves environment, Scripts `.env.{channel}.local`, then Workshop `.env.cloudflare.{channel}`; missing registry fails before build. Optional Sentry is a manifest asset loaded only with current user consent; absence of a DSN leaves local diagnostics. [Schema evolution](./schema-evolution.md) governs all cross-release readers.

### 4.4 Check IP

`apps/check-ip` is independent and outside Multi-Zone rewrites. `@daoyuan/ip-badge/server` owns the complete badge capability: request interpretation, address normalization, SVG construction, failure diagnostics and their behavior tests. The App keeps only the root route that delivers it, the Worker entry and deployment configuration, with a route delivery test. `https://check-ip.mayuworld.com/` renders a request-specific Shields SVG for observed exit IP/country. `ipaddr.js` validates IPs and `badge-maker` generates SVG. Platform adapters trust Vercel geolocation headers or marked Cloudflare requests (`CF-Connecting-IP`, `CF-Connecting-IPv6`, `CF-IPCountry`). This self-diagnostic result is never an authorization/rate-limit/audit fact; no Cookie, persistence, external IP database, or app-source imports are involved. Success/failure are displayable SVG with no-store, noindex, cross-origin image embedding, and nosniff.

Production is Cloudflare Worker `daoyuan-check-ip`; the historical Vercel project holds no production domain. There is no Preview Worker. `daoyuan deploy check --target production --worker check-ip` is the dry run; write deployment needs explicit authorization.

### 4.5 App Router and route shells

Server pages/layouts parse params, invoke their App-owned or package-owned feature operations, and translate outcomes into framework responses or not-found handling. Dedicated page queries and views may remain together in the App; shared-capability policy stays with its package owner. Exact interactive leaves declare `"use client"`; serializable DTOs and `children`/slots cross that boundary. Mount a package read/provider in a persistent layout only when every child needs that lifetime.

App layout assembly binds pathname/navigation/links and mounts feature views and state providers from their owners. Wiki preferences and navigation history live with its App features; Auth retains its shared implementation. Layout placement determines the mounted lifetime without transferring state ownership. Workshop Client supplies feature-independent infrastructure/controls and receives feature children/actions rather than importing feature implementations; page-specific editors, graphs, Worker/WASM, Markdown runtime, or other heavy capabilities must not enter unrelated root closures.

Routes import concrete behavior owners directly. A leaf is an import boundary, not a required service/runtime/factory layer. Complete non-type static import closure determines compliance. Ordinary reads exclude unrelated execution/build, Registry mutation, native normalization, maintenance, Tavern control, editor, and Worker/WASM. Share primitives, not duplicate behavior implementations or narrow-named broad barrels. Register exact public entries at genuine strict or runtime boundaries in the owning workspace's `module-boundaries.ts`, then run full graph validation. Same-App features, shared modules and their tests may import concrete local leaves without public-entry barrels or per-feature edge registrations. This allowance does not cross an App boundary: package-to-App and cross-App imports, including type-only imports, remain forbidden. Package exports and strict runtime entries retain their entry policy; local feature cycles and complete client closures remain checked for server-only dependencies. See [workspace-owned boundary registries](../decisions/2026-10-25-workspace-owned-boundary-registries.md).

Performance decisions distinguish warm transfer, cold/new deployment transfer, and refresh execution/hydration. Do not refactor shared root infrastructure merely to reduce cached navigation downloads. Establish graph and fresh-production-build gates for proven coupling. Vercel `.next` manifest checks reject artifacts older than source unless the caller has just built them.

## 5. Zone routes and domains

Default local ports are Wiki 3000, Workshop 3001, Scripts 3002, Check IP 3003, Notifications 3004; `DAOYUAN_DEV_PORT_OFFSET` shifts all of them. Matching listeners identify themselves with `X-Daoyuan-Zone: wiki|workshop|scripts|check-ip`; the notification Worker has no pages and sets no zone header. `/api/notifications*` on the main origin routes to it, ahead of Wiki's Custom Domain.

| Environment | Wiki origin | Workshop entry |
| --- | --- | --- |
| Preview | `https://preview.daoyuan.mayuworld.com` | same origin `/workshop` |
| Production | `https://daoyuan.mayuworld.com` | same origin `/workshop` |

Wrangler environment routes are authoritative. Workshop-specific paths dispatch to its Worker, without app-source imports or application proxy. Browser `workshopOrigin`/`appOrigin` uses the main origin without `/workshop`. Creator production builds use `--workshop-origin https://daoyuan.mayuworld.com`; the bridge is `/workshop/embed/opening-presets`. Earlier Workshop/Scripts subdomains are historical upstream topology, not current browser-entry addresses. Scripts CDN independently uses `https://cdn.daoyuan.mayuworld.com`.

`@daoyuan/content/zones` owns the zone URL space: `ZONE_PATHS` gives each zone other than the Wiki its base path and asset prefix (Workshop `/workshop` and `/workshop-static`, Scripts `/scripts` and `/scripts-static`), and `zoneOfPathname` names the zone that owns a main-origin path: one of those prefixes or a path below it. The Wiki serves every other path except `/api/notifications`, which Notifications owns in `NOTIFICATION_PATHS`; since Workshop's Worker routes (`<host>/workshop*`) claim every path that begins with `/workshop`, no Wiki route begins with it. The entry has no dependencies, so proxies import it. The Wiki Proxy, its Cloudflare zone proxy and Vite development proxy, Workshop's development asset base, the Wiki's links to the Workshop and `workshop-identity`'s paths of the Workshop pages other zones request derive from it: the package and release pages, the entry and opening-preset embeds and the embed status paths, which Character Creator, Registry, Terms Widget and Workshop itself import from there. Copies that Next or Cloudflare must read as literals are compared with it in tests: the Wiki Proxy matcher (`src/proxy.test.ts`) and Workshop rewrites (`zone-rewrites-build-config.test.ts`); Workshop's Worker routes, `assetPrefix`, image path, `_headers` rules and route-tree roots (`tooling/build/zone-paths.test.ts`); and Scripts' `assetPrefix`, Proxy matcher and route root (`zone-headers.test.ts`). Content's test type-checks i18n's `basePath` parameter against it, because i18n cannot depend on Content. Routes inside a zone, such as Workshop's pages, APIs and Proxy matcher, keep their literal paths, which typed routes and their own tests check. Auth's Workshop return-path checks restate `/workshop`, because an Auth dependency on Content would rerun Auth's dependents on every Content edit. The Registry's object pathnames below `/workshop-static/registry/v1/` are the Registry snapshot contract, not zone paths: Domain's `registry/authority` owns the object prefix, the current pointer and discovery path, and the Index and opening-directory pathnames, and Blob, the Registry clients and publisher, Workshop's access proxy and the CLI take them from there. Workshop's discovery route directory and public bucket cache rule keep literals, which `tooling/storage/registry-object-paths.test.ts` compares with it; Database's frozen check constraints restate the prefix.

Canonical/share/metadata/sitemap URLs use Wiki's user domain. Scripts has no canonical or sitemap entry. Cross-zone navigation uses ordinary anchors; same-zone routing can use app-owned Next Link. Shared UI receives a link slot/adapter without importing Next router.

Cloudflare production ingress is active. `dev-cf` is the GitHub default branch and integration trunk; its connected Wiki/Workshop Workers Builds projects update Preview. Connected Production projects use `main-cf`; merging an explicitly authorized release PR from `dev-cf` to `main-cf` triggers matching Production builds. Existing Vercel deployments remain historical and receive no formal-domain traffic. These facts do not authorize push/deploy or mutate Vercel settings.

CF Wiki's local loopback exception can compose explicitly enabled Workshop rewrites. Scripts remains Vercel-only; enabled CF Wiki optionally proxies anonymous GET/HEAD for `/scripts/**` and `/scripts-static/**` to its configured origin, otherwise 404. Neither zone enters Wiki readiness/runtime dependencies.

## 6. Shared packages

Packages may serve a single app under the capability rule above. This table records implemented ownership; target boundaries are defined in the [capability-package specification](./capability-package-boundaries.md).

| Package | Owned capability | Explicit entry examples |
| --- | --- | --- |
| schema | Unicode text boundaries, RFC 8785 canonical JSON, canonical padded Base64 and unpadded Base64URL encodings, versioned Envelope primitives and the public Discord avatar URL contract shared by Auth and Registry snapshots | `/text`, `/canonical-json`, `/base64`, `/versioned-envelope`, `/discord-avatar` |
| config | shared TypeScript/PostCSS and test primitives | `/postcss`, `/tsconfig/*`, `/testing/*` |
| ui | Radix/shadcn, cn, semantic tokens, neutral topbar/shell/account settings/legal consent/Markdown/Image/Dialog/Drawer/window virtualizer and full-site preloader primitives; neutral section headings, notices, help hints, loading indicators and refresh actions; the neutral text, Markdown and CSS code editors and Markdown view tabs; business-free host-embedding mechanisms (capability detection, random IDs, parent-window lookup, window-module injection, iframe permissions, embed frame copy/diagnostics) | per-component paths, `/cn`, `/tokens.css`, `/window-virtualizer`, `/stable-random`, `/app-entrance`, `/section-head`, `/notice`, `/help-hint`, `/text-code-editor`, `/text-code-editor/*`, `/markdown-view-tabs`, `/embed/*` |
| modal | shared detail frame, entry layout, media, portrait controls, mobile cover, focus/scroll/close lifecycle, styles and behavior tests, plus common iframe protocols and lifecycle bridges; no concrete App routes or authorization | `/frame`, `/frame/backdrop-dismiss`, `/entry`, `/media`, `/portrait-controls`, `/vertical-cover`, `/embed/protocol/*`, `/embed/ui/*`, `/styles.css`; protocol imports do not acquire React |
| i18n | supported `en`/`zh` locales, request negotiation, internal locale paths, translation/interpolation, durable browser preference and React context | `/core`, `/middleware`, `/routing`, `/browser`, `/react` |
| agent-runtime | Agent pieces shared by Script Review and Wiki summaries: the attempt Agent base both Agents extend (attempt Workflow start, turn settings, trusted files, sandbox, tool gating, release), the model adapter with stream-delta batching, the conversation runner (`runAgentConversation`) with answer correction and turn restart, model request retry, the settings policy, the Agent SDK definition, publication (commit export, manifest-last upload and compatibility checks) and published-commit reads, the workspace and sandbox contracts, and the Agents SDK shells and attempt Agent doubles that Node tests use; Workshop supplies each Agent's bindings, model access, telemetry name and failure reporting | `/attempt-agent`, `/conversation`, `/model`, `/model-retry`, `/published-sdk`, `/sandbox`, `/sdk`, `/sdk-publication`, `/settings`, `/workspace`, `/testing/agents-sdk`, `/testing/attempt-agent` |
| script-review | advisory script analysis attempt, failure and formal report contracts; server attempt admission, repositories, terminal reconciliation and private report storage; analysis Workflow core and stage interfaces; JS-X-Ray, webcrack, classification and Agent review stages, their Sandbox runner protocol and the private Node runner; the attempt Agent with its tools and answer checks, the AI Gateway classifier and the analysis wiring the Workflow calls; Agent settings policy and the review SDK manifest and contract; the report view model and client report panel; the review page's analysis view, decision analysis record and administrator retry with the client analysis section and its data hook; report cleanup of deleted unpublished packages; the shared script fixture corpus and report fixtures | `/agent`, `/agent/*`, `/domain/*`, `/server/*`, `/workflow/*`, `/ui/ReportPanel`, `/ui/AnalysisSection`, `/ui/data/hooks`, `/testing/script-fixtures`, `/testing/report-fixtures` |
| search | query/pinyin, matching/ranking, substring/Orama runtime, search document/manifest formats, index build/restoration, resource integrity, provider cache and fallback; no Content/Data/App dependency | `/provider`, `/ranking`, `/query`, `/query/pinyin`, `/orama`, `/substring`, `/contracts`, `/resource`, `/artifacts-provider`, `/build` (Node-only) |
| content | game-version authority and card identity, character/lore/fortune/terms models and permanent character identities, image and Wiki Modal asset contracts, content-specific version and entity/index admission semantics, the Wiki Dataset KV contract (key layout, catalog, manifest and entry document), the Workshop ID grammar, including the package type list, the package local name and its creation cap, and how a package ID composes, splits and names its type, and the published release-object pathnames, all shared by Workshop and Wiki; the zone URL space of the main origin and the paths of the Workshop pages other zones request | exact capability subpaths, `/character/registry`, `/wiki-dataset`, `/workshop-identity`, `/workshop-identity/release-object-pathname`, `/zones` |
| wiki-authoring | Wiki publication for the Workshop: the PostgreSQL read of current selections with derived source eligibility, the projection of Datasets, manifests and the catalog with its selection fingerprint, the ordered KV publication, key retention, entry takedown, the publication Workflow input, the one function that runs a task of it and the record of a finished run; the WikiSummaryAgent's generation lanes, source tools, summary gate, settings policy and SDK contract, and the Agent itself; Workshop binds the namespace, the Workflows and the Agent's bindings and model access | `/publication`, `/server/publication-source`, `/agent/*` |
| applause | Applause contracts and periods/rankings, runtime protocol and codecs, client store, feature UI and rank badge, the Wiki embed client, ranking snapshots and cache, Redis repository, Lua scripts and their generator, the HTTP handlers over a deployment's runtime services, failure log, trusted origins and CDN headers, and the Applause Widget | `/domain`, `/protocol`, `/application`, `/client/*`, `/ui`, `/rank-badge`, `/embed`, `/server/*`, `/server/http`, `/widget` |
| sharing | share contracts and historical codecs, normalization, link creation with collision retry, Redis storage and retention, short and direct subject/expired-share resolution over a supplied store, content reads and site titles; Wiki composes background/return navigation, feature UI and the share OG renderer | `/domain`, `/client`, `/ui`, `/server`, `/server/landing`, `/og` |
| publishing | character/lore Markdown, Markdown sitemap and `llms.txt` representations, Markdown representation paths and Accept negotiation; Wiki owns concrete route matching/rewrites; agent-knowledge response contracts/history, HTTP client validation, continuation cursors and V2 search over supplied catalog/search resources; HTTP adapter behind an injected availability check and separate WebMCP UI | `/markdown`, `/paths`, `/negotiation`, `/agent-knowledge/contracts`, `/agent-knowledge/client` (React-free), `/agent-knowledge/server`, `/agent-knowledge/ui` |
| redis | Redis REST configuration validation, Upstash client/store construction, command contracts, Lua rendering, operation deadlines, readiness probes and the provider contract harness | `/config`, `/lua`, `/server`, `/testing` |
| cache | Disposable JSON cache contracts and Cloudflare Cache API storage; capabilities retain cache keys, decoding, freshness and failure policy, and Apps bind the cache key origins | `/contracts`, `/cloudflare` |
| domain | `.dymod` models, the signed manifest wire, codec, public key registry and archive build and compiler profiles; server `.dymod` content compilation and signed-output closure, the deterministic ZIP container and raw profile, and Ed25519 manifest signing/verification over supplied keys; Registry wire contracts (snapshot descriptor/index, release documents, artifact-download capability, opening-directory identity and their decoding/verification), the opening-directory projection, Tavern host, entry-index, opening-preset and CardManifest models and protocols; Mod Content Draft/Entry/Manifest models, frozen submission content and validation snapshots, dependency solving, asset contracts, the normalized Workshop image fields, content diff, resource-reference parsing (server), Workshop Modal contract, canonical Blob object URL policy and crypto primitives | `/dymod/*` (pure raw profile: `/dymod/archive-profile`; server: `/dymod/compiler`, `/dymod/archive`, `/dymod/signing`), `/tavern/*`, `/registry/authority`, `/registry/snapshot`, `/registry/snapshot-limits`, `/registry/release-document`, `/registry/artifact-download`, `/registry/opening-directory`, `/entry-index`, `/opening/*`, `/card-manifest`, `/mod-content/*`, `/submission/*`, `/resolution/*`, `/assets/*`, `/normalized-image`, `/content-diff`, `/resource-references/*`, `/modal-asset`, `/crypto` |
| rules | checked Tavern projection and installability, Tavern apply policies, Registry/artifact transport verification, card-manifest catalog integrity, opening apply/mode policies; authoring entry rules, `.dymod` manifest semantics, validation findings/locators and the active submission ruleset (server); server `.dymod` archive closure, hostile-input verified read and the verified build that checks closure before signing and reads its output back, with shared archive test fixtures | `/tavern-projection`, `/tavern-apply`, `/transport/verifier`, `/dymod-archive`, `/testing/dymod-archive-fixtures`, `/card-manifest-integrity`, `/opening`, `/entry`, `/manifest-semantics`, `/findings/*`, `/submission/*` |
| data | original inputs including base-card source exports, deterministic content generators, committed artifacts, search-field projections and artifact generation through Search, builtin Wiki Dataset production, and read adapters: the catalog source seam with its generated implementation, and the Wiki Dataset reader over a supplied KV read store | `/server`, `/server/catalog`, `/dataset-reader`, `/wiki-datasets`, `/search`, `/testing/search-assets`, `/artifacts`, `/paths`, `/image-normalizer`, `/source-json`, `/version-definitions` |
| card-data | CardManifest data, character pools and opening data derived from Data's base-card exports, with their generators and loaders | `/manifests`, `/character-pools`, `/opening`, `/opening/build` |
| editor | content editor draft change model: entry, section and asset changes, section size limits, Tavern JSON import, blank and quick-character drafts, basic package metadata and the shared authoring command and error contracts; localized local entry checks and reusable editor components (the accessible sortable list and keyword chips) with their messages; authoring read models and contracts, server authoring queries, commands and repositories, the Draft storage and slice repositories, and the dashboard, create and editor workbench views | `/domain/*`, `/ui/local-validation`, `/ui/messages`, `/ui/components/*`, `/authoring/domain`, `/authoring/domain/*`, `/authoring/server/*`, `/authoring/ui/*`, `/drafts`, `/drafts/*` |
| publication | release publication lifecycle models and policies: publication input, attempts, build plans and builds, execution, object ledger, cleanup runs, releases, failures, visible state and the browser transport; server publication and cleanup repositories, fenced asset and artifact execution, administration reads, manual retry, terminal execution reconciliation, the Registry publication business port, and the Workflow's step sequence, step operations and retry policy, with artifact test fixtures | `/domain`, `/domain/*`, `/server`, `/server/*`, `/workflow/operations`, `/workflow/orchestration`, `/workflow/terminal-error`, `/testing/artifact-fixtures` |
| registry | Registry contracts, presentation and package-tag/opening-field labels; the verified consumer client, session and trust root; server materialized reads, private-download policy, download rankings, history adoption, snapshot publication, signing coordination, metadata reconciliation, the Registry Queue consumer and the governance producer; directory, package, publisher and release views with their messages and action slots, and modal asset test fixtures | `/domain`, `/domain/*`, `/client`, `/client/*`, `/server`, `/server/*`, `/messages`, `/action-slots`, `/ui/*`, `/ui/client/*`, `/testing/modal-asset-fixture` |
| review | review contracts and feedback, the review diff and content-diff baseline reads; server queue and submission reads, asset previews, the atomic decision and publication admission and reviewer publication reads; queue, submission, decision and publication views with their route builders | `/domain`, `/domain/*`, `/content-diff`, `/content-diff/*`, `/server/*`, `/ui/*`, `/ui/client/*`, `/ui/data/*`, `/ui/routes` |
| previewer | local configuration preview: snapshot, proposal and closure models, view model, Worker runtime and protocols, graph/inspector/diff UI and the Rust/WASM resolver with its committed artifacts; the Workshop preview session, panel, Tavern client and Worker entry seam, with the preview context test fixture | `/domain/*`, `/view-model/*`, `/worker/*`, `/ui/*`, `/resolver-profile` (pure metadata), `/resolver-wasm`, `/resolver-wasm-url`, `/workshop/client/*`, `/workshop/panel/*`, `/workshop/session/*`, `/workshop/worker/*`, `/testing/workshop-preview-context` |
| tavern-runtime | Tavern host/controller, installation, persistence, recovery, bootstrap coordination, entry-index state, the public Host API and the managed host-operations entry every script uses for host work | `/entrypoint`, `/runtime`, `/host-operations`, `/sentry` |
| terms-widget | Term Widget installation, scanning, streaming highlights, popover/embed lifecycle and installed Workshop-entry overlays | `/widget`, `/loader`, `/loader/*`, `/scan-rules` |
| character-creator | Vue character creator: preset selection, Draft state/persistence, random draws and selection, undo history, localized opening messages, startup preflight/failure presentation and creation-specific Host orchestration | `/app`, `/startup` |
| auth | browser-safe contracts/coordinator, the external-auth host bridge, the shared pseudonymous consumer-subject key, and server session/principal/DPoP verifier primitives; the Wiki issuer and consumer: runtime config schemas, session Cookies and tokens, Discord OAuth and callback pages, DPoP consumer attempts, grants and tokens, embed session grants, external embed attempts, their Redis repositories over a supplied store opener, and the Auth client and dialogs | `/contracts`, `/browser`, `/external-auth-host`, `/consumer-subject/config`, `/session/config`, `/session/server`, `/server/principal`, `/server/dpop-consumer`, `/wiki/*` |
| monitoring | neutral server health/readiness responses and Bearer semantics; browser-safe Sentry destination policy, reported-failure limits (causes, serialization depth, text length), request-lifetime facts and the readiness secret format; shared operation tracing and failure-phase diagnostics, with platform providers inside the package; health/readiness factories receive a required App-owned environment reader | `/server`, `/production-readiness-secret`, `/sentry`, `/failure-limits`, `/tracing`, `/failure-phase` |
| notifications | socket frames and the notification center; rules, voting, persistence, gateway and SQLite Durable Objects; the management HTTP adapter, page, form and client behind an injected host | `/contracts`, `/ui/notification-center`, `/notification-center.css`, `/worker`, `/administration/server`, `/administration/ui` |
| crypto | SHA-256, Ed25519 verification, JavaScript-managed Ed25519 keys and native P-256 operations, their native or fallback selection and runtime-neutral failures; no Workshop or domain policy | `/sha256`, `/ed25519`, `/ed25519-keys`, `/p256`, `/native`, `/errors`, test-only `/testing/native-subtle` |
| http | delivery-neutral bounded and strict-JSON request bodies, origin parsing and browser-write attestation over supplied origins | `/request-body`, `/origins`, `/browser-write` |
| wiki-observability | Wiki failure logging/classification, neutral request-failure records, consented browser failure channel, route failure reporting and Sentry event sanitization; App adapters own environment and framework registration | `/server`, `/client`, `/client/route-failure`, `/sentry-event` |
| webmcp | progressive browser tool registration/cleanup and owning Zod input decoding | `/registration` |
| rule-engine | code-owned ordered rulesets, scoped bindings, sync/async execution, severity counts | `/engine` |
| cloudflare-waf | shared fingerprint/rule planning/client/phase synchronization | exact planning/client/sync paths |
| ip-badge | Check IP request interpretation, address normalization, badge SVG construction and failure diagnostics | `/server` |
| workshop-observability | Workshop failure contract and subsystems, sanitization and fingerprints, failure IDs and copyable details, the consented browser failure channel and route-error reporting, HTTP failure correlation, server failure classification, LogTape reporting and the request reporter; Workshop keeps the Sentry SDK bootstrap and loader | `/failure`, `/support`, `/browser-reporter`, `/route-failure-reporting`, `/server`, `/server/reporter`, `/server/failure-phase` |

This table records implemented exports, not a completion checklist. `packages/*/package.json` and boundary policy own the complete current export lists. No root barrel substitutes for those explicit entries.

I18N resolves the request language at each app's Proxy: a validated explicit `daoyuan.locale` Cookie takes precedence over supported `Accept-Language` preferences, with English fallback. Public URLs remain unchanged. Wiki rewrites `/v54` to `/en/v54` or `/zh/v54`; Workshop keeps its zone prefix and rewrites `/workshop` to `/workshop/en` or `/workshop/zh`. HTML layouts live below `[locale]` and use that validated route parameter for `html.lang` and the client Provider's initial value. Static pages never read request APIs to choose a language. Existing API, Markdown, asset, authentication, and zone boundaries continue to use their public paths.

Locale rewrites change the static render identity, so each language shares HTML/RSC and ISR results across visitors. The current vinext Response Store includes the rewritten route and params in its cache identity and regeneration payload. Proxy changes only the route destination, not request headers: request-header overrides would bypass shared response caching. Proxy response `Vary` accounts for language negotiation at the public URL. Revalidation uses the locale-bearing route patterns to invalidate both languages. Client language changes persist the explicit preference and refresh the app router, clearing prefetched navigation results before requesting the new language at the same public URL.

Native Next typed routes discover the internal locale paths. Small app-owned navigation type boundaries validate the corresponding internal page against those generated types while returning the original public URL; they do not wrap navigation or maintain another route inventory.

The locale Cookie is the sole durable language preference. I18N is unshipped, so the previous localStorage envelope, migration script, reload path, and versioned events have been removed without compatibility readers. A same-document event updates browser consumers; blocked Cookies retain only the current page's choice. Wiki and Workshop retain the shared settings dialog's Language section. Interface/legal copy lives in typed translation catalogs; authored content is unchanged.

`next-intl` owns request negotiation, hidden locale rewrites and canonical language-prefix redirects with `localePrefix: 'never'`. Its middleware-only adapter gives Workshop a request-local `/workshop` base path without changing the app's public route or asset configuration. The shared Cookie uses `Path=/`. Pages receive locale from route params, so the adapter removes next-intl's redundant request-header overrides before dispatch: vinext otherwise bypasses its shared response stage. Existing typed messages and the framework-neutral browser API remain available to React, Vue and Scripts; no next-intl request-config or translation-provider migration is required. App navigation normalizes internal pathnames before interpreting them because native Next prerendering can expose the rewritten path while hydration exposes the public URL.

RSC payloads carry both languages for interface copy, so a saved language change updates the page immediately on the client. The following `router.refresh()` only brings metadata, params and navigation caches up to date with the new Cookie. The shared vinext patch leaves the `[locale]` value out of client state keys, so this refresh does not remount the page or close the settings dialog. Both apps disable streaming metadata, so React replaces the previous title and description in `<head>`.

Shared UI owns appearance and neutral contracts. Feature state, data loading, trust/link policies and feature layout belong to their complete App or package owner; concrete router/HTTP/Cookie/environment bindings remain App delivery. JIT source exports do not generate `dist`. Components own neutral CSS; feature variants/styles stay with their App or package owner. App global styles only assemble the consumed styles and document frame. `cn()` merges shadcn classes. Window virtualizer and random seed primitives share browser lifecycle only; consumers own score/tie-break/order/measurement and SSR fallback.

Catalog Search uses three independent character/lore/fortune scopes with the same document contract and Orama/substring closure. Workshop Registry Search only wraps its pinned Index in substring provider and never reads Catalog artifacts. Build-time pinyin stays in Data; `pinyin-pro` does not enter shared search browser closure.

The shared Workshop entry-index protocol contains only current controlled/enabled Character/Worldbook identities, metadata, and primary keys. It excludes body, secondary keys, Regex, bytes, Registry locator, mutation, and session data. Lightweight identity/image-limit leaves keep SemVer, Host, content runtime, and artifact verifier out of term matcher bundles; reproducible baseline/metafile gates prove this.

## 7. Auth

Wiki remains the deployed issuance authority for OAuth, PKCE, primary/embed Cookie, grants, external/DPoP attempts and token minting. Auth owns the complete implementation and repositories: `@daoyuan/auth/wiki/*` holds the runtime config schemas, session Cookies and tokens, Discord OAuth (state, PKCE, exchange, start/callback orchestration and the callback pages), the DPoP consumer, embed session and external embed attempts with their Redis repositories, and the Auth client and dialogs. `platform/auth` binds the Wiki's Redis store opener for each repository's operation deadline, the provider no-store headers, the route wrapper with browser-write attestation and the environment-backed config readers. `@daoyuan/auth/browser` is one shared typed coordinator with pure policy, narrow adapters, exhaustive failure presentation, and a public facade; it has no React/Next/UI, provider secrets, Redis, app source, Workshop identity/RBAC, or server-only closure.

Session config decodes an explicitly supplied environment. Server exports verify current session/JWE and registered policy/token/proof with narrow replay/clock ports. Unknown versions fail closed. Old legal/session claims require reauthentication through Wiki Cookie lifecycle rather than retained secrets.

Primary valid Cookie wins over valid embed even for different subjects; fallback occurs only when primary is absent/invalid. Reads neither compare profiles nor write Cookies. Explicit adoption copies verified primary into the current embed partition only. DPoP applause/artifact-download authorizes its registered consumer operation, never Workshop actor/high-risk mutations or Blob itself.

Workshop embeds share the main-site browser origin. Login resumes through the facade without replacing the document; host capability is bound to exact frame/source/origin and revoked on session/recovery/uninstall. Capability request recovers delayed subscriptions only with an updated host; historical announcements/readers remain. [Discord Auth](./discord-auth-spec.md), [DPoP](./auth-dpop-v2.md), and [schema evolution](./schema-evolution.md) own the detailed matrix.

Workshop Governance owns Workshop identity/RBAC, including its repositories and management views; the App binds request verification and configured identity resources. Profiles have a nullable, unique text `discord_account_id`; server-side lookup prefers the verified Discord ID, then falls back to the existing lookup HMAC. New profiles write both identifiers, and existing identity maintenance/write transactions fill a missing Discord ID from the verified session; ordinary reads remain read-only. Successful new Mod/DLC submissions therefore have a bound author ID, while historical queued tasks continue without requiring one. Profile and public publisher IDs are unchanged. Lookup rotation stages new retained key across all old-active instances before switching active; rollback retains both until lazy migration completes. Lookup and publisher HMAC active keys must not rotate in one rolling deployment. Session secret, lookup keys, publisher HMAC, and signing seeds are four independent 32-byte categories with constant-time cross-category non-reuse checks. Ed25519 retains at most seven retry-only private seeds; remove one only after its frozen publications terminate, while public keys remain.

Bootstrap/grant commands target existing persistent `publisherId`, default to dry-run, and require `--apply` for one role/history/audit transaction. Operator grants record `grantSource=operator` and no actor/grantor. The legacy bootstrap environment variable belongs only to that CLI, never request allowlists.

## 8. Data, Card Data and public registries

Data uniquely owns original inputs and generated content output; Card Data owns the CardManifest, character-pool and opening artifacts derived from them. Applause permanent identity remains `packages/content/src/character/registry/character-registry.json`; Data derives the public file and Wiki materializes it before dev/build. Neither generated copy becomes authority. Character pools use permanent identities including retired entries, independently of current applause eligibility.

Term-summary generator instructions use typed English/Chinese resources owned by Data. The generator explicitly selects the Chinese translation because published game summaries remain Chinese business content; promptVersion 2 and exact historical Chinese prompt bytes are unchanged. Translation-only source organization does not regenerate cached summaries or alter their hashes.

Data's `build` task runs the real-data build suite once in a temporary directory, comparing its complete generated inventory with committed artifacts. Only the four generated dataset/search identity timestamps are normalized, and they must agree within each version; payload bytes, module files, revisions, and checksums remain exact. Missing required image dimensions/input fails. `pnpm build:data` remains the explicit writer; ordinary application builds only validate and consume committed data.

Card Data's `build` task validates the generated CardManifest, character-pool and opening artifacts (`validate:version-artifacts`); root `pnpm build:data` runs that validation before writing data. Each package's unit task depends on its own cached `build` task, and Data's unit task excludes the promoted build suite from its own run. Cloudflare, Vercel, and full checks therefore reuse one validation result per input state. Each package's Turbo `build` task treats committed generated files as inputs and declares no outputs, so a cache hit cannot rewrite artifacts or hide drift. Their explicit JIT workspace source inputs replace provider-sensitive `^build` transit hashes; update that input closure when generator or validation imports gain another workspace. Card Data's closure includes Data's base-card source exports under `data/cards`. Network image synchronization remains a separate explicit operation. Full upstream ImageIndex v2 includes character and sect; build projects character to Character artifact and sect to Lore detail using the same validated managed-image contract.

Image synchronization verifies exact owned CDN origin; `--verify-content` checks full source/main/OG hashes. OG derives from canonical lossless WebP. Profile changes require explicit `daoyuan assets images sync --all`. Cleanup defaults to listing direct children under `characters/images/v1`; `--apply` deletes only the current-manifest difference after current generated artifacts are deployed. Custom directory remains in `characters/images`, nonrecursive.

Game version definitions in Content alone own exact core identity/capability; source cards are `data/cards/<coreVersion>/source.json`. `daoyuan version generate|validate` run Card Data's generator, which derives manifests, literal lazy imports, pools, opening data and drift checks. Opening contracts/build/runtime and Manifest definition/loader remain separate; generators never consume their own generated outputs. Series notes never infer exact card identity. Historical hashes and shipped opening durable values remain valid.

## 9. CSS and shadcn

`packages/ui` is the shared registry target; app `components.json` points UI/utils aliases at it. Apps retain global CSS assembly and document-frame styles, import App-owned feature CSS and package-owned feature/design-system CSS, and use Tailwind v4 `@source` for actually consumed workspaces. Business component styles and variants stay with their feature owner. Architecture baselines are excluded from source detection. Mobile bounds use viewport/root-relative units; selectors remain semantic and flat.

## 10. Tasks and commands

Use `pnpm dev`/`dev:cloudflare` for all Cloudflare zones, `dev:vercel` for the historical Vercel composition of Wiki, Scripts, and Check IP (Workshop has no Vercel runtime), or focused `dev:wiki`, `dev:workshop:cloudflare`, `dev:scripts`, `dev:check-ip`. Reuse matching listeners first. Root dev commands run a non-deployed launcher (`tooling/dev/run-development.ts`) that composes zone environment and forwards to Turbo; `DAOYUAN_DEV_PORT_OFFSET` shifts all zone/inspector ports and local origins so a second worktree can run concurrently. Cloudflare development wrappers invoke the Vite development CLI with `--host` at the same configured ports/environment; vinext supplies framework runtime through Vite rather than the retired vinext `--hostname` option. Public `pnpm dev*` names and zone topology are unchanged. The root `build` defaults to Cloudflare; `build:cloudflare` validates the active target and explicit `build:vercel` validates the Wiki, Scripts, and Check IP Vercel builds without Workshop.

`check` covers typecheck/lint/unit/runtime/graph checks, including Verification's repository suites (`test:repo-config`, `test:repo-tasks`, `test:repo-sources`; §12). `check:affected` runs the same two stages, with the same tasks, inputs and cache identities, on the workspaces changed since the merge base of `HEAD` with `dev-cf` (`origin/dev-cf` without a local branch; it fails when neither exists), uncommitted changes included, and their dependents. It always includes Verification: full production graph validation, unused-code validation and the repository suites read every workspace and replay from cache while their inputs are unchanged. `tooling/verification/check-affected.ts` runs both stages unfiltered when a changed file lies outside every workspace, where `$TURBO_ROOT$` inputs and Turbo's global hash read it, or when Turbo's dry run of the stages shows the file in the cache key of a task the filter skips, such as the shared lint runner every `lint` hashes or the App declarations the CLI suite imports. Type-aware checks include tests through `tsconfig.test.json` where production configs exclude them. Root checks keep tooling/E2E in ordinary owned Turbo tasks. Capability behavior suites and dedicated browser fixtures live with their package under `e2e`; Workshop retains multi-capability composition and runtime fixtures, while root `e2e` retains App acceptance and cross-zone flows. `@daoyuan/config/testing/browser-fixture` owns the shared static React server and CSS compiler. Package browser fixtures may import their own private source without adding production exports; cross-workspace imports still use explicit exports.

Dev, release, publish, remote synchronization, migrations, and real-provider tests are never cached. Deterministic build/data/script/typecheck/lint/unit/validation can be cached. Ordinary builds use commit timestamp or `SOURCE_DATE_EPOCH`; only explicit release uses wall-clock identity. Source-only `build` nodes exclude tests, test runner configuration and boundary registrations, including scriptless nodes in the `^build` chain. Data retains its executed build-validation suite and testing infrastructure; Data and Card Data exclude unrelated upstream tests from their explicit source inputs. App builds (`build`, Scripts' `build:script`, `build:cloudflare:compile`) and the Workshop Cloudflare preview suites, which build its Worker, inherit the common build inputs before adding their App's local env files: `.env*`, which Next.js, Vinext and App build tooling load by build mode and target, except the checked-in `.env*.example` templates no build reads, plus `.dev.vars*` where the Cloudflare Vite plugin builds the Worker (Wiki and Workshop). Each App declares them in its own `turbo.json`, because the root `build` also defines every package's build node, none of which loads env files. Build and script-build inputs exclude test support and runner configuration; transit excludes dedicated browser suites and App fixture directories while retaining exported package test support used by dependent checks. Config excludes its three browser-only helpers from transit, and their actual browser and static consumers hash them explicitly. Transit also excludes stylesheets (`src/**/*.css`, CSS modules included): TypeScript types them through ambient wildcard declarations, no lint rule reads them, and Vitest replaces each with an empty module or a class-name proxy keyed by file name, so a stylesheet edit reruns typecheck, lint and unit tests only in its owner. A no-op `stylesheets` chain (`dependsOn: ["^stylesheets"]`) carries them instead; `build:cloudflare:compile` and every browser suite whose fixtures load stylesheets depend on it, and scriptless `^build` nodes hash them for App builds. Browser suites that load none, such as the Tavern transport suite (esbuild's empty CSS loader) and the cookie authentication flow, follow transit alone. Graph validation fails on an imported stylesheet that does not exist, because Vite and esbuild in dependent suites still resolve it. Production Tailwind sources also exclude test markup. Browser tasks explicitly hash the shared browser harness and any dynamically read App or package test fixtures. Independent root E2E tasks hash only their own specs, configuration and helpers plus the actual App source dependencies. Wiki's built-cache suite (`test:built-cache`, run by `pnpm test:e2e:wiki-built-cache` in the pre-push gate) depends on `build:cloudflare:compile`, the compilation Workers Builds runs: that task's hash carries the Worker's sources, stylesheets, environment files and `CLOUDFLARE_ENV`, and the suite hashes its runner, its Workshop Dataset fixture and the root Playwright spec and configuration it runs, so preview and default-target artifacts never share a cache entry.

The root `turbo.json` defines a task only when its definition applies to every workspace that runs it; every task is also a scriptless node in the other workspaces, so a root definition reaches each of them. A task that one workspace runs, such as Scripts' `build:script` or Wiki's `test:redis:provider`, is defined in that workspace's `turbo.json`, which extends `//`. Settings for one workspace's run of a shared task go in its `turbo.json` as well, with `$TURBO_EXTENDS$` to append to the root list, since a workspace list otherwise replaces the root list.

Registry commits publication and metadata inputs before Queue wake-up. One environment-local Queue consumer owns the pointer switch and PostgreSQL finalization. The existing two-hour maintenance repairs missing wake-ups and requests descriptor renewal through the same Queue. Rebaseline alone initializes an empty Registry under persistent read-only fence, verifies Worker/Queue configuration, waits for a signed exact snapshot and probes before releasing. Standalone reset/rebuild commands are retired.

Environment files use dotenv-compatible parsing and explicit precedence, never shell source/eval. Workshop database maintenance selects its target explicitly, isolates parent credentials, and keeps secrets out of logs and artifacts. The [database maintenance environment contract](./workshop-postgres-supabase-migration-spec.md#a4-database-maintenance-environments) owns configuration sources, supported commands, and failure behavior. Build/dev/request/CI/local verification never invoke this maintenance runner.

Deployment dry-runs are `daoyuan deploy check --target <target> [--worker wiki|workshop|notifications|check-ip]`; Check IP exists only in Production. Push, remote writes, migration/rebaseline, deploy, CDN release/promotion/purge, and production release each require explicit authorization.

## 11. Historical Vercel control plane

Status: pending retirement. Vercel deployments and the legacy `dev`/`main`
branch workflow are no longer targets for routine development or acceptance.
Retained configuration documents the old path; live branches and deployments
must be checked separately when carrying out an explicitly requested retirement.
The active Cloudflare branches remain `dev-cf` for integration/Preview and
`main-cf` for Production releases.

Wiki, Scripts, and Check IP roots remain independent Vercel project roots; Workshop no longer has a Vercel build or `vercel.json`. Each `vercel.json` denies unmatched branches (`"**": false`), permits only `dev` automatic Preview, and disables `main` Production; minimatch-aware tests cover nested branches. These settings retain legacy `dev` Preview builds while blocking automatic Production and unrelated branches; they do not stop existing runtime/Cron behavior. Restoring any project requires completed quality gates and explicit release authorization.

Current Cloudflare maintenance uses separate asset expiry, asset GC, publication cleanup, Script Review report cleanup, and Registry metadata queues. Two-hour Cron repairs pending outbox/scheduled reconciliation; ten-minute Workflow reconciliation redrives committed pending starts and settles executions whose Workflow ended without a result, through each capability's own listing, settlement and start. Local config never proves remote Queue/hook/Registry availability.

## 12. Verification and invariants

Vitest tests colocate by workspace with explicit imports/cleanup and owned setup. Shared setup responsibility lives in `testing/setup/**`; normal helpers use dependency tracking. Workflow orchestration and operation tests drive the shared publication and validation code with fake steps and mock only the business step-service port; Cloudflare Worker suites exercise the real Workflow entrypoints. Previewer owns Resolver tests; current App unit suites still include some extracted capability behavior and must move that coverage to the owner while preserving App delivery integration tests; root tasks execute the real cached suites under a resource budget rather than duplicate aggregates. Root `check` runs static tasks (`check:static`) at full concurrency, then at most eight test tasks at once (`check:test`); the GitHub check runs the same sequential command. Typecheck, lint and test tasks depend on a no-op `transit` chain, which carries upstream sources other than stylesheets into their cache keys without waiting for upstream tasks; browser suites and the Cloudflare compile also follow the `stylesheets` chain (§10). Every Vitest configuration builds on `defineDaoyuanVitestConfig` from `@daoyuan/config/testing/vitest-config`, which owns the runner-wide defaults: `clearMocks`, 30-second test and hook timeouts, the shared DOM setup, the `server-only` marker and a guard that fails a test on unexpected console warnings or errors. A configuration adds its include patterns, environment and commented exceptions; Scripts is still exempt from the console guard until its Tavern and character-creator failure tests capture their logs. Configurations declared `heavy` use `@daoyuan/config/testing/vitest-budget`: a third of the cores locally, where several worktrees may check at once, and half under `CI=true`. Forks remain the default. Workspace configurations select isolated pools and environments; see [Vitest performance](../development/vitest-performance.md) for the selected configurations, compatibility limits and measurements. Testing Library uses a shared 4-second async query timeout; Wiki overrides it to 10 seconds. Verification groups its suites into four Vitest projects by the repository files they read, each run by the Turbo task of the same name: `test:unit` (its own modules and the E2E and development helpers it loads by path), `test:repo-config` (workspace manifests, boundary registries and TypeScript and ESLint configuration), `test:repo-tasks` (package scripts, hooks and the resolved Turbo task graph, which lists every workspace file) and `test:repo-sources` (non-test sources for the import graph, lint resolution and the codec, tooling-layout and auth-fixture scans). Each task's inputs name exactly what its suites read, including the hidden and generated source directories a scanner reads but not build output, and the Vitest configuration fails unless every suite belongs to exactly one project. Boundary verification includes the App tooling and Database tooling sources its scanner reads. Previewer ordinary TypeScript/transit tasks exclude Rust solver sources while retaining generated artifacts; its source-only build also excludes tests, fixtures and test configuration. Dedicated Rust build/test tasks retain solver inputs, and the resolver build captures both executable WASM and generated profile output.

`verify:local` runs production audit, full checks, database/schema/current-lineage, Resolver drift, focused navigation, the capability browser suites, the Tavern transport regression, Cloudflare builds with emitted-graph constraints, and Cloudflare HTTP/production browser flows. The HTTP and public browser regressions share a freshly built Cloudflare fixture and signed Registry data in isolated local storage. The native lint toolchain smoke runs last and serially through `test:smoke:native-lint`; unit checks and CI exclude it so its source fixtures do not overlap the other tests.

Vercel verification is retained only for explicitly requested legacy work during retirement. Its build and fresh Next graph/trace assertions for Wiki, Scripts, and Check IP are appended only when `DAOYUAN_VERIFY_VERCEL` is exactly `true`. The optional runner reads this switch from the root `.env.local`, with the parent process taking precedence, and does not export other root-file values. The switch controls scheduling outside Turbo and does not change artifact cache identity.

Cloudflare build plugins join route client-boundary reachability with emitted chunks and their static imports; dynamic imports remain deferred. Next per-function trace checks stay in the optional Vercel stage. Explicit `build:vercel`, `verify:vercel`, and existing Vercel development/deployment commands always run regardless of this preference. Pre-push waits for final exit status. The GitHub `Check` workflow runs `pnpm check` for pull requests to `dev-cf` on the repository's self-hosted runner, with the Turbo cache, pnpm store, and Cargo registry kept on the runner's disk instead of `actions/cache` ([ADR](../decisions/2026-10-20-github-check-workflow.md)); full local verification remains in pre-push. Workers Builds is an independent deployment control plane.

`pnpm report:change-surface` measures coupling as change surface: the production files a change touches, grouped by the boundary area that owns them, with tests, fixtures, tooling, configuration, registration files (each workspace's `module-boundaries.ts` and package entry maps) and lockfiles counted beside them. It compares `HEAD` with its merge base with `dev-cf` by default, or takes `--base`/`--head` or `--range`. It also reports each commit's own surface and flags integration merges, which bring in commits from other branches, and commits that share no production area, which suggest a bundled change. `--hotspots` reports the files and areas changed by the largest share of commits in a window, the last 90 days of `dev-cf` by default, and the area pairs that change together. The change report's invalidation section lists the workspaces whose `transit` closure the change reaches in the head revision's workspace graph, raw and weighted by each workspace's test files (at least 1): the workspaces that own a changed file and, when the file is one of its owner's `transit` inputs as that revision's root and workspace `turbo.json` files define them, every workspace that depends on the owner through any `package.json` dependency kind. A file outside those inputs, such as a test, counts only for its owner. `--replay <since>` replays each pull request merged into `dev-cf` (or `--ref`) from that date to `--until` against the working tree's graph and `transit` inputs and reports the distribution of files, workspaces, areas, registration files and invalidation per pull request, with the invalidation cost of each workspace. `--graph-rev <rev>` replays against a revision's graph and `turbo.json` files as the baseline and `--edits <file>` applies created workspaces, added and removed dependencies and relocated historical paths to the working tree's graph; with either, the report shows before and after. A change to `transit` inputs is measured by editing `turbo.json` and replaying with `--graph-rev HEAD`. `--help` documents the edits format and how inputs are matched. The command is report-only: the `Check` workflow appends a pull request's report to its job summary and never fails on it.

The documented high advisory exceptions are `braces@3.0.3` (`GHSA-vfj7-8cjw-p6xm`), through trusted-source vinext/Vite and ESLint glob construction, with no product-request/untrusted-glob consumer; a compatible upstream fix or an untrusted consumer requires removing it. The zod exception (`GHSA-mrhx-c7xc-m3w5`) covers a vulnerability that is fixed locally: the exact catalog `zod@4.4.3` and the overridden transitive 4.1.11 resolve to one version, which carries the upstream size-bound fix as a [dependency patch](../../patches/README.md#zod-size-bounds-before-elements). The patched upstream releases also change string length checks from UTF-16 units to code points, which would alter shipped contracts. pnpm ignores advisories by ID, so the exception also hides the unpatched `zod@3.22.4` that only the development `vercel` CLI installs for retained legacy Vercel builds; zod 3 has no fixed release, and that CLI validates repository-owned build configuration rather than request input. Remove the patch, override and exception together when the repository adopts a patched zod release with an audited UTF-16 to code-point migration and the Vercel CLI no longer resolves zod 3. A production dependency on zod 3 requires removing the exception. Other unreviewed high/critical advisories block push. The gate performs no remote mutation.

Each workspace owns its strict/runtime entries, private areas, test-support entries and applicable relation policy in `module-boundaries.ts`; packages derive public entries from their exports map, while App source ownership is recognized across `apps/*/src` without forcing every local feature through a public entry ([ADR](../decisions/2026-10-25-workspace-owned-boundary-registries.md)). An App area marked `entriesFromImports`, such as Wiki's and Workshop's provider areas, takes its entries from the App's package.json `imports` map: every key whose target, under the Cloudflare conditions the import graph follows, lies in the area and in no more specific area. A pattern key such as `#workshop/provider/*` (onto `platform/providers/cloudflare/*.ts`) registers the pattern itself; graph validation expands it into the production sources of the area it matches, and those need no import from outside the area, since only removing the source removes them. Adding or renaming a provider under the pattern therefore edits neither file; exact keys remain for leaves a pattern cannot reach (Workshop's client leaves and its `cloudflare-development` and `workshop-node` selections, Wiki's Cloudflare/Vercel pairs). Graph validation composes every registry. Lint loads only the linted workspace and its direct workspace dependencies, and its Turbo task follows them through `^boundaries`; build, typecheck, unit and transit tasks do not hash registries.

The unit suites of every Worker App (Wiki, Workshop, Notification Worker and Check IP) compare each Worker's `wrangler.jsonc` with its entry module through `@daoyuan/workers-builds/worker-classes`: every Durable Object, Workflow and container class and every declared export of each environment must be exported, counting exports the build appends, such as the self-contained Response Store adapter's, and every class the entry exports must be bound in every environment unless the Worker reaches it only through its own `ctx.exports`.

Use the narrowest behavioral test; browser tests prove framework/navigation/history/real-host semantics when local unit composition cannot. Full graph validation checks registered entry/runtime/domain/UI/route/widget boundaries; reviewers must additionally verify cohesive feature/capability ownership and removal of replaced implementations and forwarding entries; Turbo proves workspace/task independence. Final invariants are independent filtered builds, fail-closed disabled zones, no automatic CDN publishing, unique data ownership, explicit exports, neutral shared UI, and no app-source imports across delivery units.
