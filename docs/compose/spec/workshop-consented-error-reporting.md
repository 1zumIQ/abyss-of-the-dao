# Workshop consented error reporting

Source ownership follows the [capability-package specification](../../architecture/capability-package-boundaries.md): Monitoring owns shared consent/reporting infrastructure, Tavern Runtime owns the complete host reporting lifecycle, and the target Workshop Client package owns Workshop-specific browser/shell/embed integration. App configuration binds the deployment flag, DSN and configured startup. Business failure classification stays with its owning capability and tests. This ownership update does not claim completed moves or authorize remote reporting.

## Consent and storage

The settings dialog exposes an accessible error-reporting switch to signed-in and anonymous users. It defaults off and explains that exception names, messages, stacks and supported Error cause chains may contain character, worldbook or Regex content. Turning it off prevents new remote reports while local console and copied diagnostics remain available.

The preference belongs to the current browser storage context and uses a new Envelope v1 lineage decoded from `unknown` with Zod. Missing, corrupt, future or unavailable storage means off. Update the visible setting only after a successful write and readback; storage failure keeps reporting disabled. Separate sites and partitioned storage do not promise synchronization. Server/background operational monitoring has separate ownership.

A deployment enable flag and valid DSN are necessary. Display unavailability honestly when either is missing. Initialize the browser SDK lazily after consent. Both `beforeSend` and the final transport enforce consent: clear attachments, accept only individually marked filtered error events, and synchronously reread consent before sending. SDK internal events that skip `beforeSend` must not bypass transport. Failure to report never changes the business outcome or preference.

The always-imported browser reporter owns local console evidence and failure IDs without importing the SDK. The consented bootstrap installs its optional remote reporter and owns SDK initialization and capture. Deployment environment is derived from the existing build target; it is not an additional operator setting. Final events retain that environment, while owner-classified failures retain their stable business fingerprints and unclassified global exceptions use SDK grouping.

## Allowed data

With explicit consent, retain the original Error name, message, stack and supported cause chain. Do not attach user identity, requests/responses, cookies, headers, breadcrumbs, attachments, Session Replay, performance traces, arbitrary Error properties or page content. Exception text itself may contain private values; the setting must state this. Non-Error values produce a fixed category without inspecting arbitrary objects. Diagnostic IDs are correlation values, not delivery receipts.

## Tavern boundary

`workshopTavernFailureReporter` is the single host failure owner and keeps local console behavior; [host operation scopes](./tavern-runtime-host-operations.md#reporting) deliver each failure to it once and never deliver expected endings. Tavern events also carry the operation's trace ID, a fingerprint for owner-classified failures and allowlisted host evidence: timings, phases, statuses and request framing, never names or content. Capture original exceptions directly in the Tavern realm with the maintained Sentry Browser SDK; do not copy raw exceptions across realms. Bootstrap delegates to the installed current controller only when valid consent exists. Safe Workshop summaries remain available and share the existing `actionId`; they do not cause another host capture or business retry.

An independent Zod-decoded diagnostic control Envelope v1 sends consent plus `channelId/sessionNonce` via `window.postMessage`. Accept only the current iframe `contentWindow`, exact Workshop origin and current connection identity. Closing, leaving or invalidating the connection revokes consent immediately. Old pages/scripts ignore this independent message; shipped frame v1/host v6 business messages and handshake bytes remain unchanged. Future control versions require reader-first rollout.

The channel's explicit build input injects the same destination DSN as Workshop. Missing/invalid DSN keeps reporting local. The optional SDK is a separate ESM asset loaded only after consent and included in the Script Release Manifest v6 byte-validation closure; retain shipped v1-v5 readers. Scripts transport repeats the final event and current-connection consent check. Do not enable global automatic capture or ancillary telemetry.

Workshop and Scripts use the browser-safe `@daoyuan/monitoring/sentry` DSN parser while retaining their own configuration sources and failure behavior. Tavern derives environment and release from its validated controller registration. Ordinary Scripts zone builds include the public DSN in their Turbo cache inputs as well as the explicit release path.

Before an iframe has supplied verifiable consent, startup and connection exceptions remain local. Final capture, changed targets and invalid sessions use fixed safe categories while preserving existing failure codes, stages and partial-apply recovery.

## Wiki browser

The Wiki uses the same consent store, lazy loader, SDK configuration, consent checks and settings section through `@daoyuan/monitoring` and `@daoyuan/ui/error-reporting-settings`, with its own deployment flag and the Workshop destination DSN. Wiki and Workshop share an origin and therefore one stored choice, so the shared disclosure covers both apps and the Tavern connection. Wiki server reporting is operational monitoring, not consented browser reporting; see the [observability guide](../../operations/observability.md#wiki-server-failures).

## Release and verification requirements

Before enabling remote reporting, verify Sentry retention and processing locations, update public disclosures and legal versions, and obtain release authorization for configuration, deployment and CDN publication. Implementation alone does not establish production enablement.

Use the real SDK with a memory transport to verify emitted data, default-off behavior, storage failures, cross-tab changes, revocation during lazy loading, source/identity rejection and each asynchronous rejection stage. Verify compiled registration/DSN, actual asset dependency graphs and uploaded bytes, historical Manifest v1-v5 and independent control wire v1. Avoid mocked SDK implementations and assertions about private call choreography.
