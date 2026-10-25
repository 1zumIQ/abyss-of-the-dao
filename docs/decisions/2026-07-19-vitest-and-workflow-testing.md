# ADR: Migrate to Vitest and verify Vercel Workflow

> Status: Accepted
>
> Date: 2026-07-19
>
> Amendment: [Secretless CI quality gate](./2026-07-27-secretless-ci-quality-gate.md) supersedes the original restriction on GitHub Actions/remote blocking gates. Vitest, test layering and provider-test boundaries remain valid; the later 2026-10-20 amendment below retires Workflow Local World.
>
> Amendment (2026-10-20): [Retiring the Workshop Vercel target](./2026-10-20-retire-workshop-vercel-target.md) removes the WDK Local World suite of sections 3–5 together with `test:workflow`. Workshop runs three suites: Resolver, unit (including direct orchestration and operation tests), and Cloudflare Workers.
>
> Stable specification: [Project structure](../architecture/project-structure.md)
>
> Supersedes the Jest decision in section 13 of [Monorepo and Multi-Zones](./2026-07-16-monorepo-turborepo-multi-zone.md); other topology/task/deployment decisions remain unchanged.

## Context

Eight Jest configurations ran 462 suites and 3,608 tests: 3,574 passed and 34 skipped, with no snapshots. Tests depended on `next/jest`, VM modules, implicit globals, and repeated environment setup; forced worker exits showed incomplete timer/handle/DOM cleanup.

Publication already used Workflow DevKit with one `use workflow` function and six `use step` functions. Mocked orchestration and architecture tests did not exercise compilation, Local World, metadata, retries, or durable serialization. Ordinary tests must retain their ownership while runtime integration gets real coverage.

## Decision

### 1. Migrate ordinary unit and integration tests to Vitest

At the original baseline, Wiki, Workshop, Scripts, Auth, Catalog, Catalog Data, Schema and Architecture owned their Vitest configurations and scripts. Under the [capability-package target](../architecture/capability-package-boundaries.md), implementation and its unit/component/repository tests move together into the complete capability owner, while Apps retain configured delivery/runtime composition tests and end-to-end acceptance. Each actual workspace keeps its own `vitest.config.ts` and scripts, scheduled by Turbo's graph/affected/cache boundaries; target-only packages are not claimed to exist. Do not create a coupled root Vitest Project. Temporary dual runners during migration are acceptable; final code has no Jest runner, globals, environments, configs/setup, `next/jest`, or `--experimental-vm-modules`. Unit configs collect `*.test.ts(x)`, excluding independent Playwright `*.spec.ts` suites.

### 2. Keep test configuration with each workspace

`@daoyuan/config` supplies reusable setup and technical test primitives. Each workspace owns environment, aliases, includes, pool, and Workflow plugin composition. Set `globals: false`; import Vitest APIs/types explicitly. Use `@testing-library/jest-dom/vitest` and explicit cleanup. Wiki/Scripts/Catalog default to jsdom; Workshop defaults to node with per-file DOM opt-in; pure logic uses node.

Maintain semantic test typechecks via `tsconfig.test.json` where production configs exclude tests. Prefer TypeScript aliases; configure resource-query/test aliases only when necessary. Stub `server-only` in test configuration without changing production conditions or adding production test branches. Use native stub/reset support for globals, environment, timers, and modules. The `/vitest` matcher entry is not a legacy Jest runner.

### 3. Historical WDK integration suite (retired)

Sections 3–5 record the original Vercel Workflow decision, not current setup
instructions. The suite, files and commands were removed on 2026-10-20; do not
recreate them for package extraction. The current matrix follows section 5.

Workshop originally owned `vitest.workflow.config.ts` and `*.workflow.integration.test.ts`. `@workflow/vitest` compiles the actual workflow/six steps; each test uses isolated Local World and `workflow/api.start()` to run/query it. Do not mock Workflow APIs/functions/steps. Mock only the `WorkshopPublicationWorkflowStepService` business port; WDK owns compilation, durable boundaries, metadata, attempts, and retries.

Keep PGlite, Blob, Redis, and provider adapter tests in ordinary Vitest; do not connect real providers here. Temporary runtime/compiled data belongs to ignored isolated directories, never generated source routes or Turbo outputs. Do not redundantly test unused WDK hooks/sleep/webhooks/streams/cancel.

### 4. Historical WDK scenario matrix (retired)

1. Success executes register attempt, plan objects, publish assets, build artifact, finalize publication, checking run identity, generation fence, envelope, result, and completed status.
2. Terminal claim stops immediately after register.
3. Retryable failure retries with a new WDK attempt and continues after success.
4. Initial attempt plus three configured retries exhaust into safe failure, record execution failure, stop subsequent business steps, and finish failed.
5. Invalid durable input fails via codec/FatalError before any business step.

Success covers five main steps; failure scenarios cover the sixth record-failure step.

### 5. Historical and current command/cache gates

```text
test:resolver-wasm        -> Rust Resolver tests
test:unit                 -> Vitest unit/integration config
test:workflow             -> @workflow/vitest Local World config
test:workflow:cloudflare  -> Cloudflare Workers config
test                      -> all four suites, sequentially
```

That four-suite matrix and root `test:workflow` forwarding are historical and
retired. Current root `pnpm test`, `pnpm check` and `pnpm check:affected` schedule
`test:unit`, `test:resolver-wasm` and `test:workflow:cloudflare` through Turbo.
Previewer owns the Rust resolver suite; each package owns its unit/component/core
behavior tests; Workshop owns configured Cloudflare Workflow integration. Direct
orchestration and operation tests run in unit suites. Affected selection reuses the
same task definitions and hashes as full checks. Checked-in package/Turbo configs
own exact concurrency and command composition; no `test:workflow` task survives.

The removed Local World suite was cacheable. Current side-effect-free unit, resolver and Cloudflare integration tasks retain their declared Turbo cache policies. Real provider tests are explicit and uncached. The original scope excluded real Vercel World canaries, Actions, branch protection, and remote blocking gates; the cited amendment supersedes the CI restriction. Any provider canary still needs a separate credentials/cost/cleanup/failure/nonblocking design.

### 6. Preserve Next.js and browser test boundaries

Async Server Components that can be awaited and asserted as resolved JSX remain in Vitest. Extract pure resolver/composition logic from adapters needing Next request/navigation APIs when possible; add Playwright only for behavior that requires the actual runtime. Preserve URLs, ownership, modal/history, Auth, cache, DOM/CSS, and production behavior. Do not move ordinary route, PGlite, Blob, or service tests into Workflow runtime.

### 7. Preserve coverage, stability, and performance

Do not add a coverage provider or uncalibrated global threshold during runner migration. Preserve all 3,574 passing behaviors without new skip/todo or silent deletion; the 34 existing environment/provider skips retain their meaning. Eliminate forced workers, leaked handles, unrecovered timers/DOM, and order-dependent global state.

Compare on the same machine with Turbo hits disabled, one warmup and median of three runs. Investigate ordinary-test regression of roughly 20% or more. Record Workflow duration separately from the Jest baseline.

## Historical migration order

The original migration order was: record the baseline and ADR; add shared setup/catalog dependencies/workspace config; migrate Schema/Auth/Catalog Data/Architecture, Catalog/Scripts, Workshop, then Wiki; migrate provider runners, mocks, annotations, and test tsconfigs; add real Workflow coverage after ordinary Workshop stability; remove obsolete Jest/Next-only test dependencies; run focused checks, tests, check, and build. Extend Playwright only for changed route adapters.

## Consequences

### Positive

Tests align with Vite/ESM and retain workspace caches/affected checks. Actual compilation, durable boundaries, retries, and Workflow state receive coverage, with failures attributable to orchestration, business ports, or providers.

### Costs

Mocks, hooks, timers, types, and isolation require semantic migration. Workflow compilation/runtime isolation add separate test cost.

### Guardrails

Do not wrap ordinary tests in Workflow, claim integration through runtime mocks, retain dual runners, rely on implicit globals, change durable/retry/failure semantics for tests, or trigger deployments, CDN publication, provider writes, or other external side effects.
