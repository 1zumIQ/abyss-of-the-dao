---
feature: parallel-turbo-test-isolation
status: delivered
updated: 2026-08-09
branch: dev-cf
commits: 3bdf4b639..6884d8431
---

# Parallel Turbo Test Isolation

## Report

**What was built** — When two `turbo run test` invocations overlapped in one checkout (pre-commit `check:affected` alongside a manual `pnpm test`, or a second terminal), every run failed: `packages/catalog-data`'s dataset-build integration test wrote into a fixed `.next/tmp-datasets-test` directory that both runs `rmSync`'d and rebuilt concurrently (ENOENT/ENOTEMPTY), `staged-version-compile` exceeded its 60s full-app tsc budget, and `apps/wiki`'s gallery SSR tests blew vitest's 5s default timeout under the 42-task oversubscription. The change isolates each run: the dataset build now uses a per-process unique `mkdtemp` root under `.next/`, wiki vitest follows the repository's established workshop/catalog-data concurrency pattern (`maxWorkers: '33%'`, `pool: 'forks'`, 30s timeouts), and the full-app compile budget is raised to 120s. No test assertions or product code changed.

**Verification** —
- 2× concurrent `pnpm turbo run test --force` (same checkout): PASS ×2, 21/21 tasks each, exit 0 (pre-fix: both failed, 18/21).
- 2× concurrent `pnpm vitest run` in `packages/catalog-data`: PASS ×2, 292 tests each.
- `pnpm turbo run typecheck lint test --force`: PASS, 41/41.
- `pnpm check:affected` (pre-commit gate): PASS, 41/41 + module boundaries; full forced re-run of the hook command PASS (41/41 uncached).
- One transient pre-commit failure during the run was traced to a branch fast-forward merge racing the hook; the identical command passed immediately after.

**Journey log** —
- A single forced `turbo run test` passes 21/21 — the conflict only appears with two concurrent turbo instances; reproduce with `(pnpm turbo run test --force &) && (pnpm turbo run test --force &) && wait`.
- Turbo truncates per-task output for failing tasks, hiding vitest error details; narrow reproduction (parallel runs of a single workspace) is needed to see failures.
- wiki's failures were pure load timeouts (5.4-6s just past the 5s default); the workshop config already solved this class with `maxWorkers: '33%'` + 30s — the repo pattern was the fix, not new design.
- `staged-version-compile` is a read-only in-memory tsc program of the whole wiki app; 60s is adequate alone but not under doubled load — budget raise only, no compile changes.
- All other suites (scripts, check-ip, packages) passed under 2× load unchanged; no worker bounding was needed outside wiki.

## [S1] Problem

`pnpm test` runs `turbo run test` (21 parallel test tasks). When two turbo
test invocations overlap in the same checkout (for example the husky
`pre-commit` hook running `check:affected` while a developer runs `pnpm test`,
or a second terminal), both runs fail:

- `packages/catalog-data` `build-data.integration.test.ts` writes and removes
  a fixed path `.next/tmp-datasets-test` (relative to the package cwd). Two
  runs `rmSync`/`build:data` into the same directory concurrently, producing
  `ENOENT` (files deleted mid-build) and `ENOTEMPTY` (cleanup raced by the
  other run) failures.
- `packages/catalog-data` `staged-version-compile.test.ts` type-checks the
  whole wiki app with a 60s timeout; under doubled parallel load it exceeds
  the budget.
- `apps/wiki` vitest keeps vitest's 5s default `testTimeout` and unbounded
  workers. Under the 42-task oversubscription (18 cores) gallery/SSR tests
  finish at 5.4-6s and fail, and a 1s `waitFor` in
  `detail-route-prefetching.test.tsx` flakes.

Reproduction: two concurrent `pnpm turbo run test --force` in one checkout —
both exit 1 (18/21 tasks pass per run; the three failures above repeat). A
single forced run passes 21/21, so the failures are parallel-load conflicts,
not product bugs.

## [S2] Design

- **D1 — unique dataset test output root**: `build-data.integration.test.ts`
  builds datasets into a per-process unique directory (`fs.mkdtempSync` under
  `.next/tmp-datasets-test-*`) instead of a fixed name, so concurrent runs
  never share the path. The existing `finally` cleanup stays; a fresh empty
  `mkdtemp` root also makes the stale-file assertion deterministic.
- **D2 — wiki vitest concurrency bounds**: follow the established repository
  pattern already used by `apps/workshop/vitest.config.ts` and
  `packages/catalog-data/vitest.config.ts` ("Bound concurrent ... while Turbo
  runs the other workspaces"): `maxWorkers: '33%'` plus
  `testTimeout`/`hookTimeout: 30_000`.
- **D3 — full-app compile budget**: `staged-version-compile.test.ts` raises
  its per-test timeout from 60s to 120s; the compile itself is unchanged.

Error behavior: no test code changes beyond path uniqueness and timeouts;
all assertions stay byte-identical. Failures now require a genuine product
defect instead of parallel scheduling noise.

## [S3] Out of Scope

- Playwright e2e output dirs under `/tmp/daoyuan-*` and the fixed port 3000/3001
  e2e webServers (`test:e2e*` are not part of `turbo run test`).
- `predev`/`sync:catalog-public` write races against concurrent dev servers.
- Redis/OpenAI provider tests (already gated by env flags and namespaced).
- Worker bounding for `apps/scripts`, `apps/check-ip`, and the small packages:
  all passed under the reproduced 2x parallel load.

## Tasks

- [x] T1: unique dataset build output root in `build-data.integration.test.ts` — acceptance: two concurrent `vitest run --config vitest.config.ts` in `packages/catalog-data` both exit 0 (covers: D1)
- [x] T2: wiki vitest `maxWorkers`/timeout bounds — acceptance: `apps/wiki` vitest suite passes under 2x parallel full-suite load (covers: D2)
- [x] T3: raise `staged-version-compile` timeout to 120s — acceptance: test passes under 2x parallel full-suite load (covers: D3)
- [x] T4: end-to-end parallel gate — acceptance: two concurrent `pnpm turbo run test --force` in the same checkout both exit 0 (covers: D1, D2, D3; depends: T1, T2, T3)
