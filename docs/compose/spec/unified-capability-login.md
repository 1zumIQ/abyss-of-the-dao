---
feature: unified-capability-login
status: in-progress
updated: 2026-10-04
branch: codex/unified-capability-login
commits: 1a435f7dd7abef17f6652d0746d396ab5c0c1311..55c490187f0dafbf05cd0ff6184c36940003c425
---

# Unified Wiki and Workshop Login

## 2026-10-04 follow-up audit

The follow-up starts from `dev-cf` at
`ae6d18e34b1c12e3da1fa3698e5773573e83bbdc` (PR4). Its authoritative logout
confirmation, session generations, deterministic WASM and CPU concurrency
changes remain intact. The report below records the earlier implementation and
native investigation; it is not evidence of a new physical-device run.

At this baseline, both account settings wrappers already request their existing
consumer policy. The remaining Workshop inline login action requested only a
Cookie session, while embedded entry and opening-directory previews still
required Cookie access before rendering content. A successful reader login could
therefore coexist with another login requirement. Slow consumer preflights could
also reopen dismissed prompts, and an IndexedDB read already in progress could
re-adopt credentials after local logout discarded that read.

The repair gives inline login the same registered consumer as settings and
downloads, binds prompt completion to its current request, and rejects discarded
credential reads. Protected preview documents carry only a client shell. Their
GET/HEAD APIs reuse the artifact consumer's proof, replay and subject limits,
and expose only current available published content already downloadable by that
consumer. Entry projection uses the same signed snapshot and admission rules as
the artifact; opening-directory integrity and source-set checks remain in place.
Cookie access flags still apply. No DPoP authorization becomes a Cookie session,
Workshop actor or permission to create, manage, publish or read private content.
The authoritative endpoint set is in `discord-auth-spec.md` and the shared policy.

The term-widget entry already installs the existing external-auth host bridge.
The creator opening-directory host also needs that bridge at its own trusted
iframe lifecycle. Nested hosts must discover the existing native capability in
an accessible ancestor while validating messages against the immediate iframe
source and configured origin. This requires a Scripts release alongside app
changes; an old independently published creator cannot acquire new host code
from an app-only rollout.

### Physical-device acceptance still required

Use an authorized Preview release of the matching application and Scripts code;
record the exact app, Scripts, OS and host versions. Do not infer physical iOS or
Android results from Linux WebKit or Playwright device emulation.

1. In TauriTavern and SillyDroid, open normal Workshop settings, consent and use
   the single Discord login action. Complete any explicit continuation or native
   permission prompt, authorize externally, then return to the original frame.
   Confirm one connected state and no second OAuth for download and exact-entry
   preview. Repeat from inline login and a download-triggered prompt.
2. Open a term-widget Workshop entry and creator opening directory. Confirm
   preview content after the same login, including a nested creator frame. In a
   Cookie-blocked context confirm the server rejects authoring/admin/private
   operations; a visible disabled control alone is insufficient evidence.
3. Cancel before navigation, retry, click repeatedly, refresh, background/return,
   and let an attempt expire. Confirm no duplicate navigation, stale prompt or
   stale successful login. Logout during loading, refresh again, and confirm
   protected content requires login; retain the existing cross-partition logout
   limitation described in the auth specification.
4. Repeat with Cookies available and unavailable. Record only sanitized endpoint
   paths, status/error codes and chosen capability outcomes, never Cookie values,
   grants, proofs, poll secrets or private keys. If the host blocks all popup or
   external navigation, report that capability failure and the displayed recovery
   action; a real user gesture or provider authorization cannot be simulated away.

Local fixture coverage uses real browser navigation, WebCrypto and IndexedDB
with isolated provider and persistence adapters. It does not verify real Discord,
remote Redis, a Production publication or native cold-restart persistence.

## Report

**Amendment in progress** — The specifically identified connected-account
explanation has been removed; the other privacy, legal and account UI is retained.
The focused settings suite passes 7 tests and ESLint, and the updated component
was rendered at 390×844. Native reproduction is now running in iPad Pro 13-inch
(M5), iPadOS 26.5, TauriTavern 2.2.0 (`3a8c5401c859`). The original app origin is
`tauri://localhost`; the Production applause widget and Wiki iframe have reached
a real DPoP attempt (`201`) and result polling (`200`). The simulator is waiting
at Discord account login. A fresh authorization attempt is required after that
interactive login to avoid confusing setup-time expiry with the reported failure.
No callback outcome or reproduction of the reported post-authorization failure
has been established yet. The observations do not verify reported iPadOS 26.3.1.

**What was built** — Wiki and Workshop account settings now use the same shared
login operation as registered consumer actions. Embedded login requests Storage
Access on the real click, preserves native Cookie navigation when access is
granted, and selects the registered DPoP consumer after an explicit Cookie
round-trip miss. Browser and native-host flows reuse the existing bound attempt,
polling, cancellation, deadlines, nonextractable key and persistent generation
CAS. Async browser preparation uses the existing continuation button and native
navigation without depending on an opener or popup handle.

Both account settings surfaces present one connected state and logout action.
Consumer credentials show a generic Discord identity; real profile data and
Cookie session remain distinct. Authoring retains its full-session requirement
and now exposes the existing top-level browser recovery action. Failed logout
remains retryable. Re-reading a grant also refreshes its time-dependent public
authorization projection, so a grant that expires during a long-lived page no
longer hides re-login. No new dependency or authentication authority was added.

Late native-host subscribers request the existing capability after installing
their listener. The host responds only after its owning ready handshake and
retains its unsolicited announcements for older frames. Independent review
approved spec compliance, correctness/security, consistency and complexity for
the recorded range after one expiry-state correction. This is a local source
delivery; the capability-discovery repair needs an updated Scripts host alongside
the application deployments. No push, deployment or asset release was performed.

**Verification**

| Command / check | Observed result |
| --- | --- |
| `pnpm check --concurrency=2` | 57/57 tasks passed before the narrow review correction. Wiki: 1782 passed / 34 conditional skips; Workshop: 5302 passed; Scripts: 970 passed. |
| Normal correction commit hook, `pnpm check:affected` | 44/44 tasks passed after the correction, covering affected sources. Workshop: 5303 passed; Wiki: 1782 passed / 34 conditional skips; Scripts: 970 passed; Auth: 298 passed. |
| `pnpm --filter @daoyuan/auth exec vitest run` | 24 files / 298 tests passed after the correction. |
| `pnpm --filter @daoyuan/auth typecheck` and `pnpm --filter @daoyuan/auth lint` | Passed after the correction. |
| `pnpm --filter @daoyuan/workshop exec vitest run src/modules/shell/ui/WorkshopAccountSettingsDialog.test.tsx src/modules/shell/ui/WorkshopHeader.test.tsx src/modules/shell/ui/WorkshopLoginAction.test.tsx src/modules/shell/ui/useWorkshopBrowserAuth.test.tsx` | 4 files / 35 tests passed after the correction, including expiry while the same page remains alive. |
| `pnpm --filter @daoyuan/workshop exec tsc -p tsconfig.test.json --noEmit` and focused settings-test ESLint | Passed after the correction. |
| `pnpm --filter @daoyuan/wiki exec vitest run src/app/composition/AuthClientComposition.test.tsx` | 51 tests passed after the correction. |
| `pnpm validate:module-boundaries` | Passed for 4073 production sources; the repository gates also include this check. |
| `pnpm build:cloudflare` | Repeated after the correction: 5/5 tasks passed. |
| `pnpm build:vercel` | Repeated after the correction: 5/5 tasks passed. |
| `pnpm exec playwright test --config e2e/dpop-browser.playwright.config.ts --reporter=line` | Repeated after the correction: 10/10 passed, including existing external-host coverage and real cross-site iframe settings flows in Chromium, WebKit and an iPad WebKit context. |
| `pnpm test:e2e:auth:cookie-flow` | Repeated after the correction: 10/10 Chromium/WebKit cases passed. |
| Shared `AccountSettingsDialog` rendered with agent-browser | Local component fixture at 1024×768 and 390×844: connected state, logout, consent and reconnect verified; screenshots inspected; no console errors or clipping observed. |
| `git diff --check` | Passed. Own build-generated Catalog search changes were restored and excluded from the feature. |

Fail-first regressions reproduced the settings/consumer split, ordinary iframe
policy gap, late host discovery, pre-ready discovery rejection, long Storage
Access prompt timing, missing authoring recovery, restored Wiki OAuth error
loading, and same-page authorization expiry. The final regression assertions
verify visible controls, public state, messages, navigation and persisted effects.

The browser tests run actual OAuth/PKCE, signing, proof verification, WebCrypto
and IndexedDB with local provider and persistence fixtures. Cookie loss is
controlled by dropping the probe writer's `Set-Cookie`; Chromium explicitly
simulates absent Storage Access APIs, while WebKit uses native denied access.
The settings browser entry is a minimal facade harness; actual component wiring
is covered by React integration tests and the shared-component rendering check.
Tests verify the registered resource-authentication boundary, not actual artifact
bytes or production rate-limit storage. Reload persistence is not native cold
restart persistence. Real Discord, a physical iPadOS 26.3.1 device, and native
TauriTavern on that OS were not verified; their reported failure cannot be declared
reproduced or fixed solely from these fixtures. No reliable browser fail-first
claim is made for early fixture capability-arrangement failures.

**Journey log**

1. Settings requested a complete Cookie session while downloads requested a
   registered consumer. Unifying the operation required preserving permission
   classes separately from the visible connection state.
2. Safari navigation must stay inside native Storage Access fulfillment. Human
   permission-response time also needs the existing login deadline, rather than
   the shorter network-preflight deadline.
3. A fresh continuation click can start bound DPoP navigation without a popup
   handle, opener or BroadcastChannel; the existing attempt poll owns completion.
4. One ready announcement and a next-task repeat cannot guarantee late
   subscription. A single discovery request recovers an already-announced
   capability; installing the host listener at ready preserves the handshake gate.
5. Independent review caught time expiry without a generation change. Refreshing
   the existing public projection on reads, with equality suppression, restored
   re-login without introducing UI timers or another authorization state source.

## [S1] Problem

The account settings entry requests a full Cookie session, while downloads and
applause request registered consumer authorization. When embedded Cookies cannot
return, a user can authorize from a download but cannot connect from settings.
The connected consumer is then presented alongside another login button.

Ordinary browser embeds unconditionally select Cookie navigation. Only an
external-browser host can reach the existing DPoP attempt and polling path. This
omits Cookie-blocked Safari/iPad browser embeds from the capability matrix.
iPadOS 26.3.1 is reported as failing inside TauriTavern after Discord authorization
succeeds. Audit the native capability announcement, original
iframe, external-browser return and credential storage as that report's path;
the ordinary browser gap is a separate matrix omission, not its proven cause.

## [S2] Unified entry and truthful account presentation

Keep the existing shared browser facade, coordinator, policy, storage owner and
account settings component. Account login and operation-triggered consumer login
use one facade entry with an intent and optional registered consumer policy.
Wiki uses the applause policy and Workshop uses the artifact-download policy.
The existing consumer entry delegates to that operation where still used.

The user confirmed that the existing permission boundary is preserved.
Settings expose one Discord login action and one connected/logout presentation
for either a real Cookie account or a valid consumer authorization. DPoP grants
do not contain a display profile: show a generic connected identity without
inventing a username/avatar or populating Cookie session, WorkshopActor or RBAC.
Explain useful available actions, not transport names. Cookie-free Workshop
users can download/apply content; authoring retains the existing full-session
entry and top-level recovery. Preserve explicit full-session requirements.

Opening settings restores existing authorization with the shared credential
owner. Login, logout, cancellation and errors remain in the same dialog. A
failed persistent logout remains visible and retryable. Expired/superseded
authorization must not be presented as a current full session.

## [S3] Capability selection and navigation

Select by actual capabilities, not OS/version. Top-level pages preserve their
existing Cookie popup/redirect behavior. Embedded registered consumers prefer
Cookie and can use DPoP after a fresh, explicit Cookie round-trip miss, with or
without an external-browser bridge. Unknown capabilities, network errors,
invalid responses and authorization failures are never evidence for fallback.
Reject unregistered surface/policy combinations and keep full sessions Cookie-only.

Preserve the Safari repair: from the actual login click, ordinary embeds request
Storage Access first. If granted, native Cookie form submission stays in that
native fulfillment callback, before any awaited network work. Otherwise perform
capability selection within the active login generation. Async preparation must
not disable the action needed to request storage access.

When asynchronous preparation requires a new browser gesture, reuse the current
`authorize` continuation in the same dialog. The next click directly performs
native navigation. Do not reserve blank windows, require a WindowProxy, navigate
the embedding document away, or add a parallel popup state machine. DPoP popup
navigation opens only the exact same-origin start URL already verified against
the bound attempt. It uses the existing bound attempt/result polling, independent
of opener or BroadcastChannel availability. Verified native hosts keep their
external-browser adapter. Freeze the transport before OAuth starts.

The user approved the full scope on 2026-09-26. A delayed receiver can miss both
existing host capability announcements; recover it with one request after the
frame listener is installed. The host validates the exact frame Window/origin
and resends its existing announcement. This adds no polling or acknowledgement
state. The request is an additive Envelope v2 message: existing capability/open
shapes stay unchanged, and original ready announcements continue supporting old
frames. Old hosts safely ignore the request; recovery after both announcements
were missed requires the updated Scripts host. This bridge has independent
host/frame release lifecycles, unlike short-lived OAuth attempt records.

Reuse deadlines, AbortSignal, generation checks, nonextractable WebCrypto keys,
IndexedDB CAS, binding validation and credential cleanup. New browser support
does not change grant/access token formats, TTLs, resource allowlists, Cookie
writers, OAuth state/PKCE, Redis, API or existing host-message shapes. Existing stored
bytes and independently deployed clients remain supported by current readers.

## [S4] Verification and complexity constraints

First reproduce the settings consumer omission and ordinary iframe policy gap
with failing behavior tests. Prove settings-origin login/connection/logout,
Cookie preference, no fallback on probe errors, no full-session promotion,
cancellation/deadline/stale completion, and the existing Cookie gesture order.
Exercise ordinary embedded browser DPoP with real WebCrypto and IndexedDB, real
navigation to local fixture OAuth, and a verified resource request in Chromium
and WebKit; include an iPad viewport/device context. Preserve existing Cookie
and external-host regressions. Fixtures are not real Discord or physical iPad
evidence; report these limits explicitly.

Run focused checks, module boundary validation, repository checks and both
provider builds. Verification finishes before an independent review of spec
compliance, correctness, consistency and justified complexity. Prefer deletion
and convergence over new abstractions, duplicated login orchestration, capability
registries, caches or dependencies.

## [S5] Out of scope

Expanding DPoP into authoring, review, publication, private assets or admin APIs;
native TauriTavern/WebKit changes; new credentials or auth infrastructure; changing
consent/legal versions; external writes, push, deploy or release.

## [S6] Focused copy removal and native iPad reproduction

The user narrowed the UI amendment to the screenshot's Workshop connected-account
supplement beginning “可下载并应用 Workshop 内容”. Remove that explanatory paragraph
without replacement. Preserve the rest of the account layout, privacy disclosure,
legal document link, explicit consent, and current protocol version.

Reproduce the clarified failure in an actual iPad simulator running TauriTavern:
Discord authorizes successfully, then login fails. Record app/runtime versions,
loaded application origin and asset provenance, callback outcome and the original
iframe's result/credential-establishment outcome. Observe only sanitized status,
path and error facts; never log Cookie, token, grant, poll secret or private keys.
Use the available iPadOS 26.5 runtime and disclose that it differs from reported
26.3.1. Do not substitute Playwright device emulation for this native run. Correct
a demonstrated DaoYuan root cause at its existing owner, retaining S2/S3 boundaries;
do not weaken native storage/Cookie policy or credential protection to make a test
pass. Record an unreproduced result or concrete environmental blocker honestly.

## Tasks

- [x] T6: Remove the specifically identified explanatory paragraph — acceptance: connected Workshop settings omit the screenshot's paragraph; other account, privacy and consent UI is preserved. (covers: S6)
- [ ] T7: Reproduce the post-authorization outcome in native iPad TauriTavern — acceptance: actual simulator/app versions, callback and original-frame outcomes are captured with sanitized evidence and precise limitations. (covers: S6)
- [ ] T8: Resolve demonstrated login blockers and independently review the amendment — acceptance: any in-scope cause found by T7 has a focused regression and verified repair; UI/native findings and complexity review are recorded. (covers: S6; depends: T6, T7)
