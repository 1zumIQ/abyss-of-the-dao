---
feature: workshop-error-experience
status: delivered
updated: 2026-08-12
branch: compose/workshop-error-experience
commits: 9c695c91522908363494abb72b43d0457c986d9c..efc9b9f89
---

# Workshop Error Experience

## Report

### Delivery summary

- Corrected review access semantics so only a missing verified session is `401`;
  authenticated accounts without a Workshop profile or review capability receive
  `403`, while genuine missing resources retain `404`.
- Added a shared safe failure model for queries, mutations and route exceptions,
  including bounded session reconciliation, stale-data preservation, access-driven
  cache withdrawal and context-appropriate recovery actions.
- Kept committed commands separate from projection refresh failures, disabled
  correctness-sensitive operations while data is stale, and closed Portal-based
  high-risk confirmations before stale state can submit an old token.
- Consolidated seven route error boundaries and stopped Next.js prefetch for protected
  Workshop destinations without hiding links or changing embed navigation behavior.

### Verification

- Focused failure, access, mutation, stale-state, navigation and route-boundary
  regressions passed; the final Portal race regression passed in 3 files / 11 tests.
- `pnpm check` passed all 43 tasks; commit gates passed all 42 affected tasks and module
  boundaries for 3306 production sources. Workshop unit coverage passed 441 files / 3399
  tests, plus workflow and Cloudflare Worker suites.
- `pnpm build:cloudflare` and `pnpm build:vercel` both passed after the final fix.
- Artifact-preview browser verification confirmed an authenticated non-reviewer gets
  `403` with “当前账号没有审核权限”, not a login prompt; public `/workshop` generated no
  protected admin, review, authoring or draft requests.
- Independent review found four initial delivery blockers and one follow-up Portal
  race. After fixes and re-verification, final review reported no critical or
  noncritical findings and approved `efc9b9f89` for delivery.

### Journey

- Reproduced the mismatch against the real authenticated browser session and traced it
  to the review service conflating absent sessions with absent Workshop actors.
- Settled the failure taxonomy and recovery rules before implementation, including the
  one-refresh/one-retry authentication reconciliation limit.
- Replaced route-specific patches with shared Workshop primitives while preserving
  route ownership, API contracts and private-cache authority.
- Used independent review to expose stale mutation, collection `404`, refresh outcome,
  protected prefetch and Portal confirmation edge cases, then closed each with focused
  regressions.
- Verified the complete journey across type/lint/test gates, both deployment runtimes
  and a real browser session before marking the feature delivered.

## [S1] Problem

Workshop currently has several independent failure paths: client queries classify HTTP
status codes, review and administration render their own access notices, mutation
components translate transport failures ad hoc, and seven route segments duplicate
error-boundary markup. These paths disagree about authentication and recovery.

The reproduced failure is concrete: the browser auth facade reports the Discord account
as connected while `GET /workshop/api/review/submissions` returns `401`, so the review
workspace tells an authenticated user to log in again. The review request service maps
both a missing verified session and an authenticated session without an existing
Workshop profile to `AUTHENTICATION_REQUIRED`. Administration already distinguishes
these states: only a missing primary session is `401`; an authenticated account without
the required profile or capability is `403`.

Protected navigation can also prefetch role-gated routes before activation. Those
speculative page trees start private client queries and create avoidable `401`/`403`
network noise. Expected failures are mixed with unexpected route exceptions, while
several UI paths expose raw server messages or offer a generic retry that does not match
the actual recovery.

## [S2] Access and transport semantics

- Preserve all existing URLs, session sources, Cookie policy, RBAC, profile lifecycle,
  API envelopes and private-cache isolation.
- Review reads must reserve `401 AUTHENTICATION_REQUIRED` for requests without an
  accepted verified session. A verified session without an existing Workshop profile,
  an inactive profile, or the required review capability must return `403`. Genuine
  missing submissions and route resources remain `404`; infrastructure and contract
  failures retain their current fail-closed status.
- The server remains authoritative for access. The client may use the browser auth
  snapshot only to reconcile a contradictory `401`, never to grant access or convert a
  server denial into success.
- When a private request returns `401` while the browser snapshot is authenticated, the
  owning client boundary forces one fresh session read and performs at most one data
  retry. If the fresh session is absent, it presents login recovery. If the fresh
  session remains authenticated and the retry still returns `401`, it presents a
  session-synchronization failure with refresh and explicit re-login recovery rather
  than claiming the user is logged out. The reconciliation must not loop.

## [S3] Shared failure presentation

- Introduce one Workshop-owned presentation model for expected client failures. It
  classifies authentication, forbidden access, missing resources, offline/network
  failures, temporary service failures, throttling, incompatible responses and
  unexpected failures into safe user-facing copy, severity and supported recovery
  actions.
- Presentation components accept route-owned titles and descriptions where product
  context matters, but status classification, action semantics, accessibility and
  sensitive-detail suppression remain shared. Raw server messages, response bodies,
  identities, configuration detail and digests are never rendered as fallback copy.
- Login actions appear only after the primary session is confirmed absent. `403` uses
  permission-specific guidance and never recommends logging in again. `404` is routed
  to the owning segment's not-found experience only when absence is a valid resource
  outcome; a missing list endpoint or incompatible contract is a service failure.
- Expected failures are rendered as explicit states. Unexpected render exceptions
  continue to use Next.js segment error boundaries and retry the nearest segment.

## [S4] Data and mutation recovery

- A failed initial query renders the shared full failure state. If a background refresh
  fails after data was successfully shown, preserve the last successful projection,
  announce that it is stale, and offer a local retry. Controls whose correctness
  depends on the latest server state are disabled until refresh succeeds.
- Authentication, authorization and genuine resource-removal responses immediately
  withdraw cached private projections even when SWR exposes stale data. Auth authority
  changes continue to rotate the opaque cache scope without remounting the private
  workspace.
- Mutation validation and domain conflicts remain inline beside the owning control.
  Shared transport presentation normalizes unauthenticated, forbidden, network,
  throttled, unavailable and incompatible-response failures without erasing
  domain-specific conflict copy.
- A committed mutation and a subsequent projection-refresh failure remain separate
  outcomes. Unknown command outcomes keep their existing idempotency identity and must
  not be presented as a definite failure or silently resubmitted.

## [S5] Route exceptions and loading states

- Replace duplicated Workshop segment error markup with one reusable route-error
  component configured by concise route-owned copy and recovery label. Migrate the
  Workshop root, configurations, dashboard, create, drafts, review and administration
  boundaries without changing their segment ownership.
- Route-error fallbacks use the shared StatePanel visual language, an accessible live
  error state, and the framework-provided segment retry. They do not duplicate browser
  console logging or expose raw exception details.
- Existing loading boundaries remain route-owned. Shared primitives may remove markup
  duplication, but loading copy continues to describe the exact projection being read.

## [S6] Protected navigation

- Role- or authentication-gated destinations must not run full route prefetch before
  explicit navigation. Public catalog and local configuration destinations retain
  intent prefetching.
- Administration and review links remain discoverable and preserve current top-level,
  iframe, `target` and opener-isolation behavior. This change does not infer client-side
  roles or hide destinations based on untrusted browser state.

## [S7] Verification boundaries

- Add narrow regressions for review `401`/`403` semantics, contradictory authenticated
  `401` reconciliation, one-retry termination, stale-data preservation, access-driven
  withdrawal, shared mutation transport presentation and protected-link prefetch.
- Verify route-error reuse through rendered outcomes rather than source text or exact
  CSS declarations.
- Run focused Workshop tests first, then Workshop typecheck and lint. Because this
  change crosses shared Workshop UI and API boundaries, run the repository check and
  both Cloudflare and Vercel builds before review when local runtime inputs permit.
- Rebuild and reload the existing artifact preview, then verify in a real browser that
  an authenticated non-reviewer sees a permission state rather than a login prompt and
  that protected navigation no longer starts speculative private reads.

## [S8] Out of Scope

- Granting or revoking moderator/admin roles, automatically creating Workshop profiles,
  changing the access-gate allowlist, or altering the authenticated user's current
  permissions.
- Changing Discord OAuth, session Cookie names or attributes, Redis identity keys,
  database schemas, public Registry contracts, API URLs or response-envelope versions.
- Adding an error-reporting vendor, analytics events, global toast system or speculative
  abstraction shared with Wiki or Scripts.
- Converting every domain validation message into a generic error or allowing stale
  state to drive high-risk mutations.

## Tasks

- [x] T1: Correct review access semantics and add request/HTTP regressions — acceptance: a missing verified session returns `401`, an authenticated session without a Workshop profile or review capability returns `403`, and genuine missing resources retain `404` (covers: S2)
- [x] T2: Build the shared Workshop failure classifier and accessible presentation primitives — acceptance: expected query and transport failures resolve to safe copy and explicit actions without rendering raw server detail (covers: S3, S4)
- [x] T3: Add bounded authentication reconciliation to the private data scope — acceptance: an authenticated `401` forces one fresh session read and at most one query retry, then resolves to login, recovered data, or a session-synchronization state without looping (covers: S2, S3, S4; depends: T2)
- [x] T4: Migrate review, administration and other private query states to the shared model — acceptance: initial failures use the shared full state, stale projections remain visible with unsafe controls disabled, and access failures withdraw private data (covers: S3, S4; depends: T2, T3)
- [x] T5: Normalize mutation transport feedback while preserving domain and command-outcome semantics — acceptance: common transport failures use consistent safe guidance, conflicts remain route-specific, and committed/unknown outcomes are not misreported or resubmitted (covers: S3, S4; depends: T2)
- [x] T6: Consolidate Workshop route error boundaries — acceptance: root, configurations, dashboard, create, drafts, review and administration render route-specific copy through one accessible retry component without exposing exception details or duplicate logging (covers: S5; depends: T2)
- [x] T7: Stop speculative private navigation work — acceptance: public destinations keep intent prefetching while administration/review destinations perform no full route prefetch before explicit navigation and retain current embedding security behavior (covers: S6)
- [x] T8: Verify the complete failure journey locally — acceptance: focused regressions, Workshop typecheck/lint, repository checks and both target builds pass or have explicit pre-existing blockers, and browser verification shows authenticated non-reviewers receive permission guidance with no speculative protected-data requests (covers: S7; depends: T1, T3, T4, T5, T6, T7)
