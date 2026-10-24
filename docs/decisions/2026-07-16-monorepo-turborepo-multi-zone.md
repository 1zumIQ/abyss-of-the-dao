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
> Capability-package amendment, 2026-10-24: [Capability packages and Domain consolidation](./2026-10-24-capability-packages-and-domain-consolidation.md) replaces section 6's two-consumer admission requirement with cohesive responsibility, explicit dependencies, and independent verification or development ownership. Single-app packages are allowed. The [capability-package specification](../architecture/capability-package-boundaries.md) defines target ownership; source locations recorded below are historical architecture context. Delivery, runtime isolation, and release boundaries remain in force.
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

### 6. Extract genuinely shared packages

Initial packages were Config, UI, Catalog, Catalog Data, and planned Search. Auth was to be extracted only when Workshop became a real server-auth consumer. The original admission rule required two actual independent delivery-unit consumers. The [2026-10-24 capability-package decision](./2026-10-24-capability-packages-and-domain-consolidation.md) replaces that threshold: a cohesive package may serve one app when it creates a concrete dependency, verification, or development-ownership boundary. Do not mechanically package every module.

Config owns reusable TS/ESLint/PostCSS configuration plus the checked-in local development port topology (`packages/config/development-ports.ts`), which build/dev tooling consumes; it still does not own app Next/env/deployment/test composition. UI owns shadcn/Radix primitives, `cn()`, and shared tokens; apps own Tailwind detection, page variants, root/body styles, headers, and layout.

[Shared Search](./2026-07-29-shared-catalog-search-provider.md) now serves Wiki/Workshop and owns provider-neutral contracts, ranking, normalization, and engine adapters, not Catalog/Registry schemas. Catalog contains cross-app domain/routes/protocols and UI with actual consumers; Gallery, Modal, Publishing, Redis Repositories, and Wiki composition remain app-owned. Business UI lives with its capability rather than a technical `catalog-ui` package.

Catalog Data owns raw inputs, generators, committed outputs, and reading adapters. Dependency direction is `catalog-data -> catalog -> search`; Wiki consumes all three, Workshop consumes Search, Scripts consumes Catalog/Catalog Data.

### 7. Use explicit package and runtime entries

Every workspace is private under `@daoyuan/*`. Imports cross exports only, never filesystem paths. Search has browser-safe `provider`, `ranking`, `query`, `query/pinyin`, `orama`, and `substring` entries, no root barrel/app source/domain DTOs.

Catalog has explicit capability entries for versioning (registry/policy/normalization/core-version), Character/Lore domain/routes, Fortune, Embed protocols (messages, Tavern, `.dymod` contracts/inspector/projector/verifier), Search contracts/adapters, Terms domain/index/popover/Markdown/CSS, and Applause domain/contracts/periods/ranking/registry/protocol. Pure domain/routes/protocol entries do not import React, Next, Node, or UI. A capability package may contain separate runtime-specific entries without exposing their closure through those pure entries. UI consumes its own domain and shared UI; interactive files declare `use client` individually. No mixed client/server root barrel.

Generated Catalog Data is private. Consumers use explicit `server`, `image-normalizer`, `artifacts`, `search-metadata`, `paths`, `term-summaries`, `workshop-card-manifests`, and `workshop-character-pools` exports.

### 8. Own Catalog data and public resources explicitly

Commit generated Catalog Data as auditable release facts. Local verification rebuilds in temporary directories and compares semantic hashes. `build:data` is offline/deterministic; remote image sync/uploads/manifest changes require explicit `sync:images:r2`.

`/applause-character-registry.json` remains static/public. Permanent identity lives in `packages/catalog/src/applause/domain/character-registry.json`; Catalog Data derives its public output; Wiki materializes its own public file through a consumer-owned dev/build task.

### 9. Keep Scripts delivery separate from CDN release

Scripts currently contains Widget runtime/custom elements/Tavern adapters/window injection, build entries, fixtures, performance tests, manifests, release, and publish logic. Under the capability-package amendment, runtime implementations and their tests may belong to capability packages; configured entrypoints, final artifact assembly, manifests, release, and publish authority belong to Scripts. Target Content and runtime responsibilities are defined in the capability-package specification.

Enabled Scripts deployments expose current-Git `/scripts/prod/latest/**` and `/scripts/preview/latest/**` fixture channels. In the historical Vercel line only the deployment's `VERCEL_ENV` channel embeds the Workshop key registry (`prod` Production; `preview` Preview/Development); the other uses empty trust roots and fails closed. Environment values never cross-read.

These are configuration channels, not formal CDN mirrors. Builds/deployments never write R2, promote, or purge. Only explicit `release:script:*` publishes CDN. `build:script` is reproducible/cacheable using Git time or `SOURCE_DATE_EPOCH`; explicit releases alone use actual publication time/release IDs.

### 10. Keep Wiki as Auth authority

Wiki owns Discord OAuth/callback and Cookie issuance/clearing. Shared Auth provides browser-safe contracts and server-only principal verification when actually needed. The original Vercel projects shared `DAOYUAN_AUTH_SESSION_SECRET` so Workshop verified main-origin cookies locally without calling Wiki over the network.

Production uses `__Host-daoyuan-session`. Direct Workshop upstream access does not inherit main-domain login. Test authenticated flows through Wiki `/workshop/**`; do not weaken this to cross-subdomain Domain Cookies. Current platform secret configuration follows the stable specification.

### 11. Keep CSS and shadcn composition app-owned

UI is the shared shadcn registry target. Wiki/Workshop own `components.json` targeting `@daoyuan/ui` with `rsc: true`; Scripts originally had none. Apps keep global CSS aggregators, import tokens explicitly, and scan actual workspaces with Tailwind v4 `@source`. Wiki scans itself/UI/Catalog, excluding generated architecture baselines.

### 12. Preserve public tasks and cache rules

Root dev commands run a non-deployed launcher (`tooling/dev/run-development.ts`) that composes zone environment and forwards to Turbo; other root commands still forward to Turbo or exact filters. Workshop dev commands name providers explicitly. Unsuffixed dev/build default to Cloudflare; Vercel uses explicit commands. Preserve `dev`, `dev:cloudflare`, `dev:vercel`, `dev:wiki`, `dev:workshop:cloudflare`, `dev:workshop:vercel`, `dev:scripts`, `dev:check-ip`, `build`, `build:data`, `build:script`, `typecheck`, `lint`, `test`, `test:e2e`, `release:script:prod`, and `release:script:preview`.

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
