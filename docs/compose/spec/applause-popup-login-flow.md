# Browser Cookie login flow

## Contract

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
explicit “Continue Discord login” action: its fresh click submits the form without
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
an explicit return/close action. After returning, an “Authorization completed; continue” action in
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
