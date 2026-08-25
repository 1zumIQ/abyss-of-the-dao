# Repository boundaries

## Authority

- For answer, review, diagnosis, or planning requests, inspect and report; do not change files unless asked.
- For change, build, or fix requests, make in-scope local edits and run relevant non-destructive checks without pausing for approval.
- Ask before external writes, destructive actions, paid operations, production releases, or material scope expansion.

## Sources of truth

- Before changing workspace, package, route, zone, or deployment boundaries, read `docs/architecture/project-structure.md` and `docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md`. Keep detailed architecture there rather than duplicating it here.
- Before Next.js work, read the relevant documentation under `node_modules/next/dist/docs/`.
- Before changing persisted or cross-process JSON/API contracts, read `docs/architecture/schema-evolution.md`. Classify the producer/storage/consumer lifecycle before choosing compatibility: all boundary data is decoded from `unknown` with Zod and writers emit only the current version, but historical readers are required only when old bytes can legitimately reach a new reader through an independent lifecycle. Same-checkout generated artifacts whose complete byte/reference closure is atomically rebuilt stay current-only; older and unknown-future versions fail closed. Preserve historical readers for independently persisted or published state such as browser storage, databases/Redis, Auth/session, rolling deployments, and public/signed protocols.
- Preserve existing URLs, APIs, auth/session behavior, Redis and generated-data contracts, Widget interfaces, DOM/CSS behavior, and public commands unless the request explicitly changes them.

## Architecture

- `apps/wiki`, `apps/workshop`, and `apps/scripts` are independent delivery units; never import app source across apps.
- Put runtime code in `packages/*` only when at least two delivery units consume it. Cross-workspace imports must use explicit `@daoyuan/*` exports; no filesystem deep imports or root barrels.
- `tooling/*` is non-deployed. Catalog inputs and generated data belong to `packages/catalog-data`; Widget runtime and CDN tooling belong to `apps/scripts`.
- Workshop and Scripts fail closed unless their enable flag is exactly `true`. Vercel builds and deployments must never publish CDN assets; only explicit `release:script:*` commands may do so.

## Route and runtime dependency boundaries

- Workshop App Router pages, layouts, Route Handlers, and their app-owned composition helpers must import the narrow runtime or UI leaf that owns the operation they actually perform. Do not reach a narrow operation through a mixed `server/index.ts`, broad server or client barrel, all-capability runtime locator, or aggregate service that statically composes unrelated operations.
- Judge this boundary by the complete non-type static import closure, not by an import's name or registration. An exact public entry named `runtime` is still too broad if an ordinary read, status, page, or API path indirectly includes unrelated Publication execution or build code, executable Validation rules, Registry publication mutation or persistence, image normalization or native loaders, maintenance code, Worker or WASM runtime, Tavern controls, editor code, or another route-specific capability.
- Read, mutation, execution, preview or normalization, maintenance, and workflow paths may share domain contracts and low-level primitives, but each route-facing composition leaf must expose and compose only its required capability. Do not simulate a narrow leaf by constructing the full service and replacing unused capabilities with throwing or no-op stubs; preserve the real auth, transaction, CAS, Registry projection, and integrity contracts while keeping unrelated implementations out of the closure.
- Route-facing Client Components must import concrete component or hook leaves when a broad UI barrel would pull in unrelated pages, shell, overlay, Tavern, editor, Worker, WASM, or other client runtime.
- `validate:module-boundaries` and focused import-graph checks exist to protect these transitive runtime boundaries. Registering an exact leaf is necessary but does not by itself prove that a route closure is narrow. Do not weaken or bypass a boundary check, and verify the relevant closure whenever route wiring, barrels, runtime composition, or public-entry configuration changes.

## Workshop pre-launch versioning

- Workshop has not launched; Wiki is the only live product surface. Until Workshop launches, versioned contracts produced and consumed exclusively within Workshop—including database schemas, persisted payloads, messages or events, and internal APIs—may be cleared or rebaselined with all producers and consumers updated together. For undeployed Workshop-only changes, keep one direct final-state contract instead of adding historical readers or migrations, dual-version paths, staged rollout, grandfathering, or legacy-data backfills.
- A narrow extension covers Workshop-owned first-release contracts whose complete producer/consumer closure spans `apps/workshop`, `apps/scripts`, and shared codecs: the Tavern cross-realm Envelope, Workshop package Installation Ledger, Registry/CardManifest/ReleaseDocument artifacts, and their Workshop public projections. While Workshop remains unlaunched and no launched consumer exists, these contracts may be rebaselined atomically with every producer and consumer updated together and pre-launch bytes cleared when required. Keep the current direct shape only; do not retain historical readers, migrations, aliases, dual writes, or grandfathering. This extension does not cover other Tavern-owned durable data, Scripts release metadata or CDN contracts, Wiki, third-party formats, or any already-launched surface.
- Apart from that explicit Tavern exception, this policy does not apply to a contract involving Wiki or another delivery unit, including cross-zone APIs and messages. Those contracts must continue to follow the schema-evolution and compatibility rules above.
- Rebaseline the Workshop database in place: reuse the provisioned Neon Postgres database and R2 bucket rather than deleting or recreating those resources. Clearing a remote database or mutating R2 data remains a destructive external action and still requires explicit authorization.

## Implementation quality

- Prefer the simplest modern solution consistent with the current architecture and established framework or library best practices. Reuse the owning module, component, layout, and design language; improve structure, reuse, and maintainability with a small cohesive refactor instead of one-off patches, duplicate implementations, speculative abstractions, or over-design. Keep external behavior stable.
- For database access and migrations, schema validation, cryptography, serialization, and dependency or graph analysis, reuse existing repository capabilities or mature maintained dependencies instead of hand-rolling correctness-critical primitives. Do not add a dependency for trivial logic; register new external versions in the root pnpm catalog and declare them only in consuming workspaces.
- Mobile layout bounds must scale with the viewport or root font size: use `dvh`/`vh`, `%`/`vw`/`clamp()`, and `rem`/`em`. Do not use hardcoded `px` for mobile layout width, height, or padding.
- Keep custom CSS selectors semantic and flat, follow the existing BEM vocabulary, avoid Tailwind utility-name collisions, and merge shadcn classes with `cn()`.

## Testing quality

- Do not over-test. Add or retain tests only for observable behavior, public contracts, meaningful boundary cases, security or data-integrity invariants, and regressions that could realistically recur. Do not add tests merely because code changed or to increase test or coverage counts.
- Test each behavior at the narrowest layer that proves it, using a small representative set of success, failure, and boundary cases. Do not repeat the same assertion across unit, integration, provider, and end-to-end suites unless each layer catches a distinct class of failure.
- Do not test implementation details such as source-code text, private helper structure, variable or import names, exact internal call order or mock call counts, deep-freeze mechanics, or exact CSS declarations and design values. Exact assertions are appropriate only when the value itself is an external, persisted, security-sensitive, or compatibility contract.
- Prefer outcomes and externally visible side effects over mock choreography. Use mocks only to isolate real boundaries, and assert that a dependency was or was not called only when that interaction is itself part of the contract.
- Query and assert through user-observable semantics, not internals. Find elements with `role`/`name`/`label` queries; assert behavior (state transitions, navigation, persisted values, rendered feedback) rather than implementation. BEM class names, component-internal `data-*` state hooks (`data-state`, `data-hold-state`, `data-pulse`, `data-active`, `data-selected`, `data-presentation`, and similar), layer markers such as `data-image-layer`, and private DOM structure (existence, counts, node identity, sibling order of internal elements) are not contracts and must not be asserted.
- Never assert exact design values or restated arithmetic: CSS custom property values, `toHaveStyle`/`getPropertyValue`/`style.*` exact values (including `''`), hardcoded `px`/`rem`/`rgba` numbers, the text of injected stylesheets, or values derived from fixtures and production constants (aspect ratios, reciprocals, offsets).
- Do not assert full sentences of copy that duplicate component source, especially strings concatenated with numbers or URLs. Assert that user-facing feedback appears via `role="status"`/`role="alert"` (or a stable visible fragment) instead; exact text is a contract only when it is persisted, externally supplied, or security-sensitive.
- Keep assertions on the observable contract: a11y semantics (`role`/`name`/`aria-*`/focus/`tabindex`/`disabled`/`sr-only`), routes/URLs/history/storage/cookies/message protocols, `src`/`href`/fetch/prefetch behavior, documented public hooks (`data-prefetch`, `data-daoyuan-modal-prefetch`, `data-applause-count-popover-open`, `data-next-link`, `data-testid` harness outputs), loading/error feedback, pure-function boundaries, and negative assertions that sensitive data is not leaked.
- When in doubt, keep the assertion rather than delete it. Clean at the narrowest granularity: remove individual assertion lines first; replace with an observable assertion only when the test's intent is behavioral; delete a whole `it()` only when every assertion in it is non-contractual. Never delete test files or `describe` blocks, keep test names accurate after edits, and remove imports and variables left unused by the cleanup.
- Use typechecking, lint rules, schema validators, dependency checks, build verification, browser tests, or visual inspection for constraints those tools can prove better than unit tests. Keep fixtures and helpers minimal; do not write tests that merely test test fixtures or restate production constants and configuration.

## Local verification and release

- Use `pnpm dev` (all zones, Cloudflare runtime, the default) or `pnpm dev:vercel` (all zones, Vercel runtime), or `pnpm dev:wiki`, `pnpm dev:workshop`, and `pnpm dev:scripts` for ports 3000, 3001, and 3002. Before starting a server, reuse a matching process identified by `X-Daoyuan-Zone` when available.
- Run the narrowest relevant checks first; use `pnpm check`, `pnpm build:cloudflare` (the root `pnpm build` default), and `pnpm build:vercel` when the change crosses workspace, build, or deployment boundaries. Report what was and was not verified.
- Use root `deploy:wiki:check:preview|production` for a dry-run Wiki upload and `deploy:wiki:preview|production` only after explicit deployment authorization. The same rule applies to root `deploy:check-ip:check` and `deploy:check-ip`.
- Deployment lines: Cloudflare is the current platform. The connected `dev-cf` trigger deploys Cloudflare Preview; `main-cf` is the reserved Cloudflare Production branch, but the Workers Builds Production projects and their Git triggers are not connected yet. The historical Vercel line only auto-deploys `dev` to Vercel Preview (`main` auto-deploy is disabled in `vercel.json`). Do not push, deploy, or run release commands unless the user explicitly requests that external action.
- Husky `pre-commit` and `pre-push` hooks run the full suite (builds, tests, Playwright) and take several minutes. Run `git commit`/`git push` with a generous timeout (e.g. 15 minutes) instead of the default 2-minute tool timeout.
