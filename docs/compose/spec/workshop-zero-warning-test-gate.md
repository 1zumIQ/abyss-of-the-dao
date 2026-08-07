---
feature: workshop-zero-warning-test-gate
status: delivered
updated: 2026-08-06
branch: dev-cf
commits: e275cc20..d2e9f8a29
---

# Workshop Zero-Warning Test Gate

## Report

**What was built** — The workshop test gate now fails on any console warning/error anywhere in a file's lifetime, and the two act-warning sources from the cached turbo run (115 "not wrapped in act" warnings across 9 files) are eliminated at the root. `fail-on-unexpected-console.ts` was reworked from per-test spies to whole-file capture: guards install at setup load (before test-file imports), stay active across inter-test gaps and teardown, are healed in `beforeEach`, asserted in `afterEach` (fails the current test) and `afterAll` (fails the file), and restore only after the final assertion. A never-firing `IntersectionObserver` stub for workshop jsdom tests stops `next/link` from scheduling idle-callback visibility flips (the 93 LinkComponent warnings), and `flushPendingUpdates` settlement after the two Radix menu `pointerDown`s removes the 22 Presence/PopperContent/FocusScope/DismissableLayer/Menu warnings.

The three act-settlement fixtures moved from `apps/wiki/tooling/testing/` into the shared `@daoyuan/config/testing` package (`flush-pending-updates`, `install-synchronous-animation-frame`, `intersection-observer`), with new package exports; the 7 wiki consumers and the wiki app setup now import from the shared package, and `docs/architecture/project-structure.md` §6.2/§12 were updated. Each app keeps its own setup file opting into the IO stub — the Scripts applause widget still sees `IntersectionObserver` undefined.

**Verification** — `packages/config` lint+typecheck PASS; wiki suite 206 files/1401 tests PASS 0 warnings; workshop unit 433 files/3352 tests, workflow 8/8, workers 3 files/7 PASS 0 warnings; both apps' lint PASS; `turbo run test --filter=@daoyuan/workshop --force` 11/11 PASS; root `pnpm test` 21/21 PASS; two concurrent stress rounds (workshop+wiki+scripts suites simultaneously) PASS 0 warnings; `pnpm check:affected` 41/41 PASS; `pnpm verify:local` PASS (incl. builds, db checks, resolver-wasm, Playwright 5+5). Probe evidence: mid-test act warning fails its test; a warning landing in a later test body after a previous test rendered `next/link` fails the file (previously leaked silently as `stderr` with tests passing); with the IO stub the same probes pass clean.

**Journey log** — (1) The act warnings were not reproducible on an idle machine: they live in the inter-test/teardown gap where the old per-test spies were already restored, so vitest printed them as stale-attributed `stderr` while tests stayed green; reproduction requires load or an artificial non-act wait. (2) The reproduction evidence was `apps/workshop/.turbo/turbo-test.log` — turbo replayed the user's earlier run with the warnings; grepping it with ANSI codes stripped mapped all 115 warnings to two source classes (next/link idle flips; Radix menu commits). (3) Fixing at the source (IO stub) is strictly better than settling every test: the stub makes the flip never happen, so no future test that renders a link can regress. (4) `vi.restoreAllMocks()` in two node-env test files and hook ordering are benign: the harness heals in `beforeEach`, and `@vitest/runner` runs after-hooks in reverse registration order, keeping the harness assertion before the shared cleanup.

## [S1] Problem

The cached turbo `test` run (replayed from `apps/workshop/.turbo/turbo-test.log`, 433 files / 3352 tests, all passing) printed **115 React "not wrapped in act(...)" warnings** without failing a single test:

- 93x `An update to ForwardRef(LinkComponent)` — next/link visibility idle-callback flips in jsdom (jsdom has no `IntersectionObserver`), spread across 9 test files that render `next/link` (WorkshopMobileShell 55, WorkshopHeader 23, admin-page 5, ConsumerMissingContent 2, AuthoringDashboard 2, ReviewDiffData 1, WorkshopPreviewPanel 1, release-governance 1, package-governance 1).
- 22x Radix dropdown-menu internals (`Presence`, `PopperContent`, `FocusScope`, `DismissableLayer`, `Menu`) — AuthoringDashboard.test.tsx, the two pointerDown-opened portal menus.

The warnings fire from deferred timers (link idle callback ~1ms, Radix Presence/menu commits) that land **between tests or during file teardown**, when the per-test console spies in `apps/workshop/tooling/testing/fail-on-unexpected-console.ts` are already restored. Vitest prints them as `stderr` sections attributed to a stale test and the suite stays green. Reproduction is load-dependent: under the root turbo gate (all workspaces concurrently) they fire; on an idle machine they land inside act and disappear. Confirmed empirically: a probe test with a 50ms non-act gap after rendering `next/link` reproduces the warning deterministically, and the mid-test harness catches it (probe fails with "Unexpected console warning or error output") — proving the gap is between tests, not inside them.

## [S2] Design

### [S2.1] Whole-file console harness

Rework `apps/workshop/tooling/testing/fail-on-unexpected-console.ts` so a warning anywhere in a file's lifetime fails that file:

- Install `console.error`/`console.warn` spies once at setup-file module scope (before the test file imports). Keep them installed for the whole file; restore only in `afterAll`.
- `beforeEach` re-installs the spies to heal any `vi.restoreAllMocks()` damage from test code.
- `afterEach` throws (failing the current test) if calls were recorded since the last check — covering warnings fired during the test body *and* in the gap since the previous test.
- `afterAll` throws a file-level error if calls were recorded during file teardown (after the last test), then restores the spies.
- Behavior otherwise unchanged: both `console.warn` and `console.error` are captured, original output is still forwarded, and intentional output must be asserted in the owning test.

The wiki suite does not adopt this harness (it already runs clean with app-scoped fixes); the harness stays workshop-owned and keeps serving all three workshop configs (`vitest.config.ts`, `vitest.workflow.config.ts`, `vitest.workers.config.ts`).

### [S2.2] Shared test fixtures in `@daoyuan/config/testing`

Two delivery units (wiki, workshop) now consume the act-settlement fixtures, so they move from `apps/wiki/tooling/testing/` into the shared package per the packages rule (runtime code goes to `packages/*` when at least two delivery units consume it):

- `flush-pending-updates.ts` — `flushPendingUpdates(waitMs = 25)`: act-wrapped timer wait that settles microtask/frame/timer-driven React state updates inside act. Behavior identical to the current wiki implementation (default 25ms covers one jsdom frame plus idle-callback margin).
- `install-synchronous-animation-frame.ts` — `installSynchronousAnimationFrame()`: runs jsdom animation frames synchronously so deferred measurement commits land inside the act that scheduled them.
- `intersection-observer.ts` — `installNeverFiringIntersectionObserver()`: defines a never-firing `IntersectionObserver` on `globalThis` when absent, so `next/link` takes the observer path instead of the idle-callback fallback and stops scheduling visibility flips outside act. jsdom renders no layout, so an observer that never reports visibility is the faithful answer.

Wiring rules (kept inside the documented boundary of `docs/architecture/project-structure.md` §6.2 / §12: app-specific *setup* stays app-scoped; only shared fixtures live in the package):

- Each app keeps its own `tooling/testing/vitest-setup.ts`; the wiki setup calls the shared IO installer (replacing its inline stub class), the workshop setup calls it too.
- The shared `vitest-setup.ts` remains stub-free — the Scripts applause widget element relies on `IntersectionObserver` being undefined to prewarm immediately.
- `packages/config/package.json` exports three new subpaths; the `docs/architecture/project-structure.md` §6.2 export list and §12 wording are updated.

Wiki consumers (7 test files, `vitest-setup.ts`) switch imports to `@daoyuan/config/testing/*`; the wiki-local copies are deleted.

### [S2.3] Workshop jsdom act-warning elimination

- New `apps/workshop/tooling/testing/vitest-setup.ts` calls `installNeverFiringIntersectionObserver()`; wired into `vitest.config.ts` setupFiles before the console harness. This deterministically removes the 93 LinkComponent warnings: rendered links never flip visibility, so no state update is ever scheduled outside act. Safe for the node-environment tests in the same config (no workshop code branches on `IntersectionObserver` presence).
- `AuthoringDashboard.test.tsx`: after the two `fireEvent.pointerDown(trigger, ...)` menu opens (tests "opens package actions in an accessible portal menu" and "filters packages from the compact view configuration menu"), settle with `await flushPendingUpdates()` so the Radix Presence/menu commit lands inside act. Tests become async.

## [S3] Out of Scope

- The wiki suite's console strictness: no `fail-on-unexpected-console` equivalent is added to wiki; wiki only consumes the shared fixtures.
- Warnings printed by Vitest itself or by worker startup outside test files.
- Playwright browser suites (real browser, no jsdom act semantics).
- `console.log`/stdout output is not treated as a warning (workflow tests intentionally log event envelopes to stdout).
- No changes to `apps/scripts`.

## Tasks

- [x] T1: Extract the three fixtures into `@daoyuan/config/testing` with new package exports; refactor the wiki consumers and delete the wiki-local copies; update `docs/architecture/project-structure.md` §6.2 export list — acceptance: `pnpm --filter @daoyuan/config lint && typecheck` pass; wiki unit suite passes with 0 warnings; no remaining imports of `apps/wiki/tooling/testing/{flush-pending-updates,install-synchronous-animation-frame}` (covers: S2.2)
- [x] T2: Rework `fail-on-unexpected-console.ts` to whole-file capture (module-scope install, beforeEach heal, afterEach + afterAll assertion, afterAll restore) — acceptance: a probe file whose act warning fires in the inter-test window now fails the file; a mid-test warning still fails its test; the full workshop unit suite still passes (covers: S2.1)
- [x] T3: Add `apps/workshop/tooling/testing/vitest-setup.ts` with the IO stub and wire it into `vitest.config.ts` — acceptance: the 50ms-gap probe renders `next/link` with 0 warnings; the 9 files with LinkComponent warnings in the cached log pass repeatedly with 0 warnings (covers: S2.3)
- [x] T4: Settle the two Radix menu opens in `AuthoringDashboard.test.tsx` with `flushPendingUpdates` — acceptance: no `Presence`/`PopperContent`/`FocusScope`/`DismissableLayer`/`Menu` warnings across repeated runs of the file (covers: S2.3)
- [x] T5: Gate verification: `pnpm turbo run test --filter=@daoyuan/workshop --force` and root `pnpm test` (fresh, not cached) pass with 0 warnings; unit suite run 3x under parallel load stays warning-free (covers: S1)
