---
feature: gallery-modal-close-once
status: delivered
updated: 2026-08-11
branch: dev-cf
commits: 41419b05c..3600f932d
---

# Gallery Modal Close Once

## Report

**What was built** — `closeModal` in `useModalRouteSession` is now one-shot per modal session instance. A second close request while the first close transition still keeps the modal mounted (double-click on the close button, click plus Escape, or a second click while the first response feels slow) is ignored instead of issuing a second `router.back()` that popped past the Gallery landing route to the Wiki home page. The guard is acquired only when a close actually completes — pending-opening cancel, `routeAdapter.onClose` delegation, or an issued close navigation — so a close deferred by an in-flight linked navigation stays retryable on the same session. Each modal open mounts a fresh session and a fresh guard; `goBackToPreviousModalTarget` is unchanged.

**Verification** — PASS: vitest `src/modules/catalog/modal` suite 195/195 (includes three new tests: duplicate close issues one back, duplicate cancel issues one replace, deferred close stays retryable; each failed pre-fix for the intended reason). PASS: new e2e test `rapid double close returns to the Gallery background route once` (fails pre-fix — the double-click pops the page out of the app; passes post-fix). PASS: `pnpm typecheck` in apps/wiki and eslint on changed files. PASS: husky commit gates (module boundaries, 3301 sources) on all commits. PRE-EXISTING (`dev-url-query-sync`): three other `gallery-modal-routing.spec.ts` tests fail identically at base SHA because nuqs does not sync the `?q=` URL query into the search state on this dev server.

**Journey log** —
1. Static analysis pointed at `closeModal` being the only close-path `router.back()` source; browser history instrumentation proved every close path navigates exactly once, so the double back is a second `closeModal` invocation during the still-mounted close transition, not a framework double-pop.
2. The first browser attempt needed the search filled manually — the URL-query → search sync is broken on this dev server (`dev-url-query-sync`), confirmed pre-existing on base; the e2e regression fills the searchbox instead.
3. The deferred-close unit test initially used an orphan pending path; the session mount effect clears pending state that does not belong to the session, and `pushLinkedModalRoute` writes the depth store while the depth ref updates only on route commit — the test had to simulate the commit via a canonical remount (matching the existing pending-acceptance test pattern).

## [S1] Problem

Closing a Gallery route modal can navigate back twice instead of once. `useModalRouteSession.closeModal` is the only close-path source of `router.back()` in the Wiki app, so a second close invocation on the same modal session issues a second back that pops past the Gallery landing route — ending on the Wiki home page or the browser home. Reported as "closing the modal / clicking a dropdown sometimes triggers twice and returns twice to the browser home instead of the Gallery home; most frequent on the first open + close".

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
- Regression coverage: unit tests proving a second `closeModal` call issues no second navigation (back and replace paths) and that a deferred close stays retryable, plus a browser test proving a double-click on the modal close button lands on the Gallery background route.

## [S3] Out of Scope

- Changing how modal routes, history depth, or close targets are computed.
- Changing open/push/replace navigation behavior or deduplication (already guarded).
- Debouncing or swallowing user input at the DOM level (the close button remains clickable; a still-mounted control simply cannot navigate twice).

## Tasks

- [x] T1: Add a failing unit test asserting a second `closeModal` call on the same session issues no navigation — acceptance: the test fails on the current implementation with two `back()`/`replace()` calls (covers: S2)
- [x] T2: Make `closeModal` one-shot per session with a guard acquired only on completing closes — acceptance: T1 passes, existing session tests still pass (covers: S2; depends: T1)
- [x] T3: Add a browser regression for double-clicking the modal close button — acceptance: the test fails before T2 and passes after, ending on the Gallery background route (covers: S2; depends: T2)
- [x] T4: Run focused tests, Wiki typecheck, and the relevant repository gate — acceptance: every command is recorded as PASS, FAIL, or PRE-EXISTING with observed results (covers: S2; depends: T3)
