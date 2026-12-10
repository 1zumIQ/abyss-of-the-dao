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
> Amended by [Wiki migration](./2026-07-29-wiki-vinext-cloudflare.md), [Workshop migration](./2026-07-30-workshop-vinext-cloudflare.md), [Workers Builds](./2026-08-01-cloudflare-workers-builds-github.md), [Check IP migration](../architecture/project-structure.md#44-check-ip), [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md), [Retiring the Workshop Vercel target](./2026-10-20-retire-workshop-vercel-target.md), the capability-ownership amendment in [Capability packages and Domain consolidation](./2026-10-24-capability-packages-and-domain-consolidation.md) (owner: [capability-package specification](../architecture/capability-package-boundaries.md)), and [One `daoyuan` CLI](./2026-11-03-daoyuan-cli-single-entry.md); the stable specification owns current state.

## Context

The modular monolith already separated Catalog, Auth, Platform, and delivery adapters, but one package could not express independent Wiki, Widget/CDN, and Workshop lifecycles, deployments, environment variables, shared components, or caches. The migration preserves Wiki URLs/APIs/Auth/session/Redis/data/modal/Widget/CSS/CDN and public pnpm commands. It adds no product feature, changes no database/Redis schema, and never publishes CDN assets automatically.

## Decision

### 1. Adopt pnpm workspaces and Turborepo

Use one lockfile and `apps/*`, `packages/*`, `tooling/*`. Turbo owns task graphs, local/remote caching, affected checks, and filtered builds. External versions belong to the pnpm catalog; workspaces declare actual dependencies only and internal dependencies use `workspace:*`.

### 2. Create three independent delivery units

The original topology was `apps/wiki` (default/router), `apps/workshop` (`/workshop/**`), and `apps/scripts` (`/scripts/**` test zone/CDN tooling).

Wiki conditionally routes Workshop/Scripts; they never share a release. The stable specification now includes the independently delivered Check IP app and current Cloudflare topology.

### 3. Define Multi-Zone routing

Workshop owns `/workshop`, `/workshop/**`, `/workshop-static/**` with `assetPrefix: '/workshop-static'`. Scripts owns `/scripts/**`, `/scripts/api/**`, `/scripts-static/**` with `assetPrefix: '/scripts-static'`. Wiki has no asset prefix. Real route files include business prefixes; do not hide them behind `basePath`.

Cross-zone navigation uses ordinary anchors; same-zone navigation may use Next Link. Shared UI knows neither zones nor Next router; app adapters choose link implementations.

### 4. Disable optional zones by default

Wiki registers rewrites only when `DAOYUAN_WORKSHOP_ZONE_ENABLED` or `DAOYUAN_SCRIPTS_ZONE_ENABLED` is exactly `true` and the matching origin is configured. Disabled direct-origin business routes also return 404.

Scripts flags are build-time and require redeployment. Source builds validate Widget assets, but disabled deployments do not materialize test resources. Enabled Scripts tests are anonymous read-only for real Tavern/third-party script use, with `noindex`/`no-store`, no secrets, mutations, or operations entrypoints.

### 5. Keep origins and canonical URLs stable

As clarified 2026-09-10, current Cloudflare Workshop users, integrations, creator builds, and login use main-site `/workshop*` paths. Follow [current routes/domains](../architecture/project-structure.md#5-zone-routes-and-domains) instead of historical Workshop subdomains.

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

Commit generated Catalog Data as auditable release facts. Local verification rebuilds in temporary directories and compares semantic hashes. `build:data` is offline/deterministic; remote image sync/uploads/manifest changes require explicit `daoyuan assets images sync`.

`/applause-character-registry.json` remains static/public. Permanent identity now lives in `packages/content/src/character/registry/character-registry.json`; Data derives its public output; Wiki materializes its own public file through a consumer-owned dev/build task.

### 9. Keep Scripts delivery separate from CDN release

Scripts originally contained Widget runtime/custom elements/Tavern adapters/window injection as well as delivery tooling. Under the capability-package amendment, complete Widget and Host implementations, UI/state and their tests belong to the owning capability packages. Scripts retains configured entrypoints, final artifact assembly, deployment fixtures and release/CDN publication authority. Target Content and runtime responsibilities are defined in the capability-package specification; release-level browser tests still verify the composed artifacts.

Enabled Scripts deployments expose current-Git `/scripts/prod/latest/**` and `/scripts/preview/latest/**` fixture channels. Environment values never cross-read.

These are configuration channels, not formal CDN mirrors. Builds/deployments never write R2, promote, or purge. Only explicit `pnpm -s daoyuan scripts release` publishes CDN. `build:script` is reproducible/cacheable using Git time or `SOURCE_DATE_EPOCH`; explicit releases alone use actual publication time/release IDs.

### 10. Keep Wiki as Auth authority

Wiki remains the exclusive deployed Discord OAuth/callback and Cookie issuer. Under the capability target, Auth owns complete OAuth/PKCE/session/grant operations and repositories through explicit server entries; Wiki binds issuer routes, Cookie/origin/secret configuration and providers. Workshop binds principal verification without gaining issuer endpoints.

Production uses `__Host-daoyuan-session`. Direct Workshop upstream access does not inherit main-domain login. Test authenticated flows through Wiki `/workshop/**`; do not weaken this to cross-subdomain Domain Cookies. Current platform secret configuration follows the stable specification.

### 11. Keep style delivery in Apps and feature styles with capabilities

UI is the shared shadcn registry target. Wiki/Workshop own `components.json` targeting `@daoyuan/ui` with `rsc: true`; Scripts originally had none. Apps keep global CSS aggregators, import tokens explicitly, and scan their actual consuming workspaces with Tailwind v4 `@source`, excluding generated architecture baselines. Feature styles and components move with their complete capability; App style aggregation does not make feature presentation App-owned.

### 12. Preserve public tasks and cache rules

The [project structure](../architecture/project-structure.md#10-tasks-and-commands) owns current root commands, local ports, the development launcher and Turbo cache rules; its [verification section](../architecture/project-structure.md#12-verification-and-invariants) owns the gates.

### 13. Keep tests and boundaries with their owners

Workspace-owned unit/integration suites now use Vitest per the successor. Non-deployed `e2e` covers Wiki, `e2e/cross-zone` covers composition, and Scripts owns its performance E2E. Root owns command scheduling only; browser/tooling dependencies do not enter its runtime closure.

Turbo validates task/workspace graphs; module-boundary tooling validates exports, domain/UI, server/client, Widget runtime, and route ownership. Pre-commit runs `check:related`; full check remains a deployment/release gate. The original no-Actions scope was later amended by the secretless-CI ADR.

## Consequences

### Positive

Independent delivery/recovery/caching becomes explicit, real sharing enters the graph, and Widget test deployments remain separate from CDN publication.

### Costs

Multiple project/env/config/link sets, monorepo tracing/transpilation, explicit hard navigation across zones, and enforced shared-core/app-composition boundaries require maintenance.

### Guardrails

Apps never import one another's source; packages never import apps. Widget Host runtime stays out of the game-content package and pure domain entries. Pure domain/protocol entries do not import frameworks/data implementations; runtime-specific capability entries remain explicit. Preserve secure Cookies, disabled-zone direct-origin 404s, URLs/Redis/APIs/Widgets/visual behavior, and explicit CDN release authorization.
