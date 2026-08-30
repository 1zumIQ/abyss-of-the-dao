---
feature: wiki-workshop-external-auth-relay
status: delivered
updated: 2026-08-28
branch: codex/wiki-workshop-auth-relay
base: 61498e5ac94882f3f7d5f80427c930a2235b9a21
implementation: 95a68d1fa, 38c967b13
---

# Wiki Login and Workshop External Auth Relay

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## [S1] Problem

Two authentication failures share the same Wiki-owned Discord OAuth authority
but have different immediate causes.

First, the public Wiki homepage currently rejects valid Discord callbacks for
accounts whose existing Discord grant still returns a historical cumulative
scope set such as `identify guilds email`. The client now requests only
`identify`, but commit `fe58bd828` also changed the third-party token decoder
from requiring the `identify` capability to requiring the exact string
`identify`. Discord may
continue returning the scope set attached to an already-issued grant, so the
callback fails before `/users/@me` and surfaces as “没能连接 Discord，请再试一次”.
The outgoing least-privilege request is correct; the exact-string response
decoder is not compatible with already-issued Wiki credentials.

Second, Workshop inside TauriTavern always uses the ordinary iframe popup flow.
Unlike `daoyuan-applause` and `term-widget`, the Workshop Tavern host does not
publish the existing external-auth capability. The shared browser facade also
forces `workshop-tavern-iframe` through its popup-only preflight, and the shared
external-auth return-path contract accepts only `/embed/**`. In Tauri this
popup path can cross WebView/system-browser Cookie jars or lose its opener and
BroadcastChannel, while the existing external relay deliberately completes the
OAuth state/PKCE loop in the system browser and writes the resulting embed
Cookie from the original iframe partition.

The repair must therefore handle the launched Wiki user's stale local state at
the boundary where it is observed, restore Discord provider compatibility, and
connect Workshop to the existing relay end to end. A
button-only popup change, copied OAuth implementation, new Workshop auth route,
Cookie copying, or DPoP fallback would leave the real ownership gap intact.

Existing Wiki Cookie and IndexedDB bytes can still reach current code, but the
intended compatibility behavior is logout and clean reauthentication, not an
old-protocol reader. Old session JWE and DPoP credentials remain invalid. The
missing guarantee is that current code reliably expires or replaces invalid
state without deleting another still-valid fallback, so stale bytes cannot
trap the user in a failed-login loop.

## [S2] Design

### [S2.1] Preserve historical Wiki Discord grants

Keep the authorize request at the least-privilege `identify` scope. Decode the
token response's canonically space-delimited scope value as a bounded,
order-independent capability set. Require `identify`, permit only the known
`identify` plus historical `guilds` and `email` capabilities, and reject a
missing `identify` capability, duplicate/non-canonical token list, or any
unknown scope. The `guilds` and `email` capabilities are accepted only as
historical grant metadata: the implementation must continue to call
`/users/@me` exactly once, project only the account ID, username, display name,
and avatar from its response, must never request guild data, and must discard
the access token and any returned email field after identity resolution.

This is compatibility with an independently persisted provider grant, not a
DaoYuan session or DPoP schema migration. It does not reopen any old DaoYuan
credential reader.

### [S2.2] Reject stale Wiki credentials and converge to current state

Keep every DaoYuan credential contract current-only. Session remains Envelope
v3 with the current legal version and active `DAOYUAN_AUTH_SESSION_SECRET`;
DPoP IndexedDB state, grant, and access token remain v2. Do not add an old JWE,
grant, access-token, legal-version, audience, or HKDF-salt reader, and do not
introduce a retained session secret. Old OAuth state and external/DPoP attempt
records likewise restart rather than migrate.

When the canonical Wiki session endpoint has received Cookie bytes but neither
the primary nor partitioned embed source verifies, respond as unauthenticated
with `session-invalid` and expire both Cookie names using the exact attributes
of their writers. When an invalid primary is followed by a valid embed
fallback, preserve and authenticate the embed session while expiring only the
primary. A missing session or valid primary must not emit cleanup Cookies.

Apply the same aggregate rule to embed fallback synchronization. A verified
primary may replace the embed Cookie; a verified embed fallback remains valid
and must not be deleted merely because primary verification failed; only when
neither source verifies may the route expire both invalid session Cookies.
Explicit logout/fallback retirement remains the separate intentional delete
operation.

Keep the existing DPoP current-only repair owner. An outer v1 record, v1 grant,
malformed current grant, key/JWK mismatch, or other locally unverifiable active
record is atomically replaced with a fresh anonymous state v2 and generation.
The next explicit authorization installs only a current v2 credential through
the existing generation CAS. The browser still cannot verify the HMAC on an
otherwise well-formed current grant; expiry or signature failure continues to
be cleared after the server's typed reauthentication result rather than by a
second browser verifier.

### [S2.3] Extend the single external-auth return-path owner

Keep external Auth Envelope v2 and widen its existing canonical `returnTo`
domain from `/embed/**` to this exact allowlist:

- `/embed/**`;
- `/workshop`;
- `/workshop/**`.

Validate the parsed pathname boundary and retain the current same-origin,
relative, canonical string, length, no-backslash, and no-scheme-relative
requirements. Values such as `/workshops`, `/workshop-evil`, dot-segment
escapes, and absolute URLs remain invalid.

The existing shared schema/predicate remains the sole owner. Wiki attempt
creation, OAuth start/state validation, and the Scripts host URL verifier must
continue consuming it rather than gaining local Workshop validators. This is
an additive accepted-value change with no persisted shape change, so bumping
external Auth v2, OAuth state v5, or Redis attempt v2 would only break launched
Wiki/Scripts clients and is forbidden.

### [S2.4] Reuse the existing browser relay coordinator

Keep `workshop-tavern-iframe` as a distinct full-session, embed-Cookie-only
surface. It must still perform the real partitioned Cookie round-trip probe
before starting OAuth, and a failed probe must stop before OAuth. It must not
become eligible for DPoP consumer credentials.

When the iframe has received a verified external-browser capability, the
Workshop preflight must not reserve a popup. After the fresh session check and
successful Cookie probe, select `external-browser`, construct the existing
external attempt, and delegate to the facade's existing external attempt/open/
poll/final-session-confirmation implementation. An external attempt or bridge
failure is terminal for that flow and must not silently fall back to popup.

When no verified host capability exists, preserve the current browser-hosted
Workshop behavior: synchronously reserve the popup on the user gesture, perform
the same fresh session and Cookie checks, and navigate that reserved popup.
This is a current capability branch, not a historical compatibility layer.

Remove the Workshop-only `embedCookieStrategy` configuration axis: the explicit
`workshop-tavern-iframe` surface owns its mandatory probe behavior. Reuse the
existing Workshop embed-mode resolver instead of maintaining a second raw
`window.parent` classification in the auth provider. Do not introduce another
coordinator, relay adapter, or generic service layer.

### [S2.5] Bind the existing host bridge to the Workshop iframe lifecycle

The Workshop Tavern controller must use the existing
`createExternalAuthHostBridge` primitive with the exact Workshop iframe window,
normalized registered Workshop origin, and top-level Tavern window. Bind one
bridge to the active Workshop iframe/session rather than to a transient
connection attempt, so reconnecting the MessageChannel on the same iframe does
not duplicate listeners.

Create or refresh the binding only when the iframe has a concrete
`contentWindow`; announce the capability only after the Workshop controller
handshake reaches its ready state. Centralize revocation with the session
lifecycle: dispose the bridge on ordinary session disposal and on any terminal
recovery or uninstall path that intentionally retains a hidden iframe. A
disposed, superseded, wrong-origin, wrong-source, wrong-bridge-ID, or malformed
URL request must never open the system browser.

Do not change the stable `__TAURITAVERN__` ABI, add a Workshop-specific host
message, or weaken the adapter's exact source/origin/start-URL validation.

### [S2.6] Observable behavior and verification

The Wiki regression is proven at the provider boundary and through the reported
ordinary homepage callback: current `identify` and known cumulative sets up to
`identify guilds email` resolve the same identity in any order, while
missing/unknown/duplicate/non-canonical capabilities fail closed and no guild
endpoint is called. The cumulative-grant callback discards returned email data,
emits the current success result, refreshes the existing primary session Cookie,
and clears its OAuth state Cookie.

The Workshop regression is proven at the narrowest owners and once through the
host story: a verified Tavern capability causes login to create and poll an
external attempt without reserving/navigating an iframe popup; an ordinary
non-Tauri host retains the popup path; provider surface detection selects
`workshop-tavern-iframe`; and the Tavern controller announces exactly one
bridge only after readiness and revokes it on every trust-ending lifecycle.
Existing relay-result tests remain the authority for writing the embed Cookie
in the original WebView partition and the facade's final session read remains
the authority for declaring login success.

Correct the stale cross-zone external-auth fixture that still emits Envelope
v1 so any exercised end-to-end story represents the current v2 contract.

Current-only credential behavior is proven with realistic stale-state fixtures:
an invalid session JWE is reported as unauthenticated and its Cookie is expired;
an invalid primary never deletes a valid embed fallback; an exact v1 DPoP
IndexedDB record is replaced by anonymous state v2; and the repaired generation
can accept and restore a newly authorized current v2 credential. No test may
authenticate an old Wiki session, grant, or access token.

## [S3] Out of Scope

- No deployment, release, Discord application reconfiguration, database/R2
  mutation, or production/Preview data rewrite.
- No new Workshop OAuth, callback, session, attempt, proxy, or BFF route; Wiki
  remains the sole authentication authority.
- No Cookie attribute/name/source-priority change, historical session/DPoP
  reader, retained session secret, legacy writer, dual write, expiry extension,
  key rotation, or false upgrade of historical consent.
- No historical reader for OAuth state, external attempt, DPoP attempt, or
  their Redis records; every old flow or credential reauthenticates on version
  mismatch.
- No automatic popup fallback after a verified external flow starts, Cookie
  copying between browser jars, user-agent branching, or weakened `postMessage`
  validation.
- No broad auth facade rewrite, second state machine, host abstraction layer, or
  compatibility alias for the pre-launch Workshop-only configuration switch.

## Tasks

- [x] T1: Add failing Wiki provider and homepage callback regressions for current and historical Discord scope sets — acceptance: `identify` and every known cumulative combination of `identify`, `guilds`, and `email` resolve the same identity regardless of order and without a guild request; missing, duplicate/non-canonical, and unknown scopes fail closed; and an ordinary cumulative-grant callback writes a current primary session with no email while clearing OAuth state (covers: S2.1, S2.6)
- [x] T2: Implement the bounded Discord scope-set decoder and update the auth architecture contract — acceptance: outgoing authorization still requests only `identify`, no provider token, email, or guild data is persisted, no guild data is fetched, and T1 passes (covers: S2.1; depends: T1)
- [x] T3: Add failing shared-contract and facade regressions for Workshop external login — acceptance: the v2 contract accepts only the enumerated Workshop paths, a verified bridge selects the existing external flow without reserving a popup, Cookie-probe failure stops before OAuth, and a host without the capability keeps popup behavior (covers: S2.3, S2.4)
- [x] T4: Rebaseline the shared return-path domain and Workshop facade wiring — acceptance: all server and host consumers reuse the single predicate, Workshop delegates to the existing external coordinator after preflight, the obsolete Workshop-only strategy switch is removed without an alias, and T3 passes (covers: S2.3, S2.4; depends: T3)
- [x] T5: Add failing Workshop provider and Tavern host lifecycle regressions — acceptance: the provider selects the existing Workshop embed surface; the ready iframe receives one capability; exact requests open externally; and wrong or revoked sessions cannot open a browser (covers: S2.4, S2.5)
- [x] T6: Bind the existing external-auth host bridge to the Workshop active-session lifecycle — acceptance: creation, ready announcement, reconnect behavior, terminal recovery, disposal, and uninstall all preserve one exact trusted bridge and T5 passes (covers: S2.5; depends: T5)
- [x] T7: Prove current-only stale credential cleanup — acceptance: no old session/DPoP reader or retained secret exists; invalid Cookie bytes become unauthenticated and expire without deleting a valid embed fallback; exact v1/invalid DPoP state becomes anonymous v2 and can then install a current v2 credential; and explicit logout semantics remain unchanged (covers: S2.2, S2.6)
- [x] T8: Run focused auth/Workshop/Scripts tests, module-boundary validation, typechecks, lint, Cloudflare and Vercel builds, and the current-v2 browser story including v1-state repair where locally available — acceptance: all relevant checks reach a final successful exit or any environment limitation is recorded with narrower evidence (covers: S2.1, S2.2, S2.3, S2.4, S2.5, S2.6; depends: T2, T4, T6, T7)
- [x] T9: Obtain a fresh independent review of the frozen implementation range — acceptance: correctness, security, data integrity, launched Wiki compatibility, codebase consistency, test gaps, and added complexity/over-design are reported separately and every accepted finding is resolved or explicitly documented (covers: S2.1, S2.2, S2.3, S2.4, S2.5, S2.6; depends: T8)

## Delivery Report

Implementation commits: `95a68d1fa`
(`61498e5ac94882f3f7d5f80427c930a2235b9a21..95a68d1fa`) and follow-up
`38c967b13`.

The Wiki homepage callback now treats Discord's returned scope as a bounded
capability set: DaoYuan still requests only `identify`, accepts the historical
provider-owned `guilds` and `email` grant metadata, and continues to fetch only
`/users/@me`. The response is projected immediately to account ID, username,
display name, and avatar, so email does not enter the DaoYuan session; no guild
endpoint is called. Wiki session and DPoP credentials remain strictly
current-only.
Invalid session Cookies are expired after aggregate primary/embed inspection,
and invalid IndexedDB state is repaired to an anonymous v2 generation that can
accept a newly authorized current v2 credential. No retained secret, old JWE or
DPoP reader, migration, alias, or dual write was added.

Workshop Tavern now publishes the existing Scripts external-auth bridge for
the active iframe after readiness and revokes it on every trust-ending
lifecycle. The shared auth facade keeps Workshop on full-session embed Cookies,
retains the real Cookie probe, and delegates a verified bridge to the same
external attempt/open/poll/final-session-confirmation flow already used by
applause and term-widget. Browser-hosted Workshop still uses the existing
popup path. No Workshop OAuth route, protocol, coordinator, or relay-specific
service was introduced.

Verification completed with final successful exits:

- focused Wiki auth tests: 8 files, 51 tests;
- focused shared auth tests: 4 files, 83 tests;
- focused Workshop tests: 1 file, 5 tests;
- focused Scripts host tests: 1 file, 36 tests;
- `pnpm check`: 50 of 50 tasks, including typecheck, lint, tests, and module
  boundaries;
- `pnpm build:cloudflare`: 5 of 5 build tasks;
- `pnpm build:vercel`: 5 of 5 build tasks;
- production-started Wiki plus the cross-zone external-auth Playwright story:
  2 of 2 tests;
- `git diff --check` and the affected pre-commit verification.

Fresh independent correctness/security/data-integrity review and a separate
complexity review both reported no actionable findings. The complexity review
found the added complexity proportional: the implementation reuses the single
shared coordinator, contract predicate, bridge primitive, Cookie writer, and
DPoP repair owner instead of adding a parallel abstraction or state machine.

The follow-up scope correction was independently reviewed again for
correctness, security, data minimization, architecture, and added complexity.
After this specification was synchronized with the implementation, both
reviews had no remaining actionable code findings. Focused Wiki auth/legal,
shared Auth, and Workshop disclosure tests passed, followed by a final
successful `pnpm check` with 50 of 50 tasks. The affected pre-commit hook then
completed 38 of 38 tasks.

No deployment, release, push, Discord application change, or remote data
mutation was performed for the follow-up correction. A real account confirmed
that the existing Discord authorization currently presents identity, server,
and email permissions, but the new cumulative-scope decoder has not yet been
deployed and exercised through a real callback. Separately, Preview Scripts
currently returns Cloudflare HTTP 530 / error 1016 for its origin, so a real
TauriTavern Workshop iframe cannot complete end-to-end relay acceptance until
that independent delivery failure is repaired. Local tests prove the provider,
contract, host lifecycle, relay, Cookie, and DPoP behaviors but cannot reproduce
the real WebView Cookie jar.

## Journey

The first diagnosis separated two failures that shared the Wiki OAuth authority
but not a root cause: the homepage rejected a valid provider response because
it compared the scope string exactly, while Workshop never entered the relay
that already made applause and term-widget reliable in Tauri. The initial
compatibility wording was then narrowed to the explicit product decision:
launched Wiki users must be safely logged out of unreadable DaoYuan credentials,
not authenticated through historical readers. That decision removed the
retained-secret and old-credential branches entirely and focused the repair on
aggregate Cookie cleanup plus the existing atomic IndexedDB repair path.

Implementation followed the existing owners end to end: Discord response
decoding in the provider adapter, session cleanup in the Wiki session routes,
return-path validation in the shared external-auth contract, flow selection in
the shared browser facade, and capability publication in the Workshop Tavern
host session. Verification then progressed from owner tests to repository-wide
checks and both deployment builds, followed by the shared browser story and two
fresh reviews of the frozen implementation range.

After the initial implementation reached Preview, a real homepage callback
still returned 400. Live deployment and state-Cookie probes ruled out stale
Worker code, start configuration, PKCE/state creation, and current state-JWE
recovery. The account's existing Discord authorization then exposed the missing
bounded case: the provider-owned grant had accumulated `email` as well as
`guilds`. The follow-up therefore widened only the existing known response
capability set, retained the `identify`-only request, discarded extra user
fields at the existing Zod projection, synchronized the user disclosure, and
re-ran repository-wide checks and fresh reviews.
