# ADR: Adopt a pnpm monorepo, Turborepo, and Next.js Multi-Zones

> Status: Implemented
>
> Date: 2026-07-16
>
> Stable specification: [Project structure](../architecture/project-structure.md)
>
> Supersedes the single-package decision in [Modular monolith](./2026-07-15-modular-monolith.md).
>
> [Vitest and Workflow testing](./2026-07-19-vitest-and-workflow-testing.md) supersedes only the section 13 Jest choice.
>
> Launch amendment, 2026-08-30: Workshop is released. Earlier references to a future Workshop are historical; [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md) governs shipped contracts.
>
> Workshop platform amendment, 2026-10-20: [Retiring the Workshop Vercel target](./2026-10-20-retire-workshop-vercel-target.md) removes `dev:workshop:vercel` from the preserved command list; Workshop builds and develops only on Cloudflare.
>
> CLI amendment, 2026-11-03: [One `daoyuan` CLI](./2026-11-03-daoyuan-cli-single-entry.md), decisions 1 (one entry point) and 6 (migration retires the old track), removes `dev:cloudflare`, `dev:wiki`, `dev:workshop:cloudflare`, `dev:scripts`, `dev:check-ip`, `release:script:prod` and `release:script:preview` from the preserved command list. Local zones run through `pnpm -s daoyuan dev start [--zone <zone>]`, which root `dev` calls, and Script releases through `pnpm -s daoyuan scripts release`; per-workspace `dev:cloudflare` Turbo tasks remain.
>
> Capability-ownership amendment, 2026-10-24, revised 2026-10-25: [Capability packages and Domain consolidation](./2026-10-24-capability-packages-and-domain-consolidation.md) replaces the two-consumer admission rule. Dedicated App pages/features may own their complete components, state, queries, styles and tests. Packages own shared capabilities or boundaries with concrete dependency, runtime, verification or maintenance benefits, without mechanical page/directory extraction. The [capability-package specification](../architecture/capability-package-boundaries.md) defines ownership; the project inventory records implementation. Delivery, runtime isolation, package-to-App restrictions and release boundaries remain in force.
>
> Platform amendment, 2026-08-14: The original Vercel branch rules, universal WDK integration, and shared session-secret setup are historical. Cloudflare Workers/vinext became the active line (`dev-cf` Preview, `main-cf` Production); at that date Preview Builds were connected, Production Builds/triggers were not yet configured, and Vercel Production no longer served official domains. Resolve current state from the stable specification and [Wiki migration](./2026-07-29-wiki-vinext-cloudflare.md), [Workshop migration](./2026-07-30-workshop-vinext-cloudflare.md), [Workers Builds](./2026-08-01-cloudflare-workers-builds-github.md), and [Check IP migration](./2026-08-04-check-ip-vinext-cloudflare.md).

## Context

The modular monolith already separated Catalog, Auth, Platform, and delivery adapters, but one package could not express independent Wiki, Widget/CDN, and Workshop lifecycles, deployments, environment variables, shared components, or caches. The migration preserves Wiki URLs/APIs/Auth/session/Redis/data/modal/Widget/CSS/CDN and public pnpm commands. It adds no product feature, changes no database/Redis schema, and never publishes CDN assets automatically.

## Decision

### 1. Adopt pnpm workspaces and Turborepo

Use one lockfile and `apps/*`, `packages/*`, `tooling/*`. Turbo owns task graphs, local/remote caching, affected checks, and filtered builds. External versions belong to the pnpm catalog; workspaces declare actual dependencies only and internal dependencies use `workspace:*`.

### 2. Create three independent delivery units

The original topology was `apps/wiki` (default/router), `apps/workshop` (`/workshop/**`), and `apps/scripts` (`/scripts/**` test zone/CDN tooling), each with a Vercel Project and `dev` Preview/`main` Production. A 2026-07-27 quality exception kept automatic `dev` Preview but blocked automatic `main` Production in all three `vercel.json` files; restoring a project required quality gates and explicit release authorization. That exception did not modify existing deployments or target origins. See [quality hardening](../architecture/workshop-quality-hardening.md).

Wiki conditionally routes Workshop/Scripts; they never share a release. The stable specification now includes the independently delivered Check IP app and current Cloudflare topology.

### 3. Define Multi-Zone routing

Workshop owns `/workshop`, `/workshop/**`, `/workshop-static/**` with `assetPrefix: '/workshop-static'`. Scripts owns `/scripts/**`, `/scripts/api/**`, `/scripts-static/**` with `assetPrefix: '/scripts-static'`. Wiki has no asset prefix. Real route files include business prefixes; do not hide them behind `basePath`.

The original Workshop WDK build generated internal `/.well-known/workflow/**` routes in its own upstream, including secretless Quality builds. They are never Wiki rewrites/public Multi-Zone APIs. The constant Proxy matcher covers them and checks the exact zone flag before route/provider I/O; disabled direct origins return 404. Generated route source is ignored Turbo build output. A secretless disabled Quality build may embed empty Registry trust constants only when both trust inputs are omitted. Enabled builds missing or mismatching the active environment's trust root fail in Next configuration. Current Cloudflare Workflow ownership follows the platform amendment.

Cross-zone navigation uses ordinary anchors; same-zone navigation may use Next Link. Shared UI knows neither zones nor Next router; app adapters choose link implementations.

### 4. Disable optional zones by default

Wiki registers rewrites only when `DAOYUAN_WORKSHOP_ZONE_ENABLED` or `DAOYUAN_SCRIPTS_ZONE_ENABLED` is exactly `true` and the matching origin is configured. Disabled direct-origin business routes also return 404.

Scripts flags are build-time and require redeployment. Source builds validate Widget assets, but disabled deployments do not materialize test resources. Enabled Scripts tests are anonymous read-only for real Tavern/third-party script use, with `noindex`/`no-store`, no secrets, mutations, or operations entrypoints.

### 5. Keep origins and canonical URLs stable

Historical Vercel Preview origins were `https://preview.daoyuan.mayuworld.com`, `https://preview.workshop.daoyuan.mayuworld.com`, and `https://preview.scripts.daoyuan.mayuworld.com`; Production equivalents omitted `preview.`. As clarified 2026-09-10, current Cloudflare Workshop users, integrations, creator builds, and login use main-site `/workshop*` paths. Follow [current routes/domains](../architecture/project-structure.md#5-zone-routes-and-domains) instead of historical Workshop subdomains.

User entrypoints, canonical metadata, and share URLs use the Wiki domain. Upstream origins are delivery details. Scripts has neither sitemap entries nor canonical pages.

### 6. Package complete capabilities

Initial packages were Config, UI, Catalog, Catalog Data and planned Search. Auth
was originally admitted after Workshop became a server-auth consumer. Those
consumer-count conditions are historical. The capability-ownership amendment
allows complete dedicated App features and packages with demonstrated shared or
independent boundary benefits. Implementation and relevant tests stay cohesive.
Apps may consume shared contracts and mechanisms without moving their entire page
implementation into packages; do not duplicate the same state or rule across those
owners. Remove replaced implementations and obsolete forwarding entries.

Config owns reusable engineering configuration and the checked-in development
port topology (`packages/config/development-ports.ts`).
UI owns neutral components and tokens. Feature components, styles, state and
business repositories belong to their capability owner. Apps own their route
files, configured framework/platform entrypoints, global style aggregation and
final composition, rather than a second feature implementation.

[Shared Search](./2026-07-29-shared-catalog-search-provider.md) retains generic
provider, ranking, normalization and engine adapters, and now owns search formats,
resource validation, provider caching and fallback. Wiki owns its browsing, Modal
navigation and preferences; Modal owns shared detail and iframe lifecycle. Content
owns content semantics and admission, and Data owns game-field extraction and
generation. Applause, Sharing and Publishing keep their complete capabilities.
Registry owns Workshop browsing and acquisition. Business UI stays with its
App-feature or package owner. See the central
specification for the complete owner inventory and current project structure for
what has actually moved.

The original `catalog-data -> catalog -> search` inventory is historical. The
accepted target separates Content/Data from Domain/Rules/Card Data while retaining
one source of truth for shared contracts, explicit exports and acyclic dependencies.

### 7. Use explicit package and runtime entries

Every workspace is private under `@daoyuan/*`. Imports cross exports only, never filesystem paths. Search has browser-safe `provider`, `ranking`, `query`, `query/pinyin`, `orama`, and `substring` entries, no root barrel/app source/domain DTOs.

The original Catalog had explicit capability entries for versioning (registry/policy/normalization/core-version), Character/Lore domain/routes, Fortune, Embed protocols (messages, Tavern, `.dymod` contracts/inspector/projector/verifier), Search contracts/adapters, Terms domain/index/popover/Markdown/CSS, and Applause domain/contracts/periods/ranking/registry/protocol. Pure domain/routes/protocol entries do not import React, Next, Node, or UI. A capability package may contain separate runtime-specific entries without exposing their closure through those pure entries. UI consumes its own domain and shared UI; interactive files declare `use client` individually. No mixed client/server root barrel.

Generated data artifacts remain private behind explicit exports. The original Catalog Data export inventory included `server`, `image-normalizer`, `artifacts`, `search-metadata`, `paths`, `term-summaries`, `workshop-card-manifests` and `workshop-character-pools`; checked-in package manifests own the current inventory.

### 8. Own Catalog data and public resources explicitly

Commit generated Catalog Data as auditable release facts. Local verification rebuilds in temporary directories and compares semantic hashes. `build:data` is offline/deterministic; remote image sync/uploads/manifest changes require explicit `sync:images:r2`.

`/applause-character-registry.json` remains static/public. Permanent identity now lives in `packages/content/src/character/registry/character-registry.json`; Data derives its public output; Wiki materializes its own public file through a consumer-owned dev/build task.

### 9. Keep Scripts delivery separate from CDN release

Scripts originally contained Widget runtime/custom elements/Tavern adapters/window injection as well as delivery tooling. Under the capability-package amendment, complete Widget and Host implementations, UI/state and their tests belong to the owning capability packages. Scripts retains configured entrypoints, final artifact assembly, deployment fixtures and release/CDN publication authority. Target Content and runtime responsibilities are defined in the capability-package specification; release-level browser tests still verify the composed artifacts.

Enabled Scripts deployments expose current-Git `/scripts/prod/latest/**` and `/scripts/preview/latest/**` fixture channels. In the historical Vercel line only the deployment's `VERCEL_ENV` channel embeds the Workshop key registry (`prod` Production; `preview` Preview/Development); the other uses empty trust roots and fails closed. Environment values never cross-read.

These are configuration channels, not formal CDN mirrors. Builds/deployments never write R2, promote, or purge. Only explicit `release:script:*` publishes CDN. `build:script` is reproducible/cacheable using Git time or `SOURCE_DATE_EPOCH`; explicit releases alone use actual publication time/release IDs.

### 10. Keep Wiki as Auth authority

Wiki remains the exclusive deployed Discord OAuth/callback and Cookie issuer. Under the capability target, Auth owns complete OAuth/PKCE/session/grant operations and repositories through explicit server entries; Wiki binds issuer routes, Cookie/origin/secret configuration and providers. Workshop binds principal verification without gaining issuer endpoints. The original Vercel projects shared `DAOYUAN_AUTH_SESSION_SECRET` so Workshop verified main-origin cookies locally without calling Wiki over the network.

Production uses `__Host-daoyuan-session`. Direct Workshop upstream access does not inherit main-domain login. Test authenticated flows through Wiki `/workshop/**`; do not weaken this to cross-subdomain Domain Cookies. Current platform secret configuration follows the stable specification.

### 11. Keep style delivery in Apps and feature styles with capabilities

UI is the shared shadcn registry target. Wiki/Workshop own `components.json` targeting `@daoyuan/ui` with `rsc: true`; Scripts originally had none. Apps keep global CSS aggregators, import tokens explicitly, and scan their actual consuming workspaces with Tailwind v4 `@source`, excluding generated architecture baselines. Feature styles and components move with their complete capability; App style aggregation does not make feature presentation App-owned.

### 12. Preserve public tasks and cache rules

Root dev commands run a non-deployed launcher (`tooling/dev/run-development.ts`) that composes zone environment and forwards to Turbo; other root commands still forward to Turbo or exact filters. Workshop dev commands name providers explicitly. Unsuffixed dev/build default to Cloudflare; Vercel uses explicit commands. Preserve `dev`, `dev:cloudflare`, `dev:vercel`, `dev:wiki`, `dev:workshop:cloudflare`, `dev:scripts`, `dev:check-ip`, `build`, `build:data`, `build:script`, `typecheck`, `lint`, `test`, `test:e2e`, `release:script:prod`, and `release:script:preview`. The former `dev:workshop:vercel` command was removed by the 2026-10-20 retirement and is not part of this preserved list.

Default local ports are Wiki 3000, Workshop 3001, Scripts 3002, Check IP 3003; setting `DAOYUAN_DEV_PORT_OFFSET` shifts all zone and inspector ports and their local origins so a second worktree can run concurrently. Full dev runs each Cloudflare task (vinext for Wiki/Check IP, Workshop Cloudflare runtime, Scripts Next dev); Vercel dev uses linked projects. Each zone returns `X-Daoyuan-Zone` for reuse/debugging.

Cache deterministic, side-effect-free work only. Dev/release/publish/remote sync/migration/real-provider tests are uncached. Local Turbo caching works without Vercel login. Root builds cover the repository; historical Vercel Projects used app root directories and filtered dependency subgraphs.

### 13. Keep tests and boundaries with their owners

Workspace-owned unit/integration suites now use Vitest per the successor. Non-deployed `e2e` covers Wiki, `e2e/cross-zone` covers composition, and Scripts owns its performance E2E. Root owns command scheduling only; browser/tooling dependencies do not enter its runtime closure.

Turbo validates task/workspace graphs; module-boundary tooling validates exports, domain/UI, server/client, Widget runtime, and route ownership. Pre-commit uses affected checks; full check remains a deployment/release gate. The original no-Actions scope was later amended by the secretless-CI ADR.

### 14. Implementation status

The migration established app/package/tooling ownership, Scripts delivery/release ownership, conditional rewrites, flags, filtered builds, architecture baselines, and module validation. Old root paths and temporary shims were removed. Stable specifications own subsequent state; external behavior continues to require core/artifact/browser/final verification.

## Consequences

### Positive

Independent delivery/recovery/caching becomes explicit, real sharing enters the graph, and Widget test deployments remain separate from CDN publication.

### Costs

Multiple project/env/config/link sets, monorepo tracing/transpilation, explicit hard navigation across zones, and enforced shared-core/app-composition boundaries require maintenance.

### Guardrails

Apps never import one another's source; packages never import apps. Widget Host runtime stays out of the game-content package and pure domain entries. Pure domain/protocol entries do not import frameworks/data implementations; runtime-specific capability entries remain explicit. Preserve secure Cookies, disabled-zone direct-origin 404s, URLs/Redis/APIs/Widgets/visual behavior, and explicit CDN release authorization.
