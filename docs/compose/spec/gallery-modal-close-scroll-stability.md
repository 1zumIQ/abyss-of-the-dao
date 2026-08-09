---
feature: gallery-modal-close-scroll-stability
status: in-progress
updated: 2026-08-10
branch: compose/gallery-modal-close-scroll-stability
commits: c46c533687f269a94ed2371a3b561d269705b36b..HEAD
---

# Gallery Modal Close Scroll Stability

## Report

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

- [ ] T1: Add a failing Gallery modal-close browser regression — acceptance: the current implementation exceeds the `0.5px` background-row geometry tolerance while the test also proves `window.scrollY` is stable (covers: S2)
- [ ] T2: Make virtual-grid full measurement depend on row-geometry changes rather than freeze transitions — acceptance: the regression passes, a pure modal close preserves the measured-size cache, and real measurement-input changes still schedule one remeasurement (covers: S2; depends: T1)
- [ ] T3: Run focused tests plus Wiki typecheck/lint and the relevant repository gate — acceptance: every command is recorded as PASS, FAIL, or PRE-EXISTING with observed results (covers: S2; depends: T2)
