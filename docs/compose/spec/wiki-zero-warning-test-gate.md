---
feature: wiki-zero-warning-test-gate
status: delivered
updated: 2026-08-11
branch: dev-cf
commits: a1f2fa282..a46456102
---

# Wiki Zero-Warning Test Gate

## Report

**What was built** — The wiki vitest suite now fails on any console warning/error anywhere in a test file's lifetime, matching the workshop gate. The whole-file console harness (`fail-on-unexpected-console.ts`) moved from `apps/workshop/tooling/testing/` into the shared `@daoyuan/config/testing` package (new export), and the three workshop vitest configs plus the wiki config all load it from the shared path; `docs/architecture/project-structure.md` §6.2/§12 updated. The wiki's last two React "not wrapped in act(...)" warnings are eliminated at the root: the portrait crossfade test now fires the image load inside an async `act` so the `Image` adapter's decode-then-commit microtask settle chain lands inside act, and the DPoP rate-limit test injects `logFailure` so the intentional `applause_api_failure` record is captured and asserted instead of leaking to stderr.

**Verification** — Baseline before the fix: wiki `pnpm test` PASS but with 2 act warnings + 1 leaked applause log line. After the fix: wiki suite 233 files / 1537 passed / 34 skipped PASS with 0 stderr, run 3× including 2 rounds concurrent with the workshop unit suite; workshop chain (resolver-wasm, unit 433 files/3373 tests, workflow 8/8, workers 9/9) PASS, unit suite 2 more concurrent rounds PASS; `@daoyuan/config` lint + typecheck PASS; eslint on all changed files PASS; tsc on wiki/workshop test tsconfigs PASS; probe tests emitting `console.warn`/`console.error` FAIL with "Unexpected console warning or error output." (probe deleted); root `pnpm check` 43/43 tasks PASS.

**Journey log** — (1) The two act warnings were deterministic, not load-dependent: `fireEvent.load` closes its sync `act` scope before the `Image` adapter's `decodeLoadedImage(...).then(...)` microtask runs `setLoadedSource` + the consumer `onLoad` (the `ProgressiveImage` setState), so the updates land outside act. Only this test warns because it keeps the tree mounted and asserts synchronously after the load — other tests either wait or unmount before the microtask lands. (2) The applause `SERVICE_UNAVAILABLE` record is deterministic: the 429 path in `requireAccount` returns without calling `report()`, `random()` only throttles `RATE_LIMITED`, and `allowServiceFailureLog` uses a per-handler fresh cache — so exactly one record, assertable with `toEqual([objectContaining(...)])` like the file's existing convention. (3) The gate is installed as the last setup file, mirroring the workshop ordering, so hook ordering (afterEach LIFO: harness assertion before shared cleanup) and the `beforeEach` heal for `vi.restoreAllMocks()` behave identically to the workshop deployment.

## [S1] Problem

The wiki suite (233 files / 1571 tests, all passing) prints **2 React "not wrapped in act(...)" warnings** on a fresh `pnpm test` run, both in `src/modules/catalog/modal/character/CharacterDetailContent.test.tsx > crossfades the outgoing portrait while switching portraits`:

- `An update to Image inside a test was not wrapped in act(...).`
- `An update to ProgressiveImage inside a test was not wrapped in act(...).`

Root cause: the `Image` adapter in `packages/ui/src/image/client.tsx` settles every load through `decodeLoadedImage(image).then(...)` — a user-land promise microtask that calls `setLoadedSource` (the `Image` fiber) and then the consumer's `onLoad` (the `ProgressiveImage` fiber calling `setLoadedOriginalSource`). `fireEvent.load` closes its synchronous `act` scope before those microtasks run, so the two state updates land outside `act`. This test keeps the tree mounted while asserting after the load, so the microtask does not early-return on `image.isConnected`.

There is also no enforcement that warnings fail tests: nothing today turns `console.warn`/`console.error` (React act noise, third-party deprecations, leaked logs) into a failure, so the warnings above shipped green and future regressions would pass silently.

Additionally, `src/modules/catalog/applause/server/handler.test.ts > preserves DPoP policy rate-limit and security-store failures` leaks one intentional structured failure record (`{"event":"applause_api_failure",...}`) to `stderr` because that test uses the default `logFailure` (`console.error(JSON.stringify(record))`) instead of injecting one — the convention every other failure-path test in the file follows.

## [S2] Design

### [S2.1] Shared fail-on-unexpected-console harness in `@daoyuan/config/testing`

The whole-file console harness currently lives at `apps/workshop/tooling/testing/fail-on-unexpected-console.ts` and serves the three workshop vitest configs. The wiki now adopts it too, so two delivery units consume it and it moves to the shared package per the packages rule (precedent: the act-settlement fixtures moved in `workshop-zero-warning-test-gate`):

- Move the file to `packages/config/testing/fail-on-unexpected-console.ts`, add the `@daoyuan/config/testing/fail-on-unexpected-console` export to `packages/config/package.json`, and generalize the module comment (drop workshop-only examples).
- Update the three workshop vitest configs (`vitest.config.ts`, `vitest.workflow.config.ts`, `vitest.workers.config.ts`) and the wiki `vitest.config.ts` to load it from the shared path; delete the workshop-local copy.
- Behavior unchanged: `console.warn` and `console.error` are captured for a file's whole lifetime (install at setup load, heal in `beforeEach`, assert in `afterEach` — fails the current test — and `afterAll` — fails the file), original output still forwarded, intentional output must be captured and asserted in the owning test.
- Update `docs/architecture/project-structure.md` §6.2 export list and §12 wording.

### [S2.2] Wiki act-warning elimination

- `CharacterDetailContent.test.tsx` "crossfades the outgoing portrait while switching portraits": settle the image-load settle chain inside `act` by firing the load in an async act (`await act(async () => { fireEvent.load(incoming); })`), matching the suite's established convention (`loading-state.test.tsx`, `cloudflare/image.test.tsx`, `components.test.tsx`). The settle chain is pure microtasks, so async act drains it inside the act scope. The test becomes async.
- `handler.test.ts` "preserves DPoP policy rate-limit and security-store failures": inject `logFailure: (record) => logs.push(record)` and assert the `SERVICE_UNAVAILABLE` record (the file's convention for failure-path tests, e.g. "returns the source limiter reset while keeping count writes untouched"). The RATE_LIMITED branch is intentionally not asserted — it is throttled by `random()`.

## [S3] Out of Scope

- Playwright browser suites (real browser, no jsdom act semantics).
- `console.log`/stdout output is not treated as a warning.
- No changes to `apps/scripts` (no vitest suite).
- No production behavior changes to the `Image` adapter — the async settle is deliberate (decode before commit).

## Tasks

- [x] T1: Move the console harness to `@daoyuan/config/testing/fail-on-unexpected-console`, export it, rewire wiki + three workshop vitest configs, delete the workshop-local copy, update `docs/architecture/project-structure.md` §6.2/§12 — acceptance: `pnpm --filter @daoyuan/config lint && typecheck` pass; no remaining imports of `apps/workshop/tooling/testing/fail-on-unexpected-console` (covers: S2.1)
- [x] T2: Settle the crossfade-test image load in async act — acceptance: the two "not wrapped in act" warnings disappear from `CharacterDetailContent.test.tsx` runs (covers: S2.2)
- [x] T3: Inject and assert `logFailure` in the DPoP rate-limit test — acceptance: no `applause_api_failure` record reaches stderr; the test still asserts 429/503 statuses and adds the log-record assertion (covers: S2.2)
- [x] T4: Gate verification — acceptance: fresh wiki `pnpm test` passes with 0 warnings (3 consecutive runs), workshop unit/workflow/workers suites pass with the relocated harness, a probe console.warn in any wiki test file fails that test (covers: S1, S2.1)
