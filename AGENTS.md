# Repository guardrails

## Authority

- For answer, review, diagnosis, or planning requests, inspect and report; do not change files unless asked.
- For change, build, or fix requests, make in-scope local edits and run relevant non-destructive checks without pausing for approval.
- Ask before external writes, destructive actions, paid operations, production releases, or material scope expansion.

## Sources of truth

- Before changing workspace, package, route, zone, or deployment boundaries, read `docs/architecture/project-structure.md` and `docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md`. Resolve current commands and deployment topology from checked-in configuration and those documents; keep volatile details out of this file.
- Before Next.js work, read the relevant documentation under `node_modules/next/dist/docs/`.
- Before changing persisted or cross-process JSON/API contracts, read `docs/architecture/schema-evolution.md` and classify the producer/storage/consumer lifecycle. Decode boundary data from `unknown` with Zod and emit only the current version. Keep historical readers whenever shipped bytes can legitimately reach a new reader through storage, immutable artifacts, cached clients, rolling deployments, or independently released delivery units. A current-only lineage requires explicit evidence that its complete byte and reference closure is atomically replaced or safely regenerated.
- Preserve existing URLs, APIs, auth/session behavior, Redis and generated-data contracts, Widget interfaces, DOM/CSS behavior, and public commands unless the request explicitly changes them.

## Architecture

- `apps/wiki`, `apps/workshop`, `apps/scripts`, and `apps/check-ip` are independent delivery units; never import app source across apps.
- Put runtime code in `packages/*` only when at least two delivery units consume it. Cross-workspace imports use explicit `@daoyuan/*` exports; no filesystem deep imports or broad root barrels.
- `tooling/*` is non-deployed. Catalog inputs and generated data belong to `packages/catalog-data`; Widget runtime and CDN tooling belong to `apps/scripts`.
- Workshop and Scripts fail closed unless their enable flag is exactly `true`. Builds and deployments never publish CDN assets; only explicit `release:script:*` commands may do so.

## Workshop route and import boundaries

- App Router pages, layouts, Route Handlers, and app-owned composition helpers are delivery adapters. Import the concrete operation, query, component, or hook exposed by the module that owns the behavior.
- A leaf is a module import boundary, not a required service, runtime, factory, or composition layer. Prefer direct imports. Routes with the same real dependency set may share one owning operation or composition leaf. Do not create per-endpoint `service -> request-service -> runtime -> handler` chains, locators, facades, or full-service stubs merely to narrow an import closure.
- Judge a route boundary by its complete non-type static import closure. Ordinary reads, status paths, pages, and APIs must not pull in unrelated Publication execution/build code, executable Validation rules, Registry mutation/persistence, image normalization/native loaders, maintenance, Worker/WASM, Tavern controls, editor code, or another route-specific capability.
- Read, mutation, execution, preview/normalization, maintenance, and workflow paths may share domain contracts and low-level transaction, CAS, persistence, auth, and error primitives. Each business behavior has one implementation owner; move and delete old aggregate implementations instead of copying them into narrow services.
- Route-facing Client Components import concrete component or hook leaves when a broad UI barrel would pull in unrelated pages or client runtimes. Do not create a narrower-named barrel that re-exports the same broad surface.
- Use or register an exact public entry only when an import crosses an existing strict module boundary that requires one. Internal leaves do not each need public-entry registration. Run `pnpm validate:module-boundaries` and focused graph checks after changing route wiring, barrels, runtime composition, or public-entry policy; registration alone does not prove a narrow transitive closure.

## Workshop post-launch compatibility

- Workshop is released. Every schema, database migration, public or persisted artifact, browser/Tavern durable value, cross-realm message, HTTP contract, and independently deployed Workshop/Scripts boundary that has reached Production must be treated as shipped history.
- Keep shipped SQL and migration metadata immutable and append forward migrations through the existing migration system. Do not rebaseline Production lineage, reuse a shipped schema version for different semantics, or delete an old reader merely because all in-repository producers changed.
- New writers emit only the current version. New readers retain every shipped version whose bytes can still arrive through Neon, R2/Registry history, signed `.dymod` or ReleaseDocument artifacts, browser/Tavern storage, cached pages, rolling deployments, or independent Workshop/Scripts releases; verify and normalize historical data at the owning boundary.
- Compatibility is not permanent by default. Remove a historical reader only after the owning document records the concrete reachability path, retention/TTL or migration window, cleanup/backfill evidence, deployment ordering, and failure behavior proving those bytes can no longer reach a supported reader.
- A current-only Workshop contract now needs the same lifecycle proof as any other launched system: the complete byte set, references, producer, and reader must switch atomically or be safely regenerated, with no supported mixed-version path. Session scope or content-hashed assets alone are not sufficient when an old page, iframe, Service Worker, CDN release, or independently deployed Scripts host can still participate.
- Clearing or rebaselining remote Workshop data, Neon, Registry, or R2 is destructive incident/recovery work, not normal schema evolution, and still requires exact-target evidence plus explicit authorization.

## Implementation quality

- English is the primary development language. Write documentation, development records, comments, logs, API messages, validation reasons, and error diagnostics in English. Keep Chinese interface copy only in the `zh` translation of a typed i18n resource; every supported message also has an English source translation. Support `en` and `zh`, with English as the default.
- Preserve authored catalog/lore/character content, Unicode test inputs, and frozen historical protocol bytes in their original language. These are data and compatibility evidence. Localize display labels without renaming persisted identifiers or rewriting shipped migrations, artifacts, or fixtures.

- Prefer the simplest modern solution consistent with the owning architecture. Make the smallest cohesive root-cause repair; reuse existing primitives and delete obsolete paths instead of adding duplicate implementations, compatibility facades, speculative abstractions, or a new framework.
- For database access and migrations, schema validation, cryptography, serialization, and dependency/graph analysis, use existing repository capabilities or mature maintained dependencies. Do not add a dependency for trivial logic; register external versions in the root pnpm catalog and declare them only in consuming workspaces.
- Keep components modular and responsibilities explicit without creating pass-through layers. Mobile layout bounds use viewport/root-relative units rather than hardcoded pixel widths, heights, or padding. Keep custom CSS selectors semantic and flat, follow existing BEM vocabulary, avoid utility-name collisions, and merge shadcn classes with `cn()`.

## Testing quality

- Test observable behavior, public contracts, meaningful boundary cases, security/data-integrity invariants, and realistic regressions at the narrowest layer that proves them. Do not duplicate the same assertion across layers or add tests merely because code changed.
- Behavior and component tests do not assert source text, private helper/import names, mock choreography, private DOM structure, BEM classes, internal `data-*` state, or exact CSS values. Prefer role/name/label, focus and accessibility semantics, routes/URLs/history/storage/cookies/messages, public hooks, visible loading/error state, and externally visible side effects.
- Exact values or copy are assertions only when the value itself is an external, persisted, security-sensitive, accessibility, or compatibility contract. Otherwise assert a stable visible fragment or semantic state rather than duplicating production text and arithmetic.
- Architecture validators may assert module identities, registered entry relations, runtime kinds, and transitive dependency presence or absence because those are their explicit contracts. Use graph tooling, not brittle source-text matching or exact module/chunk counts.
- Do not delete tests merely to silence failures or reduce counts. When an owning behavior or contract is intentionally removed, remove or migrate its tests in the same cohesive change while preserving every surviving behavior and safety invariant.
- Use typechecking, lint, schema validators, dependency checks, builds, browser tests, and visual inspection for constraints they prove better than unit tests. Keep fixtures and mocks minimal and boundary-focused.

## Local verification and release

- Use `pnpm dev` for all zones on Cloudflare, `pnpm dev:vercel` for all zones on Vercel, or the focused commands `pnpm dev:wiki`, `pnpm dev:workshop:cloudflare`, `pnpm dev:workshop:vercel`, `pnpm dev:scripts`, and `pnpm dev:check-ip`. Before starting a server, reuse a matching listener identified by `X-Daoyuan-Zone` when available.
- Run the narrowest relevant checks first. Use `pnpm check` and `pnpm build:cloudflare` (also the root `pnpm build` default) when changes cross workspace, build, runtime, or deployment boundaries. Local verification defaults to Cloudflare, including production artifact, HTTP, and browser checks. Append Vercel build/artifact verification only when `DAOYUAN_VERIFY_VERCEL=true` (shell overrides root `.env.local`) or the task explicitly requires Vercel validation. Explicit Vercel commands always run. Report what was and was not verified.
- Use root `deploy:wiki:check:preview|production` and `deploy:check-ip:check` for dry runs. Their write variants, all other deploy/release commands, and any push require explicit authorization.
- Cloudflare is the current platform. Resolve current branches, projects, triggers, and historical Vercel behavior from `docs/architecture/project-structure.md` and checked-in deployment configuration before acting. Never infer permission to push, deploy, or release from a code-change request.
- Husky `pre-commit` runs `pnpm check:affected`; `pre-push` runs the much broader `pnpm verify:local`, including full checks, database/schema verification, builds, and browser suites. Give either hook enough time to reach a final exit status and do not report truncated output as success.
