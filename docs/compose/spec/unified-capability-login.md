# Unified Wiki and Workshop login

## [S2] Unified entry and truthful account presentation

Keep the existing shared browser facade, coordinator, policy, storage owner and
account settings component. Account login and operation-triggered consumer login
use one facade entry with an intent and optional registered consumer policy.
Wiki uses the applause policy and Workshop uses the artifact-download policy.
The existing consumer entry delegates to that operation where still used.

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

A delayed receiver can miss both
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


## Protected consumer previews

Inline login uses the same registered consumer as settings/downloads. Protected preview documents contain only a client shell. Their GET/HEAD APIs reuse artifact-consumer proofs, replay protection and subject limits and expose only current available published content. Signed entry snapshots and opening-directory integrity/source-set checks remain. Cookie access flags still apply; DPoP never grants authoring, review, publication, administration or private content. Prompt completion is bound to the current request; discarded IndexedDB credential reads cannot reestablish authorization after logout.

Term-widget and creator opening-directory hosts install the existing external-auth bridge at their trusted iframe lifecycle. Nested hosts discover native capability in an accessible ancestor but validate messages against the immediate iframe source and configured origin. App and Scripts deployment must match; old independent hosts do not acquire updated bridge code from app-only deployment.

## Verification boundary

Verify settings/inline/operation login, Cookie preference, no error-driven fallback, no session promotion, cancellation, expiry, logout and stale completion with real navigation, WebCrypto and IndexedDB in Chromium/WebKit fixtures. Preserve native-form gesture ordering and external-host regressions. Physical TauriTavern/SillyDroid acceptance requires exact app/Scripts/OS/host provenance and authorized releases; emulation or fixture OAuth is not physical-device, real Discord or production evidence. Log only sanitized paths/status/codes, never credentials, grants, proofs or keys.
