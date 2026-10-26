# Workshop Tavern runtime upgrade

## Runtime policy

### Upgrade policy

Use explicit whole-Tavern reload for cross-release upgrades. Reuse only a current,
compatible, live runtime whose immutable loaded `releaseId`, channel, canonical
Workshop origin, and optional local `buildId` exactly match the requesting bootstrap. A newer
bootstrap must never report success while continuing a different controller.
Same-release script reruns retain the existing bridge/session reload behavior,
including deferred rebinding during mutation settlement.

Recognized historical runtimes, unsupported lifecycle versions, different
releases/channels/origins, pending disposal, and incomplete old initialization
require visible recovery. Tell the user to finish and save current operations,
disable outdated or duplicate Workshop scripts, and reload the entire Tavern
page. Restarting only the script iframe is insufficient. Do not reload the page
automatically, delete old globals, invoke historical uninstall, or migrate a
running controller into another build.

### Ownership, identity, and lifecycle

Keep this complete bootstrap/host behavior and its tests in `@daoyuan/tavern-runtime`;
Scripts owns configured entrypoints, module URLs, artifact assembly and CDN delivery.
This follows the [capability-package specification](../../architecture/capability-package-boundaries.md),
not a second App-local bootstrap implementation. The current
runtime exposes a small, frozen lifecycle contract with an explicit owner/ABI
identity, its immutable loaded registration, and a readable active/disposal
state. Validate boundary values before using them. This is a live parent-window
capability; it is not a new durable installation record or an auth credential.
The three-method public `DaoyuanWorkshopAPI` keeps its existing behavior.

The mutable `releaseId: local` used by local and test-zone assets is not a code
identity. The existing asset builder fingerprints the ordered four Workshop
bootstrap/controller bundles before substituting the shared local build marker;
unchanged bytes reproduce the same ID, and a change to either side changes both
IDs. The optional `buildId` is embedded into the two entrypoints, not written to
installation data or the release manifest. Published immutable releases continue
to use their existing release IDs. Mixed cached local bundles fail admission.

Separate recognition of ownership from support for the current lifecycle/API,
the registration identity comparison, and liveness. Ownership must not depend
on the latest public API having exactly three keys. Historical recognition uses
the actual published shapes and exact runtime/API reference links; it does not
execute old getters or turn a historical instance into a current TypeScript
runtime. An unknown, orphaned, or mismatched global remains occupied and is never
overwritten. Marker/shape recognition is not a security boundary against other
same-origin scripts.

Enforce identity in both bootstrap admission and `registerBridge`/direct host
installation before bridge activation, publication, session teardown, or DOM
side effects. Do not rewrite the loaded identity when a script re-registers.
Older entrypoints that reach a new controller must not rebind it across releases.

### Initialization and disposal

Resolve the owning window from the accessible Tavern document's `defaultView`.
JS-Slash-Runner's parent proxy is a runner cleanup capability, not the page owner:
it binds constructors and reverts runner writes/removes tagged DOM on pagehide.
Page-scoped controller globals, module insertion and lifecycle must use the
actual document window; bridge capabilities still come from the source runner.
Do not disable or alter the helper's cleanup of unrelated runner-owned state.

Coordinate new bootstrap attempts at the parent-window boundary so simultaneous
same-identity requests share one controller load; a conflicting attempt must not
overwrite the bridge while that load is pending. Recheck the actual loaded
runtime identity before publishing its API or enabling normal open actions.
Use one small page-scoped load record, not a controller manager or an additional
mutation coordinator. A timed-out import cannot be assumed cancelled; uncertain
initialization stays blocked for whole-page recovery. Each joining script bounds
its own wait: destroying the initiating iframe must not leave later runners or
their open actions waiting forever on that iframe's abandoned completion.

An existing bridge without a supported runtime or a recognized current load
record is an incomplete/legacy owner, not proof that the page is free. This also
prevents a newer bootstrap from treating historical early global removal as
permission to start another writer.

For runtimes produced by this change, retain the parent-visible owner while
disposal waits for the existing mutation latch. Public reads become stale and
new registration is refused. Release the owned globals/bridge only after the
existing settlement/disposal boundary completes, and only if their values still
equal this owner's references. Preserve replacement globals and unrelated
listeners. Fully completed disposal permits a later fresh installation.

The modal separates cold navigation, bridge startup and controller readiness
using its existing lifecycle and single host deadline timer. Navigation and post-load
bridge startup each have a bounded 20-second budget; only a valid handshake starts
the host-owned five-second controller-ready budget. The frame bounds only first-offer
discovery and retains the offered port while the host settles that deadline. One
optional, independently versioned
listener-ready request stops legacy offer
rotation and preserves the final offered port through startup. Old clients retain
750-millisecond unsolicited discovery; old hosts ignore the new request. Repeated
requests/load events cannot renew startup, and navigation after a readiness request
or accepted handshake invalidates the document. Closing, failure and successful
connection cancel the active timer. See the current [session policy](../../architecture/workshop-tavern-integration-v2.md#session-runtime-and-public-api)
for mixed-release limitations and recovery stages.

### Open actions and visible feedback

Keep one initialization result/open action shared by the existing button event
and `/dymod`. Register through the current replacement mechanisms; do not add
separate fixes, duplicate listeners, or a second command implementation. Pending
initialization is bounded; failure invokes the same recovery presentation from
either action rather than leaving both silently unusable.

Reuse the host notification capability exposed by JS-Slash-Runner (`toastr` is
copied from the parent by its pinned `iframe/predefine.js`). A small entrypoint
adapter displays fixed, escaped, dismissible and persistent recovery text and
deduplicates repeated notifications. Keep raw errors in the existing console
diagnostics; do not display arbitrary global values, script payloads, or user
content. The presentation must work before a Workshop controller/modal exists
and must not interfere with an old mutation. No new notification framework or
remote diagnostic request is needed. Only a recognized runtime admission failure
uses the upgrade/reload diagnosis. Unexpected initialization exceptions use a
generic failure notice and ask for the existing console diagnostic when the
problem persists; do not display raw exception payloads or claim old-script residue.

### Public configurations and caching

The exact `/workshop/configurations` document (including its trailing-slash form)
is public for GET/HEAD after the existing enabled-zone check, like the published
directory. It renders a static client workspace shell and no user-specific server
state. Use the existing public-document cache policy and one-year ISR period;
keep its existing noindex metadata. The existing consumer-layout invalidation
also owns this document. Configuration descendants, non-read methods, private
session data and write APIs retain their existing gates. Do not add another
cache owner or request-time Registry read to this static shell.

### Compatibility and verification

Treat old enabled scripts, immutable CDN URLs, cached modules and retained
parent-window globals as a supported mixed lifecycle. Preserve the public global
names, public API behavior, button name, slash command, Tavern message protocol,
installation data, auth, and existing write/settlement rules. Update the owning
integration/schema documents to distinguish script rerun from controller upgrade.

Regression fixtures load the actual historical object shapes, with source commit
provenance; a current runtime with a different release ID is not historical ABI
coverage. Cover old/new ordering, current same-release reruns, mismatched release,
channel and origin, hostile getters/foreign globals, concurrent initialization,
load failure/timeout, initiating iframe destruction during a pending load,
pending mutation disposal, completed disposal/reinstall,
and both real open entrypoints. Verify a fresh parent can open the current
controller after the user removes duplicate scripts and reloads.

Run focused tests first, Scripts typecheck/lint and unit suites, module/entrypoint
boundaries, built asset/browser regressions, and relevant root checks/provider
builds. A fresh independent reviewer must separately judge compliance,
correctness, consistency, and whether each added lifecycle state/abstraction is
necessary. Local validation must not be described as a CDN release or live
TauriTavern upgrade.
