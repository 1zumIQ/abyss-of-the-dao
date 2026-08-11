---
feature: gallery-modal-close-once
status: in-progress
updated: 2026-08-11
branch: dev-cf
---

# Gallery Modal Close Once

## Report

## [S1] Problem

Closing a Gallery route modal can navigate back twice instead of once. `useModalRouteSession.closeModal` is the only source of `router.back()` in the Wiki app, so a second close invocation on the same modal session issues a second back that pops past the Gallery landing route — ending on the Wiki home page or the browser home. Reported as "closing the modal / clicking a dropdown sometimes triggers twice and returns twice to the browser home instead of the Gallery home; most frequent on the first open + close".

The trigger is a second close request while the modal is still mounted. The first close issues `router.back()`, but the client-side route transition keeps the modal DOM alive for hundreds of milliseconds (longest on the first open, when the landing route is cold). A rapid second close — double-click on the close button, click plus Escape, or a second click while the first response feels slow — hits the still-mounted close control and pops one entry too far. Verified by browser reproduction: one close click leaves the tab on the Gallery; a second click within the transition window lands on the home page (`/v53?fromHome=true`).

## [S2] Design

- Make `closeModal` one-shot per modal session instance: once a close has been requested on the session, further `closeModal` calls on the same instance are ignored. A second user close cannot navigate again while the first close transition is in flight.
- The guard is acquired only when the close actually completes:
  - cancel of a pending opening (`cancelRouteModalOpen`),
  - `routeAdapter.onClose` delegation,
  - any issued close navigation (replace to close target, `history.go`, `router.back`, or background replace).
- A close that is deferred by an in-flight linked navigation (`reconcilePendingNavigation`) does **not** acquire the guard, so a later real close on the same session still works.
- Each modal open mounts a fresh session instance with a fresh guard; no cross-open state is needed.
- `goBackToPreviousModalTarget` already self-guards through the synchronously updated navigation depth and is unchanged. Other close paths (backdrop dismiss, Escape, missing-character shell, share modal) all route through the same `closeModal` and are covered by the same guard.
- Regression coverage: a unit test proving a second `closeModal` call issues no second navigation (back and replace paths), and a browser test proving a double-click on the modal close button lands on the Gallery background route.

## [S3] Out of Scope

- Changing how modal routes, history depth, or close targets are computed.
- Changing open/push/replace navigation behavior or deduplication (already guarded).
- Debouncing or swallowing user input at the DOM level (the close button remains clickable; a still-mounted control simply cannot navigate twice).

## Tasks

- [ ] T1: Add a failing unit test asserting a second `closeModal` call on the same session issues no navigation — acceptance: the test fails on the current implementation with two `back()`/`replace()` calls (covers: S2)
- [ ] T2: Make `closeModal` one-shot per session with a guard acquired only on completing closes — acceptance: T1 passes, existing session tests still pass (covers: S2; depends: T1)
- [ ] T3: Add a browser regression for double-clicking the modal close button — acceptance: the test fails before T2 and passes after, ending on the Gallery background route (covers: S2; depends: T2)
- [ ] T4: Run focused tests, Wiki typecheck, and the relevant repository gate — acceptance: every command is recorded as PASS, FAIL, or PRE-EXISTING with observed results (covers: S2; depends: T3)
