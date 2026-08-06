---
feature: applause-popup-login-flow
status: delivered
updated: 2026-08-07
branch: codex/fix-applause-popup-flow
commits: caff367bb12f5785b635056abb533ecafd14db06..f5dfea4698e520dde7d995febe3b6a9532dc9128
---

# Applause Popup Login Flow

## Report

**What was built** — The browser Wiki embed consumer flow now finishes its
Session, existing credential, and embed Cookie capability checks before it
exposes “使用 Discord 登录”. The resulting in-memory popup plan is scoped to the
consumer, surface, return path, and browser capability, bounded by the existing
10-second preflight timeout, and invalidated when the request is cancelled,
replaced, completed, or otherwise becomes stale.

The user click consumes that plan with one synchronous
`window.open(finalStartUrl, ...)` call. It never reserves `about:blank` for this
flow. A null return value is treated as an unavailable `WindowProxy`, not proof
that navigation failed, so the existing bounded Session polling and
BroadcastChannel result path remains active. No server route, OAuth protocol,
Cookie/grant contract, Workshop flow, or DPoP protocol was changed.

**Verification** — `git diff --check` passed. The implementation commit's
pre-commit verification completed all 41 affected tasks, including 205 auth
tests (45 facade tests), 1,403 Wiki tests (48 auth composition tests and 3
applause embed integration tests), typechecks, lint, and module-boundary
validation. The unrelated lore search test that fluctuated during the first
concurrent run passed 27/27 in isolation and passed in the final full run.
`pnpm --filter @daoyuan/wiki build:cloudflare` and
`pnpm --filter @daoyuan/wiki build:vercel` both completed successfully; the
Vercel build generated all 9,060 static pages. A fresh independent review of
the recorded commit range reported no critical or non-critical findings.

**Journey log**

- The supplied HAR contained Session and Cookie-probe traffic but no
  `/api/auth/discord/start`, locating the failure before the OAuth server.
- Comparing the working Vercel behavior with the shared client exposed a
  fragile blank-window reservation followed by asynchronous `WindowProxy`
  navigation; the fix therefore stayed client-side instead of adding a BFF.
- The first review found three reachable gaps: an old-flow fallback, stale
  prepared plans after external authorization, and an unbounded preflight.
- The final state fails closed without a prepared plan, owns and cancels the
  preflight, and invalidates it when Session or relevant DPoP state completes.
- A fresh final review confirmed the narrow protocol-preserving scope and all
  requested popup semantics.

## [S1] Problem

The `daoyuan-applause` consumer login opens a blank reserved popup, performs fresh
session and embed Cookie capability requests asynchronously, and then navigates
the retained `WindowProxy` to Discord OAuth. In the vinext/Cloudflare runtime,
an embedded browser context can successfully create the window while returning
an absent or no-longer-usable handle. The supplied HAR contains the session and
Cookie probe requests but no `/api/auth/discord/start` request, proving the flow
stops before the OAuth server is reached. The Vercel build happens to preserve
the handle for this sequence; the shared client implementation must not depend
on that environment-specific behavior.

## [S2] Design

Treat the browser-based Wiki embed consumer Cookie login as two explicit
client-side phases within one short-lived auth request:

1. Before the prompt exposes “使用 Discord 登录”, validate the current Session,
   refresh any existing consumer credential, probe the embed Cookie round trip,
   and select the existing Cookie popup plan. Keep the prepared plan only in
   facade memory and bind it to the exact consumer policy, Wiki embed surface,
   return path, and absence of an external-browser bridge. Dismissing, replacing,
   completing, changing surface, or stopping the flow invalidates it; a later
   auth request probes again.
2. On the actual login-button click, consume that prepared plan. For a browser
   popup Cookie plan, synchronously construct the complete same-origin OAuth
   start URL and make exactly one `window.open(finalStartUrl, ...)` call. Do not
   reserve `about:blank` and do not navigate a retained handle after async work.
3. A missing popup handle is not proof that navigation was blocked. Continue the
   existing result wait using bounded Session polling and the same-origin result
   `BroadcastChannel`. Use a non-null handle only for best-effort focus, close,
   closed-state observation, and exact `postMessage` source validation.

Keep the current policy decisions, Storage Access request, popup callback,
direct-start fallback, external-browser/DPoP flows, URLs, request and response
schemas, Cookie/grant semantics, polling deadlines, and user-visible success
behavior unchanged.

## [S3] Out of Scope

- No BFF, new route, server protocol, OAuth state, Cookie, Redis, or deployment
  configuration changes.
- No broad rewrite of full-session settings login or Workshop's separate
  `probe-on-login` compatibility path.
- No browser- or provider-specific user-agent branches.

## Tasks

- [x] T1: Add facade and Wiki integration regressions for prepared consumer login — acceptance: capability probing finishes before the login action is shown, the action issues one popup call containing the final start URL, and no blank-popup navigation API is used (covers: S2)
- [x] T2: Refactor the consumer preflight and popup launch into cohesive reusable facade operations — acceptance: a prepared Cookie plan opens synchronously from the login click, null handles remain in the waiting flow, and existing Session/BroadcastChannel completion still succeeds (covers: S2; depends: T1)
- [x] T3: Verify the affected auth package and Wiki composition — acceptance: targeted tests, relevant typechecks, and the provider build boundary complete successfully with recorded results (covers: S2; depends: T2)
