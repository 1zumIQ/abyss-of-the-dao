---
feature: unified-capability-login
status: in-progress
updated: 2026-09-26
branch: codex/unified-capability-login
---

# Unified Wiki and Workshop Login

## Report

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
- [ ] T5: Independently review and finalize delivery — acceptance: spec/correctness/consistency/complexity findings are resolved or documented; delivery evidence and reviewed commit range are recorded. (covers: S4; depends: T4)
