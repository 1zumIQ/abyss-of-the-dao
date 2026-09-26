---
feature: unified-capability-login
status: delivered
updated: 2026-09-26
branch: codex/unified-capability-login
commits: 1a435f7dd7abef17f6652d0746d396ab5c0c1311..55c490187f0dafbf05cd0ff6184c36940003c425
---

# Unified Wiki and Workshop Login

## Report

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
iPadOS 26.3.1 is reported as failing inside TauriTavern. Its exact failing step
has not yet been supplied. Audit the native capability announcement, original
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

## Tasks

- [x] T1: Unify the browser login operation and capability matrix — acceptance: account intent can use registered consumers; ordinary embedded Cookie misses select DPoP; delayed subscribers recover host capability through one validated request; Cookie/full-session and probe-error boundaries remain proven. (covers: S2, S3)
- [x] T2: Reuse bound DPoP attempts through native browser navigation — acceptance: a fresh continuation click opens the verified attempt without a popup handle; polling completes safely or terminates on cancellation/deadline; existing host navigation passes. (covers: S3; depends: T1)
- [x] T3: Connect Wiki and Workshop account dialogs — acceptance: users can connect and disconnect from settings in Cookie-free environments, see one truthful connected state, and retain full-session authoring recovery. (covers: S2; depends: T1)
- [x] T4: Verify the browser matrix and integration boundaries — acceptance: focused and browser regressions, repository checks and builds have recorded results; any device/environment limits are explicit. (covers: S3, S4; depends: T2, T3)
- [x] T5: Independently review and finalize delivery — acceptance: spec/correctness/consistency/complexity findings are resolved or documented; delivery evidence and reviewed commit range are recorded. (covers: S4; depends: T4)
