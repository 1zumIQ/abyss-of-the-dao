# Repository guardrails

## Authority

- For answers, reviews, diagnosis, or planning, inspect and report without editing unless asked. For changes, builds, or fixes, make in-scope local edits and run relevant non-destructive checks without pausing for approval.
- Require explicit authorization for external writes, destructive actions, paid operations, production releases, or material scope expansion.

## Sources of truth

- Before changing workspace, package, route, zone, or deployment boundaries, read `docs/architecture/project-structure.md` and `docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md`. Resolve commands, branches, projects, triggers, topology, and historical Vercel behavior from those documents and checked-in configuration.
- Before Next.js work, read the relevant `node_modules/next/dist/docs/` documentation.
- Preserve URLs, APIs, auth/session behavior, Redis/generated-data contracts, Widget interfaces, DOM/CSS behavior, and public commands unless the request explicitly changes them.

## Architecture

- `apps/wiki`, `apps/workshop`, `apps/scripts`, and `apps/check-ip` deploy independently; never import app source across apps. Runtime code belongs in `packages/*` only when at least two delivery units consume it. Cross-workspace imports use explicit `@daoyuan/*` exports, without filesystem deep imports or broad root barrels.
- `tooling/*` is non-deployed. Catalog inputs/generated data belong to `packages/catalog-data`; Widget runtime/CDN tooling belongs to `apps/scripts`.
- Workshop and Scripts fail closed unless their enable flag is exactly `true`. Builds/deployments never publish CDN assets; only explicit `release:script:*` commands may do so.

## Workshop import boundaries

- Pages, layouts, Route Handlers, and composition helpers are delivery adapters: import concrete operations, queries, components, or hooks from their owning modules. Leaves are import boundaries, not mandatory service/runtime/factory layers. Routes sharing real dependencies may share an owning operation or composition leaf; avoid per-endpoint service chains, locators, facades, and full-service stubs.
- Judge boundaries by the complete non-type static import closure. Ordinary reads, status paths, pages, and APIs must not pull unrelated Publication execution/build code, executable Validation rules, Registry mutation/persistence, image normalization/native loaders, maintenance, Worker/WASM, Tavern controls, editor code, or other route-specific capabilities.
- Read, mutation, execution, preview/normalization, maintenance, and workflow paths may share domain contracts and low-level transaction, CAS, persistence, auth, and error primitives. Move behavior out of aggregate implementations; do not copy it into narrower services.
- Route-facing Client Components use concrete leaves when broad UI barrels pull unrelated pages/runtimes; renaming the barrel does not narrow its closure. Register public entries only across strict boundaries that require them, not for every internal leaf.
- After changing route wiring, barrels, runtime composition, or public-entry policy, run `pnpm validate:module-boundaries` and focused graph checks. Registration alone does not prove a narrow closure.

## Data and production compatibility

- Before changing persisted or cross-process JSON/API contracts, read `docs/architecture/schema-evolution.md` and classify producer/storage/consumer lifecycles. Decode boundary data from `unknown` with Zod; writers emit only the current version.
- Workshop is released. Production schemas, migrations, public/persisted artifacts, browser/Tavern durable values, cross-realm messages, HTTP contracts, and independently deployed Workshop/Scripts boundaries are shipped history.
- Keep shipped SQL and migration metadata immutable; append forward migrations through the existing system. Never rebaseline Production lineage, reuse a shipped schema version for changed semantics, or remove readers merely because repository producers changed.
- Retain, verify, and normalize historical versions at the owning boundary while their bytes can reach supported readers through storage (including Neon and R2/Registry history), immutable artifacts, signed `.dymod` or ReleaseDocument artifacts, browser/Tavern storage, cached clients, rolling deployments, or independent releases.
- Remove historical readers only when the owning document records reachability paths, retention/TTL or migration windows, cleanup/backfill evidence, deployment ordering, and failure behavior proving those bytes can no longer arrive.
- Current-only contracts require proof that all bytes, references, producers, and readers switch atomically or safely regenerate, without supported mixed-version paths. Session scope/content hashes alone do not establish this: old pages, iframes, Service Workers, CDN releases, and independent Scripts hosts may remain.
- Clearing/rebaselining remote Workshop, Neon, Registry, or R2 data is destructive recovery, requiring exact-target evidence and explicit authorization.

## Language and implementation

- Use English for development documentation, records, comments, logs, API messages, validation reasons, and diagnostics. Support `en` and `zh` UI through typed i18n resources, with English as default and source for every message; Chinese interface copy belongs only in `zh`.
- Preserve authored catalog/lore/character content, Unicode test inputs, and frozen historical protocol bytes in their original language. Localize labels without renaming persisted identifiers or rewriting shipped migrations, artifacts, or fixtures.
- Use repository capabilities or mature maintained dependencies for database access/migrations, schema validation, cryptography, serialization, and dependency/graph analysis. Avoid dependencies for trivial logic; register external versions in the root pnpm catalog and declare them only in consuming workspaces.
- Mobile layout bounds use viewport/root-relative units rather than fixed pixel dimensions/padding. Keep CSS selectors semantic and flat, follow BEM vocabulary, avoid utility-name collisions, and merge shadcn classes with `cn()`.

## Test contracts

- Judge overlapping tests by independent failure modes, including integration wiring, not repeated assertions alone. Preserve surviving behavior and safety coverage when removing or migrating obsolete tests; never delete tests just to silence failures.
- Behavior/component tests use role/name/label, focus/accessibility, routes/URLs/history/storage/cookies/messages, public hooks, visible loading/error states, and external effects. Do not assert source text, private helper/import names, mock choreography, private DOM, BEM classes, internal `data-*` state, or exact CSS.
- Assert exact values/copy only for external, persisted, security, accessibility, or compatibility contracts; otherwise prefer semantic state or stable visible fragments.
- Architecture validators may assert module identities, entry relations, runtime kinds, and transitive dependencies using graph tooling, not source-text matching or exact module/chunk counts. Use typechecking, lint, schema checks, builds, browser tests, or visual inspection where they better prove the constraint.

## Verification and release

- Use `pnpm dev` for all Cloudflare zones, `pnpm dev:vercel` for Vercel, or `pnpm dev:wiki`, `pnpm dev:workshop:cloudflare`, `pnpm dev:workshop:vercel`, `pnpm dev:scripts`, and `pnpm dev:check-ip`. Before starting a server, reuse matching listeners identified by `X-Daoyuan-Zone` when available.
- Cloudflare is the current platform and verification default, including production artifacts, HTTP, and browser checks. Changes crossing workspace, build, runtime, or deployment boundaries require `pnpm check` and `pnpm build:cloudflare` (also root `pnpm build`). Add Vercel build/artifact checks only for `DAOYUAN_VERIFY_VERCEL=true` (shell overrides root `.env.local`) or explicit task requirements; explicit Vercel commands always run. Report verification limits.
- Root `deploy:wiki:check:preview|production` and `deploy:check-ip:check` are dry runs. Their write variants, all other deploy/release commands, and pushes require explicit authorization; code-change requests do not grant it.
- Husky `pre-commit` runs `pnpm check:affected`; `pre-push` runs `pnpm verify:local`, including full checks, database/schema verification, builds, and browser suites. Wait for final hook exit status; truncated output is not success.
