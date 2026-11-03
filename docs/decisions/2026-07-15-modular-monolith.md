# ADR: Reorganize the modular monolith around Catalog, Auth, and Platform

> Status: Superseded. Domain layering remains valid; the 2026-07-16 ADR owns package, build, Widget, and physical data layout.
>
> Date: 2026-07-15
>
> Stable specification: [Project structure](../architecture/project-structure.md)
>
> Successor: [Monorepo and Multi-Zones](./2026-07-16-monorepo-turborepo-multi-zone.md)

## Context

Technical directories scattered each business capability's entities, UI, server implementation, scripts, and delivery adapters. Ownership was unclear, deep imports crossed layers, and Widget/Auth depended backward on Applause. Character is a Catalog foundation; standalone detail, Gallery, and Modal compose capabilities. Making Character own full detail UI would force it to depend on Terms, Applause, Sharing, and Preferences.

Upstash use cases require different atomic operations (`SET NX EX/PX`, `GETDEL`, `HMGET`, Lua). Direct provider access duplicates infrastructure; injecting a universal Store expands business dependencies. A registered, buildable Catalog version is distinct from a published/default/latest version. Adding a Registry entry must not silently change selectors, default routes, Widget defaults, or `term-index/latest`.

Preserve URLs, APIs, Auth/session behavior, Redis keys/TTL/Lua, generated data, modal history/focus, Widget contracts, and release results. Missing deployment configuration must fail before production builds.

## Decision

### 1. Keep a single-package modular monolith

This original decision kept one package rather than pnpm workspaces. Catalog owns content and interaction; Auth is independent; Platform contains technical capabilities without business meaning; `app` contains Next.js route/composition adapters. Physical packaging is superseded by the successor ADR.

### 2. Separate Catalog foundations, capabilities, and surfaces

- `catalog/character` owns entities, queries, paths, and pure presentation primitives.
- `catalog/character-detail` owns canonical standalone detail composition.
- `catalog/modal` owns Character/Lore rendering, history, focus, gestures, loading, and lifecycle.
- `catalog/modal/embed` delivers Modal through an iframe without importing Character Detail.
- Gallery, Changelog, and Sharing own their opening adapters/context, not the modal shell.
- App Router parallel/intercepted route directories remain in `app`.

Standalone detail and Modal may share pure Character primitives but must not depend on each other's full page composition.

### 3. Expose only a minimal Auth principal contract

Auth exposes browser-safe client and server-only principal contracts. Discord subjects never enter browser contracts. `catalog/applause/server` reads `APPLAUSE_IP_HMAC_SECRET` and maps principals to account identifiers. Auth neither imports Catalog nor owns applause HMAC. Embed grants remain in Auth and may use `platform/redis`.

### 4. Make production builds validate configuration

Wiki runtime environment validation (`daoyuan verify env --app wiki`, formerly `validate:runtime-env`) precedes the full `pnpm build`, locally and in deployment. It validates required Auth, Applause, and Redis configuration and reports variable names/categories without values. Tests, typecheck, lint, data generation, and standalone Widget builds do not require production secrets.

The ordinary build validates configuration and builds without Redis writes. The original Vercel Preview/Production build used this command. Provider contract tests run explicitly before release against isolated Redis credentials; they never run as a side effect of artifact builds.

### 5. Provide complete Redis Store and narrow capabilities

Platform supplies a generic `RedisStore`, one Upstash adapter, and composable string/hash/script contracts with explicit atomic operations such as `setIfAbsentWithExpiry` and `getAndDelete`. Composition roots may construct the complete Store; business adapter constructors receive only required capabilities.

Platform owns transport, atomic commands, deadline/retry/telemetry primitives, Lua rendering, and script execution. Business modules own Repository ports, keyspaces, TTL policy, serialization/compatibility parsing, business Lua, and result mapping. Application code depends only on business Repositories.

### 6. Separate Registry from publication policy

`catalog/versioning` owns the Registry of buildable versions, ordered oldest to newest, and explicit `published`, `default`, and `termIndexLatest` policy. Public selectors derive from reversed `published`. Adding a version does not publish it, change defaults, or replace latest. Default and term-index latest evolve independently and must reference published registered versions.

### 7. Keep Widgets with their business owner

The original layout put Terms and Applause Widgets under their respective Catalog modules with separate entrypoints, tsconfigs, bundles, manifests, protocols, and release checks. Generic parent-window discovery and module injection belong to `platform/embedded`; the SillyTavern term bridge remains in Terms. Applause must not obtain generic capabilities through a Terms-owned helper. The successor ADR owns current physical Widget placement.

### 8. Separate data and operations by ownership

Static business inputs such as the Applause character registry originally lived under `data/catalog/applause`; Catalog build/validation scripts under `scripts/catalog`; side-effecting WAF/Redis operations under `scripts/operations/applause`. The successor ADR owns current physical paths.

### 9. Enforce dependencies at public entries

Validate public `domain`, `client`, `server`, `ui`, and `protocol` entries rather than only top-level directories. For example, Modal UI may consume Sharing UI while Sharing's opening adapter consumes Modal client; distinct entry directions must not be mistaken for a directory cycle. Ban aggregate barrels, cross-module deep imports, route-to-route imports, and cycles. The stable architecture specification owns the dependency matrix.

## Consequences

### Positive

Business code, tests, CSS, scripts, and Widgets have owners. Character foundations no longer own composed UI. Auth loses Applause configuration/mapping. Redis infrastructure is reusable while storage semantics remain cohesive. Registration and publication are separate, and tooling enforces dependency rules.

### Costs

Explicit runtime entries, composition roots, and Repository adapters require maintenance. Registry/policy validation and provider capability parity tests are necessary. Full production builds require deployment secrets. Catalog still requires submodule boundary checks.

### Guardrails

Do not create Character Detail/Modal cycles, move business keys/TTL/Lua/account mapping to Platform, inject the full Store into application services, mix client/server/Widget entries in one barrel, or equate `termIndexLatest` with default. Preserve modal-opening, Widget, Redis, and public route contracts. Deployment builds perform no Redis writes; provider tests use isolated credentials and explicit release gates.
