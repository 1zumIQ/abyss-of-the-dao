---
feature: gallery-modal-close-scroll-stability
status: delivered
updated: 2026-08-10
branch: compose/gallery-modal-close-scroll-stability
commits: 63664698ad76b8f4c02119f255c8ff91ce85ce2f..5a89243c80f6bf16d6e75dfb9f4d9ac9631d05f3
---

# Gallery Modal Close Scroll Stability

## Report

### What shipped

- Preserved TanStack Virtual's measured row-size cache when a Gallery route modal closes without changing row geometry.
- Retained full remeasurement after genuine column, sizing, featured-row, row-count, virtualization, or virtualizer-instance changes.
- Added a narrow-viewport browser regression that checks both fixed `window.scrollY` and stable background-row geometry throughout the modal close frames.

### Verification

- PASS — focused Playwright regression on a clean Cloudflare development server: 1 test passed.
- PASS — manual browser frame sampling: maximum `scrollY` delta `0`, maximum marked-row delta `0`.
- PASS — `pnpm check`: 42/42 tasks; Wiki 224 test files passed / 5 skipped, 1512 tests passed / 34 skipped; module boundaries passed for 3296 production sources.
- PASS — commit-hook affected checks: 41/41 tasks plus module boundaries.
- PRE-EXISTING — the existing RSC-payload reuse test exceeded its loading-skeleton frame limit both with this implementation and with the implementation temporarily reverted on a clean server.
- PASS — independent review: spec compliance, correctness, and codebase consistency; no findings.

### Journey log

1. Frame sampling showed `window.scrollY` was already stable while the virtual row geometry moved, narrowing the bug to virtualizer measurement rather than page scroll locking.
2. A narrow desktop-style context at DPR `1` reproduced the subpixel shift reliably; the default DPR `2.75` mobile profile rounded the row geometry and masked it.
3. The existing RSC loading-skeleton failure was reproduced after temporarily reverting the implementation, confirming it was unrelated baseline behavior.

## [S1] Problem

Closing a route modal over the Gallery keeps `window.scrollY` fixed, but unfreezing the virtual grid currently triggers an unconditional full `rowVirtualizer.measure()`. TanStack Virtual clears its measured-size cache, briefly falls back to estimated row sizes, and remeasures the visible rows. On the mobile Gallery this moves the visible list geometry upward by about `1px` and changes the total list height, producing a perceptible page twitch as the modal disappears.

## [S2] Design

- Keep the existing modal page scroll lock, focus restoration, route history, measurement freeze, and responsive grid behavior unchanged.
- Treat virtualizer measurement as a response to row-geometry inputs, not to the modal freeze flag itself. Record the last measurement signature and virtualizer instance; when the Gallery unfreezes with the same geometry, preserve TanStack Virtual's measured-size cache instead of resetting it.
- If columns, row height, gap, featured-row chrome/state, row count, virtualization state, or the virtualizer instance changes while measurement is frozen, run one full measurement after unfreezing so real layout changes still reconcile.
- Cover the regression in the existing browser scroll-navigation suite at the mobile Gallery boundary: after scrolling into a virtualized region, opening and closing a character modal must keep both `window.scrollY` and the marked background row's viewport position stable within `0.5px` through the close frames.

## [S3] Out of Scope

- Replacing TanStack Virtual, the route-modal architecture, or the shared page scroll lock.
- Changing modal animation, focus behavior, Gallery ordering, card dimensions, URLs, or navigation history.
- Suppressing legitimate remeasurement after responsive or data-driven row geometry changes.

## Tasks

- [x] T1: Add a failing Gallery modal-close browser regression — acceptance: the current implementation exceeds the `0.5px` background-row geometry tolerance while the test also proves `window.scrollY` is stable (covers: S2)
- [x] T2: Make virtual-grid full measurement depend on row-geometry changes rather than freeze transitions — acceptance: the regression passes, a pure modal close preserves the measured-size cache, and real measurement-input changes still schedule one remeasurement (covers: S2; depends: T1)
- [x] T3: Run focused tests plus Wiki typecheck/lint and the relevant repository gate — acceptance: every command is recorded as PASS, FAIL, or PRE-EXISTING with observed results (covers: S2; depends: T2)
