---
feature: applause-popup-login-flow
status: delivered
updated: 2026-09-09
branch: dev-cf
commits: 154f93d7e7a997c6a9e672ea0ed36029f000b20a..b406030ec04d3919cc6de451c3012df635e2d40e
---

# Safari / WebKit Cookie Login Flow

## Report

**What was built** — Wiki root metadata and Workshop root metadata now declare
`referrer: 'same-origin'`. WebKit previously inherited the host iframe's
`no-referrer` policy and emitted an opaque `Origin: null` for the new native form
POST. The strict server attestation correctly rejected that request with 403,
before body parsing, OAuth state, or Cookie establishment. The explicit document
policy restores the real same-origin request while withholding cross-origin
referrers.

The repair consists of two static metadata declarations. It preserves the host
iframe privacy attribute, Origin/Fetch Metadata rejection, legal confirmation,
Storage Access and navigation ordering, PKCE/state/Cookie contracts, and the
OAuth start/callback Route Handlers' separate `no-referrer` responses. It adds no
token, relay, state machine, dependency or runtime abstraction. The earlier
shared Cookie flow remains in place.

Independent review approved compliance, correctness/security/privacy, consistency
and complexity for the recorded range. This Report records implementation
verification before Preview rollout; deployment and cache verification are a
separate publication step. Cached or already-open old documents need the updated
HTML, not merely a server deployment. The rollout must verify normal HTML
requests for Wiki, Applause embed and Workshop and invalidate affected Preview
cache entries when needed.

**Verification**

| Check | Observed result |
| --- | --- |
| `pnpm check --concurrency=2` | 56/56 tasks passed; Wiki 1712 passed / 34 conditional skips, Workshop 4556 passed. |
| `pnpm build:cloudflare` | 5/5 tasks passed. |
| `pnpm build:vercel` | 5/5 tasks passed. |
| Actual built HTML metadata | Wiki `/v49`, `/embed/applause`, and Workshop `/workshop/configurations` each contain exactly one `referrer` meta with `same-origin`. |
| `pnpm --filter @daoyuan/e2e test:auth-cookie-flow` | 10/10 Chromium/WebKit cases passed: the original six plus real top-level popup/redirect session completion. Host now includes `referrerpolicy="no-referrer"`; provider navigation Referer is absent. |
| Wiki metadata/start/callback/attestation focused tests | 33/33 passed; null and foreign Origin rejection and sensitive response policy remain covered. |
| Workshop root metadata tests | 4/4 passed. |
| E2E typecheck and focused lint | Passed. |
| Implementation's normal commit hook | 37/37 tasks completed. |
| `git diff --check` | Passed; worktree clean at independent review. |

Real iPhone 17 Pro simulator / iOS 26.5 Safari evidence:

- The original failing request reached Preview with native POST, `Origin: null`,
  `Sec-Fetch-Site: same-origin`, `Sec-Fetch-Mode: navigate`, and returned 403.
- The same source document temporarily received the intended meta policy. Its
  next actual login POST sent `Origin: https://preview.daoyuan.mayuworld.com`
  and received 303. The source iframe and server guard were not replaced.
- The real Discord authorization and Preview callback completed. Returning to
  the original Workshop iframe displayed the actual Discord account and connected
  status. This verifies the real callback and original iframe session, not only
  the provider page opening.

Request diagnostics recorded only method, status and relevant origin/content
headers, never Cookies or tokens. Temporary tail processes were stopped.
Native desktop Safari and Android hardware are not claimed as verified; the
standalone desktop popup/mobile redirect evidence comes from real automated
Chromium/WebKit with local provider responses. Production metadata tests and
compiled HTML checks complement that fixture, which explicitly models the meta.

**Journey log**

1. The August popup-handle repair accidentally made Cookie probing precede the
   user gesture that could grant Storage Access. The earlier delivery repaired
   that ordering and preserved same-attempt session confirmation.
2. Moving to native POST changed more than navigation timing: unlike the old
   JSON fetch, the request's Origin can be suppressed by document referrer policy.
   Fix that document policy rather than accepting opaque Origins at the server.
3. A 32-case local HTTPS matrix reproduced WebKit inheritance and distinguished
   popup/redirect and top-level/iframe contexts. Eight additional cases proved
   an HTML meta fixes the request while sensitive Route Handler policies stay intact.
4. Earlier browser fixtures omitted the real host's no-referrer attribute.
   Adding it first reproduced the live 403; adding the document policy made the
   full ten-case suite pass, including absent cross-origin provider Referer.
5. Long-lived ISR/CDN HTML can retain an old policy after code deployment.
   Publication must check actual HTML with `Accept: text/html` and refresh the
   appropriate Preview cache; an already-open document changes only on reload.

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

- [x] T8: Preserve native form Origin under WebKit referrer inheritance — acceptance: Wiki and Workshop root documents emit same-origin policy; actual no-referrer host fixtures and top-level popup/redirect flows complete with valid Origin and no provider Referer; null/foreign Origin remains rejected; real Safari start/callback/original-iframe session evidence is recorded (covers: S2; depends: T2, T5)
