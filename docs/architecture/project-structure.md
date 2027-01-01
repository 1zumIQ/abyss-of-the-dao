# Monorepo, Multi-Zone, and Module Boundaries

Status: current delivery architecture and implementation inventory. This document owns repository and delivery boundaries. The accepted ownership principles and remaining target capabilities are defined in [capability package boundaries](./capability-package-boundaries.md). Checked-in workspace, package-export, route, Turbo, Wrangler, and deployment configuration owns the exact command and resource inventory. The [monorepo ADR](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md) records the original migration; later accepted decisions amend its historical platform assumptions.

Workshop shipped on 2026-08-30. Production migrations, Registry/R2 artifacts, public APIs, browser/Tavern durable values, and Workshop/Scripts protocols are shipped compatibility surfaces. Follow [schema evolution](./schema-evolution.md) and the [post-launch compatibility decision](../decisions/2026-08-30-workshop-post-launch-compatibility.md). Earlier pre-launch rebaseline exceptions do not authorize new changes.

## 1. Architecture principles

- One pnpm lockfile covers `apps/*`, `packages/*`, and `tooling/*`.
- Apps are independent delivery units and may completely own their dedicated pages and features, alongside framework registration, runtime/provider bindings, deployment configuration and delivery tooling. Components, state, queries, styles and tests stay cohesive. Tooling is never deployed.
- Packages own shared capabilities or boundaries with clear dependency, runtime, verification or maintenance benefits; consumer count is not the sole criterion. Keep implementation and behavior tests together with explicit runtime entries and acyclic dependencies. Page-local App code stays near its route; features used across routes live in `src/features`; cross-feature code follows its actual responsibility. Do not mechanically package pages or directories, impose a uniform layering scheme, or retain replaced implementations and forwarding entries.
- Cross-workspace imports use explicit `@daoyuan/*` exports. Apps never import another app's source; packages never depend on apps. Broad root barrels and filesystem deep imports are prohibited.
- A package whose modules only export declares `"sideEffects": false`, or lists its CSS files, so bundlers drop the modules a page never uses. A module that must run when imported, such as Database's schema registrations, belongs in a package without the flag.
- Pure domain, contract, route, and protocol entries remain independent of React, Next.js, app source, and data implementations. A capability package may also contain explicitly separated UI or server entries; their complete import closures must respect the declared runtime. Business UI follows its owning capability; generic primitives belong to `packages/ui`.
- Data adapters and generators depend on domain definitions, never the reverse. Data depends on Content; Card Data depends on Content, Domain, Rules and Data. Content, Domain and Rules never depend on generated artifacts or data adapters, and Data depends on neither Domain nor Rules.
- Scripts owns configured Widget entrypoints, artifact assembly, and CDN release tooling. Capability packages own the Tavern runtime, Term Widget, character creator and Applause Widget; Term contracts remain in Content; target ownership is defined in the capability-package specification.
- Wiki alone exposes Auth issuer endpoints. Auth owns issuance/session/verification implementations; Workshop Governance owns profiles/RBAC/penalties, Registry owns download capability policy, and resource owners enforce their limits. Apps configure the deployed authorities without retaining the business implementations.
- Configuration and graph validation enforce route, task, environment, runtime, and publication ownership.

The [capability-package decision](../decisions/2026-10-24-capability-packages-and-domain-consolidation.md) replaces the former two-app admission requirement. The [capability-package specification](./capability-package-boundaries.md) owns the accepted target responsibilities and dependency constraints. The inventories below describe existing code. A listed package can still be partial; [directory ownership and completion](./capability-package-boundaries.md#directory-ownership-and-completion) defines the conditions for completing an ownership change. New target workspace names are not claimed to exist here.

## 2. Behavioral contracts

Preserve page URLs, route parameters, metadata, static generation, cache semantics, parallel/intercepted navigation, APIs, Auth/session behavior, attestation, Redis keyspace/TTL/Lua/atomic operations, generated data and ordering, public registries, Widget filenames/CDN paths/global APIs/elements/attributes/events/parts/messages, DOM semantics, CSS/BEM contracts, focus/gestures/responsiveness, environment meanings, public pnpm commands, and release ordering unless the requested change explicitly alters them.

Internal workspace locations, import paths, module/chunk identities, build hashes, and tooling locations may change within their owning boundaries. Product interface language follows a saved preference or the browser's supported language preference (`en`/`zh`), with English as the fallback and source language. Domain content and frozen historical compatibility bytes retain their original identities.

## 3. Repository layout

The root package schedules public commands and declares no internal workspace dependency. Browser acceptance and engineering tooling stay in their own workspaces so unrelated application tasks do not share a root dependency hash.

## 4. Apps

| Workspace | Deployment |
| --- | --- |
| [Wiki](../../apps/wiki) | Cloudflare Worker for the main site and authentication |
| [Workshop](../../apps/workshop) | Cloudflare Worker for the editor, Registry and review tools |
| [Scripts](../../apps/scripts) | Vercel test assets and independently published CDN bundles |
| [Check IP](../../apps/check-ip) | Standalone [IP and country badge](https://check-ip.mayuworld.com) on Cloudflare Workers |
| [Notifications](../../apps/notification-worker) | Cloudflare Worker and Durable Objects for notifications and administration |
| [OG images](../../apps/og-worker) | Cloudflare Worker for the social images of Wiki and Workshop pages |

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
| `catalog` | Content reads, the standalone/share character-detail projection and deployment asset-origin projection; immutable resource HTTP/SWR acquisition; canonical byte/revision responses and common budget/identity validation. Fortune codecs, Modal route projections and feature diagnostics remain with their features. |
| `search` | Wiki search HTTP delivery, provider integration and hooks, controls, query/location state and highlighting across browsing features. Search algorithms, formats, integrity, cache and fallback remain in `@daoyuan/search`. |
| `character` | Character presentation used across Gallery, details, Modal, Rankings and Changelog, including portrait source/image handoff helpers. Page-exclusive portrait controls stay with the standalone character page. |
| `shell` | Cross-feature loading/result states, main-navigation links, grid measurements, hydration and common control styles. Modal-only actions remain in `features/modal`. |
| `terms` | An entry's server-rendered body and the Wiki section around it, with search highlighting and intent-prefetched links, across detail, Lore and Modal views. |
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
reading/discovery representations and agent knowledge. Each app's XML sitemap
is built in its own App route as that app's public route inventory: Wiki's
`/sitemap.xml` lists Wiki pages, Workshop's `/workshop/sitemap.xml` lists Workshop
pages, and Wiki's `/robots.txt`, the only one on the origin, names both.
Wiki retains configured route, origin, font, image and cache bindings. Redis owns
execution mechanisms, capability repositories own keys/retry/decoding policy, and
Wiki selects credentials/instances. The root `pnpm test:redis:provider` command
uses Wiki's environment loader and runs each suite in its owning package:
Auth, Redis, Registry, Applause and Sharing.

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

`apps/og-worker` serves `/api/og*` on the main origin. It reads one public subject over
service bindings to Workshop and Wiki and draws it with `@daoyuan/sharing/og`.
Wiki's `/api/og` route uses the same renderer as the rollback path. See
[social images](./og-image-worker.md).

Wiki owns its client-data providers and SWR transport, resource URLs and HTTP
responses, image-origin projection and Modal route projections.
Content revisions remain cache keys. Content owns game models and version/admission
constraints; Data owns source/artifact reads and projects game records into search
fields. Search owns format, matching, ranking, index build/restoration, byte and
entity-set integrity checks, provider cache and fallback. Search does not import
Content, Data or App source. Content/Data integration retains registered-version
and entity/index membership validation on generation and consumption.

Wiki reads search resources from the published Wiki Datasets through its
Dataset reader and binds that acquisition; the shared Search
implementation verifies and executes it. Publishing maps search hits into knowledge
responses, stable cursors and public links. The
`/api/v1/catalog/agent/search` route retains V2 pagination and canonical Markdown
URLs. Workshop consumes that public API without a second index, proxy or renderer.

Wiki has two root layouts over one `WikiDocument` (`src/app/composition`):
`[locale]/layout.tsx` adds the site's shell, notifications, route-modal state and
agent tools; `(embed)/[locale]/embed/layout.tsx` adds only the host's theme, since an
embed loads as a cold document inside another site. Entry embeds get the Modal state
from their `(entry)` group.

The `(route-modal)` group keeps the parallel slot for Gallery, Rankings, Changelog
and Share; the root layout has no named modal slot. Gallery, Rankings and Changelog
use the shared `/modal/{targetVersion}/**` transport while showing canonical detail
URLs. Canonical `(.)` routes remain available for native intercepted navigation.
`src/features/modal` owns Wiki modal state, source mapping, content composition,
portrait prefetch and background/history behavior. `@daoyuan/modal` owns shared
frame/media/portrait/cover mechanics, focus/scroll/close lifecycle and the iframe
frame host, status view and lifecycle bridge; the iframe message and theme
protocol they speak belongs to `@daoyuan/embed/protocol/*`, which stays React-free. Wiki and Workshop keep
concrete routes, data, authorization and page actions; Terms Widget keeps scanning
and host mounting. UI remains neutral, and Wiki binds router/cache resources and
the configured image adapter (`platform/image/client`).

Cloudflare main-site CN restrictions include Workshop paths at the same ingress. See [geo redirect](../compose/spec/wiki-main-site-geo-redirect.md), [modal routing](../decisions/2026-08-06-gallery-canonical-intercepted-modal-routes.md), and [Wiki runtime](./wiki-cloudflare-runtime.md).

`src/app` contains framework routes and cohesive page-local implementation. Cross-route Wiki features live in `src/features`; platform bindings remain configuration and runtime integration. `DAOYUAN_WIKI_PLATFORM_PROVIDER` accepts only `cloudflare`; a missing or invalid selection fails the build. Cloudflare generates vinext `dist`, Cloudflare assets/cache/analytics and the Images binding.

Wiki keeps its default Worker entry uncached so access control and routing execute on every request. The generated `ResponseStoreBinding` and public immutable-image `WikiImageBinding` entries enable Workers Cache; the image entry reuses canonical URL validation and transformation. [Wiki runtime](./wiki-cloudflare-runtime.md#61-image-delivery) owns the image-cache contract and verification.

### 4.2 Workshop

`apps/workshop` owns `/workshop`, `/workshop/**`, `/workshop/api/**`, and `/workshop-static/**`, using `assetPrefix=/workshop-static`. The zone admits requests only when `DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"`, before authentication, route execution, or provider I/O; otherwise direct origin also returns 404.

Workshop builds only for Cloudflare, using vinext/Vite and Cloudflare Workflows. `DAOYUAN_WORKSHOP_PLATFORM_PROVIDER` stays an explicit build selection that accepts only `cloudflare`; the Vercel target and its Workflow DevKit path are [retired](../decisions/2026-10-20-retire-workshop-vercel-target.md). Cloudflare preparation still deletes a stale generated `/.well-known/workflow/**` tree left by older Vercel builds and registers no WDK handlers. Disabled local verification may use an empty trust root only when the zone is disabled and both Registry trust-root and public Blob inputs are absent. Enabled builds fail for missing, invalid, or mismatched inputs.

Deployment CLI arguments explicitly select provider and `preview|production`; ordinary builds read no platform token, publish nothing, and run no Neon migrations. Root `workshop:deploy:{prepare,publish,check}:cloudflare:<target>` and `workshop:deploy:cloudflare:<target>` own orchestration. [Workshop runtime](./workshop-cloudflare-runtime.md) owns its lifecycle and secret boundaries.

Production Workshop uses the existing managed RDS PostgreSQL 17 instance through its stable, cache-disabled Production Hyperdrive binding. Preview and local development retain Neon. Production operator commands use the configured owner connection; the Worker uses its runtime role with verified TLS and mTLS. The [Production PostgreSQL migration record](./workshop-postgres-supabase-migration-spec.md) owns the 2026-10-22 transfer/cutover evidence and remaining native recovery limitations. The 2026-10-31 [release runbook](https://github.com/1zumIQ/abyss-of-the-dao/issues/393) records RDS as the Production maintenance target; verify the actual target and journal before operations. Business migration history and existing Auth, R2, Redis, and Workflow contracts are preserved.

`DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` is an explicit environment-specific canonical HTTPS origin without path/query/fragment/trailing slash. Runtime cannot infer it from a token, Store ID, or object URL. Pure URL/pathname identity is package-owned; current App adapters must reuse that owner without granting storage I/O to Domain. Configured Blob origins and credentials remain App inputs.

Exact entry embeds at `/workshop/embed/packages/[packageId]/releases/[version]/entries/[entryId]` use the separate `(embed)` group and read-only `modal-entry` composition. They pin and verify Index, exact ReleaseDocument, and a single entity before encoding ModalAsset v4. Their complete static closure excludes writes/CAS, Publication, Draft, executable Validation, Worker/WASM, Tavern apply, and database mutation. Production embeds the verified body in HTML and RSC and refreshes both through [Registry tags](./workshop-cache-invalidation.md#scope-contract-and-tags). Preview and development keep the authenticated browser read. Shared path builders live in `@daoyuan/content/workshop-identity`.

Wiki owns OAuth and Cookie issuance; Workshop verifies principals locally. Primary `__Host-` Cookies never become cross-subdomain Cookies for debugging. Production direct-origin mutation fails closed. The explicit Development/Preview exception accepts same-origin mutation and manually injected environment-valid Cookies; read-only `/workshop/api/auth/session` exists only there and grants no page/data/mutation access. Its introspection alone bypasses the access flag; zone, identity, penalties, RBAC, and capability checks remain.

Administration documents require primary Cookie and send one CSP with `frame-ancestors 'none'` plus `X-Frame-Options: DENY`. Main-site routing preserves those headers. Embed management links open an isolated top-level page with `noopener noreferrer`; embed Cookie is never promoted by messages, URL grants, copying, or relay. Missing primary identity uses constrained Wiki login and exact `returnTo`.

The materialized Registry reader supplies [public release browsing](./workshop-cache-invalidation.md#exact-release-browsing). Package and exact release pages share their first content projection with the exact `/browse` endpoint. The browser checks the view against its pinned Index and requests individual pages, details and searchable text. Only the server needs a full ReleaseDocument to serve those reads.

Consumer configuration preview is browser-owned and anonymous. Cards, LocalSnapshot, actual SourceBinding values, body text, and proposals never enter APIs, server logs, or durable storage. One tab pins the signed Registry Index and shares one Worker/session across directory, detail, preview and configuration. [Local preview](./workshop-local-configuration-preview.md) fetches exact ReleaseDocuments according to its actual and proposed configurations. SSR may read its own current generation without binding the browser by lease, URL, Cookie or server session.

Private `.dymod` delivery belongs to Registry: current authority, capability Envelope, subject limiter, counts, private-object facts, and signer. The canonical first hop returns a short-lived capability with 200; the browser independently reads Blob without Cookie/Auth/DPoP headers. Exact method rules, `50/10s` edge cost limits, environment-isolated emergency controls, dry-run/sync/readback tooling belong to Workshop.

Workshop has no `modules/*` directory: every business capability lives in its
package, and `src/platform` holds only configured bindings.

Normal builds consume committed WASM and generated resolver-profile metadata without installing Rust. The Rust kernel is the profile authority; bindgen emits the pure metadata entry used by TypeScript schemas, and WASM parity tests cover the shared limits. Package migration
preserves SQL fencing, atomic admission, public Registry authority, database lineage,
server/browser separation and all [shipped contracts](./schema-evolution.md).

### 4.3 Scripts

`apps/scripts` owns `/scripts/**`, `/scripts/api/**`, `/scripts-static/**`, `assetPrefix=/scripts-static`, configured build entrypoints (`src/entrypoints`, which bind build-time origins, release and build identity), esbuild/Vite assembly, fixture delivery and composed-artifact/performance checks, and R2/CDN release/promotion/purge. `@daoyuan/tavern-runtime` owns the Tavern host/controller, bootstrap and the public `DaoyuanWorkshopAPI` (`open`, `getEntry`, `getImages`); `@daoyuan/terms-widget` owns the Term Widget; `@daoyuan/character-creator` owns the Vue character creator; `@daoyuan/applause/widget` owns the Applause Widget elements, gestures and embed lifecycle. Character Creator's behavior E2E lives in `packages/character-creator/e2e`; Tavern Runtime's native install/restore E2E lives in `packages/tavern-runtime/e2e`. These suites consume built artifacts and isolated fixture manifests, without importing App build or fixture code. Scripts retains the build CLI, fixture startup/seeding and the Character Creator authentication-return composition suite, which verifies Auth, the Workshop consumer bridge and the compiled artifact together. Each package owns its own message catalog. Host locale detection belongs to `@daoyuan/i18n/browser`, neutral host-embedding mechanisms to `@daoyuan/embed/host/*`, the host-theme observer to `@daoyuan/embed/protocol/host-theme`, and the constrained external Auth host bridge to `@daoyuan/auth/external-auth-host`.

`DAOYUAN_SCRIPTS_ZONE_ENABLED` must equal `true`; disabled business/static/function paths return 404. Enabled fixture assets are anonymous, read-only, no-store, and noindex. Builds/deployments never publish CDN assets.

Immutable `/scripts/{channel}/releases/{releaseId}/**` uses one-year immutable cache. Mutable `/latest/**` requires browser revalidation and allows at most one day at the edge. Repository-managed Cache Rules make all file types, including JSON, eligible and respect origin TTL. Publish must purge channel latest after writes, then verify public query-free bytes, Content-Type, and Cache-Control; failure means release failure.

Preview diagnostics are a loader variant using the same runtime. Terms Widget owns the Preview loader run through `@daoyuan/terms-widget/loader/preview-diagnostics`, including display-window selection, diagnostics mounting, concurrent-run coalescing, retry and failure settlement. The Scripts entrypoint only binds its window and runtime/index delivery URLs. Both readable/minified Preview loaders contain its marker; prod loaders exclude diagnostics. Build and pre-write publish checks enforce this. Diagnostics remain local to the host document and never upload chat bodies.

The [compatibility matrix](./compatibility.md) records browser requirements, host restrictions and verification limits. Shared embed capability primitives report engine facts; each script owns requirements and failure behavior. Diagnostics cannot become authorization or compatibility evidence.

Term Widget merges accepted Workshop entry revision into its existing Wiki matcher/registry/popover. Same API identity/revision is a no-op; absent, invalid, rejected-origin, failed, stale, or uninstalled API removes only Workshop records. Literal primary keys/display names participate; secondary keys, bodies, and Regex do not. The [Widget](../compose/spec/workshop-installed-entry-api-term-widget.md#widget-projection) and independent Workshop package pages share the Wiki publication answer and entry selection in `@daoyuan/domain/wiki-package-publication`.

Fixture deployments materialize prod and preview assets, but only the channel matching `VERCEL_ENV` embeds its own `.dymod` trust-root registry. The other channel has an empty root. Explicit release builds only its selected channel and resolves environment, Scripts `.env.{channel}.local`, then Workshop `.env.cloudflare.{channel}`; missing registry fails before build. Optional Sentry is a manifest asset loaded only with current user consent; absence of a DSN leaves local diagnostics. [Schema evolution](./schema-evolution.md) governs all cross-release readers.

### 4.4 Check IP

`apps/check-ip` is independent and outside Multi-Zone rewrites. `@daoyuan/ip-badge/server` owns the complete badge capability: request interpretation, address normalization, SVG construction, failure diagnostics and their behavior tests. The App keeps only the root route that delivers it, the Worker entry and deployment configuration, with a route delivery test. `https://check-ip.mayuworld.com/` renders a request-specific Shields SVG for observed exit IP/country. `ipaddr.js` validates IPs and `badge-maker` generates SVG. Platform adapters trust Vercel geolocation headers or marked Cloudflare requests (`CF-Connecting-IP`, `CF-Connecting-IPv6`, `CF-IPCountry`). This self-diagnostic result is never an authorization/rate-limit/audit fact; no Cookie, persistence, external IP database, or app-source imports are involved. Success/failure are displayable SVG with no-store, noindex, cross-origin image embedding, and nosniff.

Production is Cloudflare Worker `daoyuan-check-ip`; the historical Vercel project holds no production domain. There is no Preview Worker. `daoyuan deploy check --target production --worker check-ip` is the dry run; write deployment needs explicit authorization.

### 4.5 App Router and route shells

Server pages/layouts parse params, invoke their App-owned or package-owned feature operations, and translate outcomes into framework responses or not-found handling. Dedicated page queries and views may remain together in the App; shared-capability policy stays with its package owner. Exact interactive leaves declare `"use client"`; serializable DTOs and `children`/slots cross that boundary. Mount a package read/provider in a persistent layout only when every child needs that lifetime.

App layout assembly binds pathname/navigation/links and mounts feature views and state providers from their owners. Wiki preferences and navigation history live with its App features; Auth retains its shared implementation. Layout placement determines the mounted lifetime without transferring state ownership. Workshop Client supplies feature-independent infrastructure/controls and receives feature children/actions rather than importing feature implementations; page-specific editors, graphs, Worker/WASM, Markdown runtime, or other heavy capabilities must not enter unrelated root closures.

Routes import concrete behavior owners directly. A leaf is an import boundary, not a required service/runtime/factory layer. Complete non-type static import closure determines compliance. Ordinary reads exclude unrelated execution/build, Registry mutation, native normalization, maintenance, Tavern control, editor, and Worker/WASM. Share primitives, not duplicate behavior implementations or narrow-named broad barrels. Register exact public entries at genuine strict or runtime boundaries in the owning workspace's `module-boundaries.ts`, then run full graph validation. Same-App features, shared modules and their tests may import concrete local leaves without public-entry barrels or per-feature edge registrations. This allowance does not cross an App boundary: package-to-App and cross-App imports, including type-only imports, remain forbidden. Package exports and strict runtime entries retain their entry policy; local feature cycles and complete client closures remain checked for server-only dependencies. See [workspace-owned boundary registries](../decisions/2026-10-25-workspace-owned-boundary-registries.md).

Performance decisions distinguish warm transfer, cold/new deployment transfer, and refresh execution/hydration. Do not refactor shared root infrastructure merely to reduce cached navigation downloads. Establish graph and fresh-production-build gates for proven coupling.

## 5. Zone routes and domains

Default local ports are Wiki 3000, Workshop 3001, Scripts 3002, Check IP 3003, Notifications 3004; `DAOYUAN_DEV_PORT_OFFSET` shifts all of them. Matching listeners identify themselves with `X-Daoyuan-Zone: wiki|workshop|scripts|check-ip`; the notification Worker has no pages and sets no zone header. `/api/notifications*` on the main origin routes to it, ahead of Wiki's Custom Domain.

| Environment | Wiki origin | Workshop entry |
| --- | --- | --- |
| Preview | `DAOYUAN_PREVIEW_ORIGIN` | same origin `/workshop` |
| Production | `https://daoyuan.mayuworld.com` | same origin `/workshop` |

Wrangler environment routes are authoritative. Workshop-specific paths dispatch to its Worker, without app-source imports or application proxy. Browser `workshopOrigin`/`appOrigin` uses the main origin without `/workshop`. Creator production builds use `--workshop-origin https://daoyuan.mayuworld.com`; the bridge is `/workshop/embed/opening-presets`. Earlier Workshop/Scripts subdomains are historical upstream topology, not current browser-entry addresses. Scripts CDN independently uses `https://cdn.daoyuan.mayuworld.com`.

`@daoyuan/content/zones` owns the zone URL space: `ZONE_PATHS` gives each zone other than the Wiki its base path and asset prefix (Workshop `/workshop` and `/workshop-static`, Scripts `/scripts` and `/scripts-static`), and `zoneOfPathname` names the zone that owns a main-origin path: one of those prefixes or a path below it. The Wiki serves every other path except `/api/notifications`, which Notifications owns in `NOTIFICATION_PATHS`, and `/api/og`, whose paths `@daoyuan/sharing/domain` owns; since Workshop's Worker routes (`<host>/workshop*`) claim every path that begins with `/workshop`, no Wiki route begins with it. The entry has no dependencies, so proxies import it. The Wiki Proxy, its Cloudflare zone proxy and Vite development proxy, Workshop's development asset base, the Wiki's links to the Workshop and `workshop-identity`'s paths of the Workshop pages other zones request derive from it: the package and release pages, the entry and opening-preset embeds and the embed status paths, which Character Creator, Registry, Terms Widget and Workshop itself import from there. Copies that Next or Cloudflare must read as literals are compared with it in tests: the Wiki Proxy matcher (`src/proxy.test.ts`) and Workshop rewrites (`zone-rewrites-build-config.test.ts`); Workshop's Worker routes, `assetPrefix`, image path, `_headers` rules and route-tree roots (`tooling/build/zone-paths.test.ts`); and Scripts' `assetPrefix`, Proxy matcher and route root (`zone-headers.test.ts`). Content's test type-checks i18n's `basePath` parameter against it, because i18n cannot depend on Content. Routes inside a zone, such as Workshop's pages, APIs and Proxy matcher, keep their literal paths, which typed routes and their own tests check. Auth's Workshop return-path checks restate `/workshop`, because an Auth dependency on Content would rerun Auth's dependents on every Content edit. The Registry's object pathnames below `/workshop-static/registry/v1/` are the Registry snapshot contract, not zone paths: Domain's `registry/authority` owns the object prefix, the current pointer and discovery path, and the Index and opening-directory pathnames, and Blob, the Registry clients and publisher, Workshop's access proxy and the CLI take them from there. Workshop's discovery route directory and public bucket cache rule keep literals, which `tooling/storage/registry-object-paths.test.ts` compares with it; Database's frozen check constraints restate the prefix.

Canonical/share/metadata/sitemap URLs use Wiki's user domain. Scripts has no canonical or sitemap entry. Page links use `@daoyuan/ui`: `PageLink` (Next Link) within a zone and `DocumentLink` (an ordinary anchor) across zones or from a surface without a router. A control that opens a page without being a link uses `usePageRouter`, and a page that redirects to another uses `redirectInLocale` from `@daoyuan/i18n/redirect`. All of them write the address of the rendered locale on pages that address it, so their callers write public paths.

Cloudflare production ingress is active. `dev-cf` is the GitHub default branch and integration trunk; its connected Wiki/Workshop Workers Builds projects update Preview. Connected Production projects use `main-cf`; merging an explicitly authorized release PR from `dev-cf` to `main-cf` triggers matching Production builds. Existing Vercel deployments remain historical and receive no formal-domain traffic. These facts do not authorize push/deploy or mutate Vercel settings.

CF Wiki's local loopback exception can compose explicitly enabled Workshop rewrites. Scripts has no deployed Worker; CF Wiki proxies anonymous GET/HEAD for `/scripts/**` and `/scripts-static/**` only to an enabled loopback Scripts origin in local development, otherwise 404. Deployed Wikis therefore serve no Scripts paths; published scripts load from the Scripts CDN. Neither zone enters Wiki readiness/runtime dependencies.

## 6. Shared packages

Packages may serve a single app under the capability rule above. The [package inventory](#package-inventory) records each package's implemented ownership; target boundaries are defined in the [capability-package specification](./capability-package-boundaries.md).

`packages/*/package.json` and boundary policy own the complete current export lists. No root barrel substitutes for those explicit entries.

I18N resolves the request language at each app's Proxy: a validated explicit `daoyuan.locale` Cookie takes precedence over supported `Accept-Language` preferences, with English fallback. Public URLs remain unchanged. Wiki rewrites `/v54` to `/en/v54` or `/zh/v54`; Workshop keeps its zone prefix and rewrites `/workshop` to `/workshop/en` or `/workshop/zh`. HTML layouts live below `[locale]` and use that validated route parameter for `html.lang` and the first client render. In-app navigations keep the mounted `[locale]` layout, so `RouteLocaleProvider` in `@daoyuan/i18n/address` reads the locale of each later render from the route params instead of the layout's own. Static pages never read request APIs to choose a language. Existing API, Markdown, asset, authentication, and zone boundaries continue to use their public paths.

Locale rewrites change the static render identity, so each language shares HTML/RSC and ISR results across visitors. The current vinext Response Store includes the rewritten route and params in its cache identity and regeneration payload. Proxy changes only the route destination, not request headers: request-header overrides would bypass shared response caching. Proxy response `Vary` accounts for language negotiation at the public URL. Revalidation uses the locale-bearing route patterns to invalidate both languages. Client language changes persist the explicit preference and refresh the app router, clearing prefetched navigation results before requesting the new language at the same public URL.

Native Next typed routes discover the internal locale paths. Small app-owned navigation type boundaries validate the corresponding internal page against those generated types while returning the original public URL; they do not wrap navigation or maintain another route inventory.

The locale Cookie is the sole durable language preference. I18N is unshipped, so the previous localStorage envelope, migration script, reload path, and versioned events have been removed without compatibility readers. A same-document event updates browser consumers; blocked Cookies retain only the current page's choice. Wiki and Workshop retain the shared settings dialog's Language section. Interface/legal copy lives in typed translation catalogs; authored content is unchanged.

`next-intl` owns request negotiation and locale rewrites of unprefixed URLs with `localePrefix: 'never'`. An explicit locale URL (`/zh/...`, `/workshop/zh/...`) bypasses it: `@daoyuan/i18n/middleware` renders that locale as is, without a redirect, a saved preference or `Vary`, so crawlers and link previews read Chinese at its own URL ([decision](../decisions/2026-11-30-locale-addressed-urls.md)). English stays unprefixed and is the `x-default`. In the browser the address follows the language and is never read for it: a page shows its render's locale, a language chosen in Settings replaces that at once until a render answers in it, and `LocaleAddress` then moves a top-level page's address to the locale it was rendered in; `localizedPathname`, `localizedHref`, `localeAlternates` and `localizedSitemapEntries` in `@daoyuan/i18n/routing` build those addresses, links, each page's canonical and `hreflang` metadata and its sitemap entries. Its middleware-only adapter gives Workshop a request-local `/workshop` base path without changing the app's public route or asset configuration. The shared Cookie uses `Path=/`. Pages receive locale from route params, so the adapter removes next-intl's redundant request-header overrides before dispatch: vinext otherwise bypasses its shared response stage. Existing typed messages and the framework-neutral browser API remain available to React, Vue and Scripts; no next-intl request-config or translation-provider migration is required. App navigation normalizes internal pathnames before interpreting them because native Next prerendering can expose the rewritten path while hydration exposes the public URL.

RSC payloads carry both languages for interface copy, so a saved language change updates the page immediately on the client. The following `router.refresh()` only brings metadata, params and navigation caches up to date with the new Cookie. The shared vinext patch leaves the `[locale]` value out of client state keys, so this refresh does not remount the page or close the settings dialog. Both apps disable streaming metadata, so React replaces the previous title and description in `<head>`.

Shared UI owns appearance and neutral contracts. Feature state, data loading, trust/link policies and feature layout belong to their complete App or package owner; concrete router/HTTP/Cookie/environment bindings remain App delivery. JIT source exports do not generate `dist`. Components own neutral CSS; feature variants/styles stay with their App or package owner. App global styles only assemble the consumed styles and document frame. `cn()` merges shadcn classes. Window virtualizer and random seed primitives share browser lifecycle only; consumers own score/tie-break/order/measurement and SSR fallback.

Catalog Search uses three independent character/lore/fortune scopes with the same document contract and Orama/substring closure. Workshop Registry Search only wraps its pinned Index in substring provider and never reads Catalog artifacts. Build-time pinyin stays in Data; `pinyin-pro` does not enter shared search browser closure.

The shared Workshop entry-index protocol contains only current controlled/enabled Character/Worldbook identities, metadata, and primary keys. It excludes body, secondary keys, Regex, bytes, Registry locator, mutation, and session data. Lightweight identity/image-limit leaves keep SemVer, Host, content runtime, and artifact verifier out of term matcher bundles; reproducible baseline/metafile gates prove this.

### Package inventory

<details>
<summary>Game data, rules and search</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/content` | Game versions, characters, lore, fortunes, terms, permanent applause identity and content-specific models and constraints |
| `packages/data` | Game inputs, base-card source exports, content generators, committed generated data and server loaders |
| `packages/card-data` | CardManifest data, character pools and opening data derived from the base-card exports |
| `packages/domain` | Mod/DLC, CardManifest, Registry, Tavern and opening-preset models, protocols and foundational operations |
| `packages/schema` | Unicode text boundaries, RFC 8785 canonical JSON, versioned Envelope primitives and the public Discord avatar URL contract shared by Auth and Registry snapshots |
| `packages/rules` | Shared judgments, checked Tavern projection, transport verification, card-manifest integrity and opening policies |
| `packages/rule-engine` | Code-owned ordered rulesets, scoped bindings, sync/async execution and severity counts |
| `packages/search` | Query/matching/ranking, index build and restoration, search document formats, resource validation, provider cache and fallback. Data supplies game-content projections and admission |

</details>

<details>
<summary>Wiki, Tavern, publishing and notifications</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/tavern-runtime`<br>`packages/terms-widget`<br>`packages/character-creator` | Tavern host runtime, Term Widget and Vue character creator. Scripts binds and delivers them |
| `packages/applause`<br>`packages/sharing`<br>`packages/publishing` | Applause (including its HTTP handlers and the Wiki embed client), share links, landing and OG images, and Markdown/agent publishing and knowledge search. Wiki composes them |
| `packages/world-map` | World map location selector: the atlas of lands, places and distances taken from the latest lore, its artwork with the programs that make it (`tooling`), and the `WorldMap` UI. The Wiki's version galleries filter characters with it |
| `packages/term-popover` | Term popover element, its host mounting and the term-linking Markdown section shared by the Wiki and the Term Widget. Content keeps the term models and matching |
| `packages/notifications` | Notification contracts, Worker backend, notification center UI and notification management (HTTP adapter, page, form and client). Wiki and Workshop mount the center |
| `packages/wiki-authoring` | Reads current selections, projects Datasets and the catalog into Workers KV and retains keys. See the [Wiki Datasets design](./wiki-datasets-and-workshop-publishing.md) |
| `packages/ip-badge` | IP badge request interpretation, address normalization, SVG construction and failure diagnostics. Check IP binds its route |

</details>

<details>
<summary>Workshop authoring, review and publication</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/editor` | Draft changes, read models, queries, commands and repositories. Dashboard, creation flow, editor workbench, reusable components and local checks. Workshop binds the validation catalog |
| `packages/previewer` | Workshop local configuration preview including models, Worker runtime, graph UI, the Rust/WASM resolver, and the preview session, panel and Tavern client. Workshop composes auth, Registry bytes and the configured Worker |
| `packages/validation` | Workshop validation snapshots, rules, report settlement and trusted catalog acquisition. Workshop binds the Workflow |
| `packages/review` | Workshop review contracts, diff and baseline reads, queue and submission reads, the atomic decision and publication admission, and review views. Workshop binds the validation catalog and Publication starter |
| `packages/script-review` | Advisory analysis, attempt admission, failures and private reports. The workflow runs JS-X-Ray, webcrack, classification and Agent review. Review pages display the results |
| `packages/agent-runtime` | Script Review and Wiki summaries share conversation correction, turn restarts, model retries, settings, Agent SDK publication and sandbox contracts. Workshop binds Cloudflare |
| `packages/publication` | Release models, repositories, fenced artifact and asset execution, retries, recovery, cleanup and Workflow steps. Workshop binds signing keys, Blob and image verification |
| `packages/registry` | Workshop Registry contracts and presentation, verified consumer client, materialized reads, private downloads, rankings, snapshot publication and browsing/release views. Workshop binds the configured origin and keys, Queue, CDN purge and HTTP adapters |
| `packages/release-presentation` | Registry and Review share Markdown, README views, galleries, badges, themes, entry, style and opening-preset previews, inventory, source pagers, labels and styles. Editor reuses opening fields and tags. Script Review reuses safe Markdown |
| `packages/assets`<br>`packages/blob` | Workshop upload/attachment/normalization/maintenance operations, and the object-storage layout, ports and R2 configuration. Workshop binds the R2 buckets |

</details>

<details>
<summary>Workshop client, access and administration</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/workshop-client` | Workshop scoped data plane, browser JSON contract, auth/embed coordination, route failure reporting, the access gate's state views and shell views receiving App navigation, search and notification slots |
| `packages/workshop-governance` | Workshop identity/RBAC, access policy and moderation, which other capabilities authorize against. It renders nothing |
| `packages/workshop-administration` | Workshop administration console including management frame and views, contracts, routes and administration server operations over Governance's policy. Workshop composes Registry, Assets and Publication operations |
| `packages/database` | Workshop PostgreSQL schema, migration history, executor/transaction mechanisms, cleanup outbox, lineage tooling and the PGlite test harness. Workshop binds the connection and operator commands |

</details>

<details>
<summary>Shared UI, embedding and browser tools</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/ui`<br>`packages/config` | Shared design tokens, UI primitives and engineering configuration. See the [design system](./design-system.md) |
| `packages/i18n` | Shared English/Chinese locale and message primitives |
| `packages/modal` | Shared content-detail frame, media, portrait controls, mobile cover and the iframe frame host, status view and lifecycle bridge over Embed's protocol. Concrete routes, data and authorization remain with their owners |
| `packages/embed` | React-free iframe message and theme protocol and business-free host-embedding mechanisms. Depends on Schema alone |
| `packages/webmcp` | Progressive browser WebMCP tool registration on one host per document and its cleanup. Decodes input and describes results with the owning Zod schemas |

</details>

<details>
<summary>Authentication, networking, storage and diagnostics</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/auth` | Browser contracts, coordinator, external-auth bridge and consumer-subject key. Session, principal and DPoP verification. Wiki issuer and consumer, Discord OAuth, grants, Redis repositories and Auth client |
| `packages/redis` | Redis REST configuration, Upstash clients, the shared site request quota, command contracts, Lua rendering and deadlines |
| `packages/cache` | Disposable JSON cache contracts and Cloudflare Cache API storage. Capabilities own keys, schemas, freshness and failure policy |
| `packages/http` | Delivery-neutral request mechanisms including bounded bodies, strict JSON bodies, origin parsing and browser-write attestation over the origins a delivery trusts |
| `packages/crypto` | Reusable SHA-256, Ed25519 verification and signing, and native P-256 operations with their native or fallback selection. See [compatibility](./compatibility.md#cryptography-ownership) |
| `packages/cloudflare-waf` | Shared Cloudflare WAF fingerprinting, rule planning, client and phase synchronization |
| `packages/effect-kit` | Promise and callback runners preserve failure identity, spans and cancellation. Reporters flatten `Cause`. Also owns scoped DOM listeners, timed React work, `TimerPort` and virtual clocks. See [writing code with Effect](../development/effect.md) |
| `packages/monitoring` | Health, readiness, Bearer checks and browser Sentry policy. Failure IDs, headers, Ray IDs, `daoyuan.*` tags, request context, tracing and failure phases. Apps read the environment |
| `packages/workshop-observability` | Workshop failure contract, sanitization, consented browser failure channel and server failure logging. Workshop binds the Sentry SDK, and Workshop Client holds the route error screen's reporting hook |
| `packages/wiki-observability` | Wiki server failure logging and request-error records, consented browser failure channel, route failure reporting and Sentry event sanitizer. Wiki binds the Sentry SDK |

</details>

<details>
<summary>Source files and generated data</summary>

| Data | Path |
| --- | --- |
| [Exact cards and provenance](../../packages/data/data/cards/README.md) | `packages/data/data/cards/<coreVersion>/source.json` |
| Wiki series | `packages/data/data/catalog/versions/<version>/{term-summaries.json,images.json,cover.png}` |
| Shared catalog inputs | `packages/data/data/catalog/{character-overrides.json,extraction-settings.json,image-assets.json}` |
| Permanent applause identity | `packages/content/src/character/registry/character-registry.json` |
| Generated catalog, the source of the builtin Wiki Datasets | `packages/data/generated/catalog/<version>` |
| Public registry | `packages/data/generated/public/applause-character-registry.json` |
| Ignored Scripts assets | `apps/scripts/public/scripts/<channel>/latest` |

</details>

## 7. Auth

Wiki remains the deployed issuance authority for OAuth, PKCE, primary/embed Cookie, grants, external/DPoP attempts and token minting. Auth owns the complete implementation and repositories: `@daoyuan/auth/wiki/*` holds the runtime config schemas, session Cookies and tokens, Discord OAuth (state, PKCE, exchange, start/callback orchestration and the callback pages), the DPoP consumer, embed session and external embed attempts with their Redis repositories, and the Auth client. The Wiki App owns its sign-in dialog, so Auth depends on no UI workspace. `platform/auth` binds the Wiki's Redis store opener for each repository's operation deadline, the provider no-store headers, the route wrapper with browser-write attestation and the environment-backed config readers. `@daoyuan/auth/browser` is one shared typed coordinator with pure policy, narrow adapters, exhaustive failure presentation, and a public facade; it has no React/Next/UI, provider secrets, Redis, app source, Workshop identity/RBAC, or server-only closure.

Session config decodes an explicitly supplied environment. Server exports verify current session/JWE and registered policy/token/proof with narrow replay/clock ports. Unknown versions fail closed. Old legal/session claims require reauthentication through Wiki Cookie lifecycle rather than retained secrets.

Primary valid Cookie wins over valid embed even for different subjects; fallback occurs only when primary is absent/invalid. Reads neither compare profiles nor write Cookies. Explicit adoption copies verified primary into the current embed partition only. DPoP applause/artifact-download authorizes its registered consumer operation, never Workshop actor/high-risk mutations or Blob itself.

Workshop embeds share the main-site browser origin. Login resumes through the facade without replacing the document; host capability is bound to exact frame/source/origin and revoked on session/recovery/uninstall. Capability request recovers delayed subscriptions only with an updated host; historical announcements/readers remain. [Discord Auth](./discord-auth-spec.md), [DPoP](./auth-dpop-v2.md), and [schema evolution](./schema-evolution.md) own the detailed matrix.

Workshop Governance owns Workshop identity/RBAC, including its repositories, and Workshop Administration its management views; the App binds request verification and configured identity resources. Profiles have a nullable, unique text `discord_account_id`; server-side lookup prefers the verified Discord ID, then falls back to the existing lookup HMAC. New profiles write both identifiers, and existing identity maintenance/write transactions fill a missing Discord ID from the verified session; ordinary reads remain read-only. Successful new Mod/DLC submissions therefore have a bound author ID, while historical queued tasks continue without requiring one. Profile and public publisher IDs are unchanged. Lookup rotation stages new retained key across all old-active instances before switching active; rollback retains both until lazy migration completes. Lookup and publisher HMAC active keys must not rotate in one rolling deployment. Session secret, lookup keys, publisher HMAC, and signing seeds are four independent 32-byte categories with constant-time cross-category non-reuse checks. Ed25519 retains at most seven retry-only private seeds; remove one only after its frozen publications terminate, while public keys remain.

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

Use `pnpm dev` (`daoyuan dev start`) for all Cloudflare zones, or `daoyuan dev start --zone <zone>` for focused zones. Reuse matching listeners first. `daoyuan dev start` runs a non-deployed launcher (`tooling/dev/run-development.ts`) that composes zone environment and forwards to Turbo; `DAOYUAN_DEV_PORT_OFFSET` shifts all zone/inspector ports and local origins so a second worktree can run concurrently. Cloudflare development wrappers invoke the Vite development CLI with `--host` at the same configured ports/environment; vinext supplies framework runtime through Vite rather than the retired vinext `--hostname` option. Zone topology is unchanged. The root `build` defaults to Cloudflare; `build:cloudflare` validates the active target.

The [builds and validation](../development/verification.md) section owns the `check`, `check:affected`, `check:related` and `check:ci` mechanics. Type-aware checks include tests through `tsconfig.test.json` where production configs exclude them. Root checks keep tooling/E2E in ordinary owned Turbo tasks. Capability behavior suites and dedicated browser fixtures live with their package under `e2e`; Workshop retains multi-capability composition and runtime fixtures, while root `e2e` retains App acceptance and cross-zone flows. `@daoyuan/config/testing/browser-fixture` owns the shared static React server and CSS compiler. Package browser fixtures may import their own private source without adding production exports; cross-workspace imports still use explicit exports.

Dev, release, publish, remote synchronization, migrations, and real-provider tests are never cached. Deterministic build/data/script/typecheck/lint/unit/validation can be cached. Ordinary builds use commit timestamp or `SOURCE_DATE_EPOCH`; only explicit release uses wall-clock identity. Transit excludes stylesheets (`src/**/*.css`, CSS modules included): TypeScript types them through ambient wildcard declarations, no lint rule reads them, and Vitest replaces each with an empty module or a class-name proxy keyed by file name, so a stylesheet edit reruns typecheck, lint and unit tests only in its owner. A no-op `stylesheets` chain (`dependsOn: ["^stylesheets"]`) carries them instead; `build:cloudflare:compile` and every browser suite whose fixtures load stylesheets depend on it, and scriptless `^build` nodes hash them for App builds. Graph validation fails on an imported stylesheet that does not exist, because Vite and esbuild in dependent suites still resolve it. Wiki's built-cache suite (`test:built-cache`, run by `pnpm test:e2e:wiki-built-cache` in the full gate) depends on `build:cloudflare:compile`, the compilation Workers Builds runs: that task's hash carries the Worker's sources, stylesheets, environment files and `CLOUDFLARE_ENV`, and the suite hashes its runner, its Workshop Dataset fixture and the root Playwright spec and configuration it runs, so preview and default-target artifacts never share a cache entry.

The root `turbo.json` defines a task only when its definition applies to every workspace that runs it; every task is also a scriptless node in the other workspaces, so a root definition reaches each of them. A task that one workspace runs, such as Scripts' `build:script` or Wiki's `test:redis:provider`, is defined in that workspace's `turbo.json`, which extends `//`. Settings for one workspace's run of a shared task go in its `turbo.json` as well, with `$TURBO_EXTENDS$` to append to the root list, since a workspace list otherwise replaces the root list.

Registry commits publication and metadata inputs before Queue wake-up. One environment-local Queue consumer owns the pointer switch and PostgreSQL finalization. The existing two-hour maintenance repairs missing wake-ups and requests descriptor renewal through the same Queue. Rebaseline alone initializes an empty Registry under persistent read-only fence, verifies Worker/Queue configuration, waits for a signed exact snapshot and probes before releasing. Standalone reset/rebuild commands are retired.

Current Cloudflare maintenance uses separate asset expiry, asset GC, publication cleanup, Script Review report cleanup, and Registry metadata queues. The two-hour Cron repairs pending outbox deliveries and schedules Registry reconciliation. [Workflow reconciliation](./workshop-cloudflare-runtime.md#durable-execution-and-database) redrives committed pending starts and settles executions whose Workflow ended without a result, through each capability's own listing, settlement and start. Local config never proves remote Queue/hook/Registry availability.

Environment files use dotenv-compatible parsing and explicit precedence, never shell source/eval. Workshop database maintenance selects its target explicitly, isolates parent credentials, and keeps secrets out of logs and artifacts. The [database maintenance environment contract](./workshop-postgres-supabase-migration-spec.md#a4-database-maintenance-environments) owns configuration sources, supported commands, and failure behavior. Build/dev/request/CI/local verification never invoke this maintenance runner.

Deployment dry-runs are `daoyuan deploy check --target <target> [--worker wiki|workshop|notifications|check-ip]`; Check IP exists only in Production. Push, remote writes, migration/rebaseline, deploy, CDN release/promotion/purge, and production release each require explicit authorization.

## 11. Historical Vercel control plane

Only Scripts keeps Vercel configuration: `apps/scripts/vercel.json` denies unmatched branches, permits automatic Preview only for the legacy `dev` branch and disables `main` Production, and its local `dev:vercel` script runs `vercel dev`.

## 12. Verification and invariants

Vitest tests colocate by workspace with explicit imports/cleanup and owned setup. Shared setup responsibility lives in `testing/setup/**`; normal helpers use dependency tracking. Workflow orchestration and operation tests drive the shared publication and validation code with fake steps and mock only the business step-service port; Cloudflare Worker suites exercise the real Workflow entrypoints. Previewer owns Resolver tests; current App unit suites still include some extracted capability behavior and must move that coverage to the owner while preserving App delivery integration tests; root tasks execute the real cached suites under a resource budget rather than duplicate aggregates. Typecheck, lint and test tasks depend on a no-op `transit` chain, which carries upstream sources other than stylesheets into their cache keys without waiting for upstream tasks; browser suites and the Cloudflare compile also follow the `stylesheets` chain (§10). Every configuration runs under the shared console guard, and a test that exercises a failure captures and asserts the log line it expects.

`verify:local` runs production audit, full checks, database/schema/current-lineage, Resolver drift, focused navigation, the capability browser suites, the Tavern transport regression, Cloudflare builds with emitted-graph constraints, the workerd probe of every wrapped Worker export, and Cloudflare HTTP/production browser flows. The HTTP and public browser regressions share a freshly built Cloudflare fixture and signed Registry data in isolated local storage. The native lint toolchain smoke runs last and serially through `test:smoke:native-lint`; unit checks exclude it so its source fixtures do not overlap the other tests.

Cloudflare build plugins join route client-boundary reachability with emitted chunks and their static imports; dynamic imports remain deferred. [Continuous integration](../operations/ci.md) owns fast PR checks and parallel full verification on GitHub-hosted runners. Local hooks check staged files and commit messages. Workers Builds is an independent deployment control plane.

`pnpm report:change-surface` measures coupling as change surface: the production files a change touches, grouped by the boundary area that owns them, with tests, fixtures, tooling, configuration, registration files (each workspace's `module-boundaries.ts` and package entry maps) and lockfiles counted beside them. `--help` documents its modes and options. The command is report-only: the `Check` workflow appends a pull request's report to its job summary and never fails on it.

The `audit` comments in [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) record the high advisory exceptions and their removal conditions. Other unreviewed high/critical advisories block push. The gate performs no remote mutation.

Each workspace owns its strict/runtime entries, private areas, test-support entries and applicable relation policy in `module-boundaries.ts`; packages derive public entries from their exports map, while App source ownership is recognized across `apps/*/src` without forcing every local feature through a public entry ([ADR](../decisions/2026-10-25-workspace-owned-boundary-registries.md)). An App area marked `entriesFromImports`, such as Wiki's and Workshop's provider areas, takes its entries from the App's package.json `imports` map: every key whose target, under the Cloudflare conditions the import graph follows, lies in the area and in no more specific area. A pattern key such as `#workshop/provider/*` (onto `platform/providers/cloudflare/*.ts`) registers the pattern itself; graph validation expands it into the production sources of the area it matches, and those need no import from outside the area, since only removing the source removes them. Adding or renaming a provider under the pattern therefore edits neither file; exact keys remain for leaves a pattern cannot reach (Workshop's client leaves and its `cloudflare-development` and `workshop-node` selections, Wiki's provider leaves). Graph validation composes every registry. Lint loads only the linted workspace and its direct workspace dependencies, and its Turbo task follows them through `^boundaries`; build, typecheck, unit and transit tasks do not hash registries.

The unit suites of every Worker App (Wiki, Workshop, Notification Worker and Check IP) compare each Worker's `wrangler.jsonc` with its entry module through `@daoyuan/workers-builds/worker-classes`: every Durable Object, Workflow and container class and every declared export of each environment must be exported, counting exports the build appends, such as the self-contained Response Store adapter's, and every class the entry exports must be bound in every environment unless the Worker reaches it only through its own `ctx.exports`.

Use the narrowest behavioral test; browser tests prove framework/navigation/history/real-host semantics when local unit composition cannot. Full graph validation checks registered entry/runtime/domain/UI/route/widget boundaries; reviewers must additionally verify cohesive feature/capability ownership and removal of replaced implementations and forwarding entries; Turbo proves workspace/task independence. Final invariants are independent filtered builds, fail-closed disabled zones, no automatic CDN publishing, unique data ownership, explicit exports, neutral shared UI, and no app-source imports across delivery units.
