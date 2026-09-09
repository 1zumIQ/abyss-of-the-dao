---
feature: applause-popup-login-flow
status: in-progress
updated: 2026-09-09
branch: dev-cf
commits: 47194009bd1b16ead8ac4310e72db4a946c4af72..d006d2aaa35c79bd136bc3a309b470ae8964bc88
---

# Safari / WebKit Cookie Login Flow

## Report

**What was built** — Wiki settings, Wiki/applause prompts, and Workshop now share
one Cookie login path that keeps legal confirmation, Storage Access, and native
POST navigation in the required user-gesture order. An initially blocked Cookie
probe no longer prevents Safari from requesting storage access. The browser
submits the existing consent-bound request into a top-level context, where the
server creates the OAuth state Cookie and returns a 303 redirect. The old JSON
201 interface and shipped result readers remain compatible.

Login completes only after the original iframe confirms its actual session.
Correlated opener messages, bounded session polling, and explicit same-attempt
confirmation reuse the existing grant/adoption/fallback operations. Missing or
invalid OAuth state stays visibly recoverable without accepting an uncorrelated
message; users can return, cancel, and begin a new attempt with fresh consent.
The facade lost 397 net lines by removing prepared Cookie plans and saved-window
navigation and sharing external-host preflight. No dependency, credential, relay,
coordinator, or native Tauri configuration was added. Independent review passed
spec compliance, correctness/security, consistency, and complexity after one
invalid-state recovery finding was fixed and re-reviewed.

**Verification**

| Command / environment | Observed result |
| --- | --- |
| `pnpm check --concurrency=2` | Final run: 56/56 tasks; Wiki 1,703 passed / 34 conditional skips, Workshop 4,542 passed. Shared auth's complete suite passed 255 tests. |
| `pnpm build:cloudflare` | Final implementation: 5/5 build tasks passed. |
| `pnpm build:vercel` | Final implementation: 5/5 build tasks passed. An earlier Google font download failure cleared on retry without a source change. |
| `pnpm --filter @daoyuan/e2e test:auth-cookie-flow` | 6/6 Chromium/WebKit scenarios passed, including real native POST/303/state Cookie, opener loss, blocked bootstrap recovery, grant replay rejection, permission reuse after real logout/reload, and actual invalid-state callback recovery. The host fixture uses the supported Tavern iframe sandbox permissions. |
| `pnpm validate:module-boundaries` | Passed for 3,971 production sources. |
| `pnpm --filter @daoyuan/verification exec vitest run tests/wiki-route-server-boundaries.test.ts` | 1/1 static auth route closure regression passed. |
| `pnpm --filter @daoyuan/verification exec vitest run tests/package-scripts.test.ts` | 20/20 public-command and verification-wiring checks passed. |
| `pnpm --filter @daoyuan/wiki verify:route-runtime-boundaries --assume-fresh` | Production route dependency checks passed. |
| Implementation and recovery commit hooks, `pnpm check:affected` | Both completed: 43/43 cached tasks passed. |
| `git diff --check` | Passed; implementation worktree was clean for both review rounds. |
| iPhone 17 Pro simulator, iOS 26.5 Safari | In an isolated local HTTPS profile: initial SAA denial followed by a fresh OAuth click, no-opener callback return, the real Safari storage permission prompt, and authenticated iframe all observed. With remembered permission, one login click opened OAuth immediately; returning and reloading preserved the real session. Screenshot: `/tmp/daoyuan-ios26-safari-authenticated.png`. |

Browser acceptance bundles the production facade/default ports and actual Wiki
Route Handlers; only the Discord provider and temporary grant storage are
substituted. It does not mock Storage Access or plant browser Cookies. These
results do not establish live Discord/Production, a physical iOS device, or the
excluded native Tauri CHIPS initialization. Browser traces and redacted evidence
are generated under `/tmp/daoyuan-auth-cookie-flow-results`; commands reproduce
them without production credentials. The suite is wired into auth verification
and local pre-push verification.

**Journey log**

1. The August 7 popup-handle repair moved Cookie probing before the only user
   gesture that could grant Storage Access. Retaining the API call alone did
   not preserve its reachability; the regression tests now cover that ordering.
2. Consent-bound JSON POST reintroduced asynchronous saved-window navigation
   and created the state Cookie from the iframe's request context. Native POST
   retains the consent gate while moving state creation into the correct context.
3. Keep navigation inside the native SAA fulfillment handler. Test a new
   document with remembered permission after logout/reload as well as first-use
   denial; an outer async wrapper must not own the navigation continuation.
4. Independent review exposed a fabricated correlated failure fixture: the real
   unverifiable-state producer has no request ID. The fix preserves the visible
   error and cancellation/retry, and browser tests now exercise that actual route.
5. A fixed August 10 session fixture expired during verification. The existing
   `main-cf` clock fix `5b1bc4c1020698bfcf2c319ea4807f3af1491bfb` was
   cherry-picked as `aa60f1675`, replacing the temporary local test adjustment.

## [S1] Problem

Wiki/applause and Workshop browser embeds have three connected login defects:

- Cookie preflight runs before the login click and disables login when Cookies
  are initially blocked. The Storage Access request remains behind that disabled
  action, so Safari cannot grant the access needed to pass the preflight.
- Reserving a blank popup, then asynchronously navigating its saved WindowProxy,
  fails when the host opens a window without returning a usable handle.
- The JSON OAuth-start fetch writes an unpartitioned SameSite=Lax state Cookie
  in the iframe's request context. The top-level callback needs that Cookie in
  its own context; an embed-only partitioned Cookie capability does not prove it
  can complete OAuth.

The August 7 fix addressed the popup handle defect but accidentally made Storage
Access unreachable. The August 26 consent change restored asynchronous popup
navigation. The repair must treat gesture, consent, navigation, and final session
confirmation as one flow, while preserving the supported external-host protocol.

## [S2] Design

### Gesture, consent, and navigation

Wiki settings, Wiki/applause prompts, and Workshop use the existing shared auth
facade and legal-consent components. Consent starts unchecked and binds the
current legal version to each new OAuth attempt. It is never persisted or
inferred from an existing Discord session.

Ordinary browser embeds can start Cookie login without first proving an embed
Cookie round trip. Initial session reads remain useful; a negative Cookie probe
must not hide or disable the Storage Access action. Remove the obsolete prepared
consumer plan and its readiness lifecycle rather than maintaining parallel flows.

On a confirmed login click, call Storage Access directly in the trusted gesture.
When granted, immediately submit the native OAuth POST form inside the native
Storage Access promise's fulfillment handler. The adapter reports the result to
the facade in that handler; an async wrapper followed by a second promise hop
must not move navigation outside WebKit's preserved gesture. No session, Cookie
probe, or other network wait intervenes.
When the API is absent or access was already granted, navigate immediately.
When a request is denied, retain the current in-memory attempt and show an
explicit “继续 Discord 登录” action: its fresh click submits the form without
repeating the failed storage request. This permits first-party authorization
before a later attempt to grant embed access. Cancellation or replacement drops
this continuation and its consent; every new login requires fresh consent.

The chosen UX prioritizes one login click when storage authorization succeeds.
It can discover that embed storage remains unusable only after OAuth completes.
Do not change this into a mandatory probe-and-second-click success path.

Use a native form POST to the existing same-origin `/api/auth/discord/start`,
targeting `_blank` with `rel="opener"` for popups and `_self` for top-level
redirects. No blank reservation, retained WindowProxy navigation, or async fetch
may stand between the gesture and this navigation. The adapter owns native DOM
submission; UI components invoke facade actions. Preserve the existing choice
of top-level redirect versus popup, return paths, and pending-redirect recovery.

WebKit explicitly preserves the gesture after a granted Storage Access request,
but an explicit denial consumes it. The continuation ordering follows
[WebKit's Storage Access API documentation](https://webkit.org/blog/11545/updates-to-the-storage-access-api/).

### HTTP and result contracts

The existing OAuth-start operation accepts a second HTTP representation:
`application/x-www-form-urlencoded` with exactly one `request` field containing
the existing versioned JSON request. Reuse its decoder, current legal-version
validation, same-origin write attestation, return-path validation, PKCE, and state
creation. Bound both encoded and decoded bytes and reject duplicate fields,
malformed payloads, and unknown versions. Popup forms require a request ID.

Login-capable Wiki and Workshop page documents explicitly emit
`<meta name="referrer" content="same-origin">` through their root metadata.
WebKit otherwise inherits a host iframe's `no-referrer` policy and emits
`Origin: null` for native form navigation, even when Fetch Metadata correctly
reports `same-origin`. Keep host iframe privacy attributes and the strict
server Origin/Fetch Metadata guard. The document policy allows same-origin
login POST attestation while suppressing cross-origin referrers; OAuth start
and callback Route Handler responses retain their separate `no-referrer` policy.
This policy is static metadata and does not require a new token, relay, or
runtime state. Browser fixtures must include the real host's no-referrer policy
and verify popup/redirect completion as well as absent provider Referer.

Valid form starts return HTTP 303 to Discord and set the existing unpartitioned
OAuth state Cookie in a top-level navigation context. Existing JSON clients keep
their HTTP 201 response and schema. Ordinary GET starts remain rejected; only
existing server-created external/DPoP attempts use GET. Form failures use the
existing server-owned browser response presentation with a readable error.

Current popup result messages add an optional request ID, copied from verified
OAuth state, without changing the envelope version. Existing v2 readers strip
unknown fields; new readers retain current and shipped legacy result shapes.
An unbound popup result is accepted only with exact auth origin, matching surface,
the active random request ID, and a valid other Window source. Legacy results
without that ID still require an already-bound popup source. BroadcastChannel
retains its existing outer request ID. Correlation never substitutes for grant
validation or final authenticated session confirmation.

### Completion and recovery inside the embed

Reuse the current one-time grant bootstrap, Storage Access session adoption,
fallback synchronization, and fresh session reads. A provider callback or
successful form submission alone never marks the iframe authenticated. Existing
flow generation, cancellation, duplicate-result handling, and bounded deadlines
apply to all continuations. Missing WindowProxy does not mean popup-blocked or
user-cancelled; session polling remains available without a handle.

Keep opener messaging and BroadcastChannel as best-effort result transports.
An embed callback remains open until its opener confirms a real session and
closes it, or the user explicitly returns. Delivering a grant alone must not
remove the first-party interaction opportunity needed by Storage Access recovery.
BroadcastChannel is storage-partitioned, so posting without an opener does not
prove delivery. Keep the callback completion page open in that case and expose
an explicit return/close action. After returning, an “已完成授权，继续” action in
the original login surface obtains a fresh Storage Access gesture and reuses
session adoption/confirmation for the same attempt; it does not start OAuth
again. Failed confirmation keeps a truthful retryable state. Recovery does not
send the user to a standalone Workshop settings page.

Missing, invalid, or expired OAuth state cannot supply a trusted flow ID. Its
uncorrelated legacy failure notification must not be accepted as the current
attempt's result or automatically close/hide the error page. Keep the readable
failure and a user-operated return action. Preserve best-effort legacy message
and redirect-storage recovery; a surviving top-level page can return to the
same-origin home page after that explicit action. Pending inline and dialog
login surfaces allow cancellation so a fresh attempt with fresh consent is
immediately reachable. Form-start errors reuse the same return presentation.

Verified external-browser hosts retain their current capability probing, server
attempt relay, DPoP consumer rules, and scope restrictions. Unsupported native
Cookie storage continues to fail explicitly. Browser Cookie attempts and native
capability evidence must not be conflated or fabricated.

### Verification and ownership

Keep auth behavior in `@daoyuan/auth`, auth HTTP authority in Wiki, and each app's
existing UI adapters. Reuse shared account-settings/legal components. Do not add
a coordinator framework, result relay service, new auth transport, or new
dependency for this repair. Remove superseded client paths and amend the legal
consent and auth architecture documents that currently prescribe them.

Regression coverage proves: initially blocked but grantable storage; gesture
preservation with no intervening network wait; denial followed by a fresh click;
current consent and replacement/cancellation; top-level POST/state Cookie/303
behavior; no WindowProxy dependency; correlated and rejected result messages;
no-opener completion and manual session confirmation; and unchanged external
relay/DPoP behavior. Assert public behavior and HTTP/message/storage boundaries.

Use a real browser with a local OAuth-provider fixture for native form navigation
and Cookie context. Stub the provider and temporary persistence only where
required; do not add deployed test APIs. Record separately what is proven in
automated WebKit, ordinary iOS Safari, and native TauriTavern; mocked SAA or a
temporarily changed native Cookie configuration is not device verification.
The isolated Chromium/WebKit Cookie-flow suite is part of the existing auth
verification command and local pre-push verification, including permission
reuse after real logout and reload. Its browser prerequisites are the installed
Playwright Chromium and WebKit engines (`pnpm exec playwright install chromium webkit`).
Run focused tests, required boundary/type/lint checks, full checks, and both
Cloudflare and Vercel builds. Independent review follows completed verification
and separately assesses spec compliance, correctness, consistency, and whether
every added abstraction/state is justified.

## [S3] Out of Scope

- Native TauriTavern CHIPS/WebsiteDataStore initialization; the independent
  TauriTavern repository is explicitly excluded by the user.
- Cookie attributes, session/grant lifetimes, OAuth scopes, roles, Redis schemas,
  alternate credentials, and new server result-relay protocols.
- Legacy widget/CDN URL or DNS failures, unrelated CSP report-only monitoring,
  browser-specific user-agent branches, production deployment, and CDN release.

## Tasks

- [x] T1: Capture browser-login regressions — acceptance: focused tests fail for unreachable Storage Access and top-level POST/result correlation before the repair, while existing consent/external-host contracts remain represented (covers: S2)
- [x] T2: Add the native POST representation and correlated callback — acceptance: valid form requests set OAuth state and redirect with 303; invalid/foreign/obsolete requests fail; shipped JSON and result readers remain compatible (covers: S2; depends: T1)
- [x] T3: Consolidate Cookie navigation and session continuation in the facade — acceptance: grantable storage reaches OAuth without async preflight, denial uses a fresh gesture, unbound popup completion is correlated, final success requires a real session, and cancellation/deadlines and external-host behavior survive (covers: S2; depends: T1)
- [x] T4: Connect the existing Wiki and Workshop login UI — acceptance: consent stays explicit, both continuation actions work in the original surface, and obsolete prepared-login gating is removed (covers: S2; depends: T3)
- [x] T5: Verify browser behavior and reconcile owning documentation — acceptance: real form/redirect/Cookie behavior and fallback interaction have recorded browser evidence, with precise device limits and no contradictory active login instructions (covers: S2; depends: T2, T3, T4)
- [x] T6: Complete repository verification — acceptance: focused suites, boundaries, full checks, and both provider builds finish with recorded results (covers: S2; depends: T5)
- [x] T7: Independently review and finalize delivery — acceptance: all critical findings are resolved and reverified, complexity is explicitly reviewed, and this document records the reviewed range and final evidence (covers: S2; depends: T6)

- [ ] T7: Preserve native form Origin under WebKit referrer inheritance — acceptance: Wiki and Workshop root documents emit same-origin policy; actual no-referrer host fixtures and top-level popup/redirect flows complete with valid Origin and no provider Referer; null/foreign Origin remains rejected; real Safari start/callback/original-iframe session evidence is recorded (covers: S2; depends: T2, T5)
