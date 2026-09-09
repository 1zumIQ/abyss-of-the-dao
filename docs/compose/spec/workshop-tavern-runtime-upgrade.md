---
feature: workshop-tavern-runtime-upgrade
status: delivered
updated: 2026-09-09
branch: dev-cf
commits: 02f4b8163e4de6df26776418ccee4d2dd18544dd..e1d2c91ca6b9b0fc51d81c6d6e451fe8c4a0c683
---

# Workshop Tavern Runtime Upgrade

## Report

**What was built** — This follow-up fixes fresh Preview initialization under the
real JS-Slash-Runner parent proxy. The bootstrap resolves the accessible Tavern
document's owning window through `defaultView`, keeping the controller outside
the runner's function-binding and cleanup domain while retaining source-owned
bridge capabilities. Unexpected exceptions receive a generic initialization
failure notice; only recognized runtime admission failures use upgrade/reload
advice. Existing historical ownership, immutable identity, concurrent load and
mutation/disposal protections remain intact.

The modal now separates cold document loading from protocol connection with its
existing phase and single timer: at most 20 seconds for navigation, then the
existing five-second handshake budget from the first load. Repeated load events
and retry offers cannot extend the handshake budget. Successful connection,
closure and failure release the timer. No new state machine or timeout manager
was introduced.

The exact `/workshop/configurations` GET/HEAD document is now public after the
zone-enabled check and uses the directory's one-year ISR policy. It remains a
static, noindex workspace shell with browser-owned personal state. The existing
consumer-layout invalidation covers it. Private APIs, descendants and non-read
methods remain gated. Independent review approved compliance, correctness,
security/data integrity, consistency and complexity for the recorded range.
Nothing was pushed, deployed or published by this task.

**Verification** — Checks on the final implementation completed successfully:

- `pnpm check --concurrency=2`: **56/56 tasks**, including Workshop **4555 tests**
  and Scripts **722 tests**, typechecking, lint and repository validators.
- `pnpm build:cloudflare`: **5/5 tasks**. `pnpm build:vercel`: **5/5 tasks**.
  The emitted Workshop prerender manifest records
  `/workshop/configurations.initialRevalidateSeconds = 31536000`.
- `pnpm --filter @daoyuan/e2e test:workshop-runtime`: **24/24**, Chromium 12 and
  WebKit 12. Covers protected parent initialization, historical ownership,
  current identity skew, actual runner destruction, cleanup of unrelated
  runner-owned state, surviving page runtime, and both open controls.
- Focused Workshop Proxy and configuration CDN admission tests: **116/116**.
  The installed vinext page/RSC handler and final Cloudflare cache adapter
  verify anonymous HTML/RSC one-year TTL and consumer tags, plus final-response
  `Set-Cookie` and private/no-store vetoes. Workshop typecheck, test typecheck
  and lint passed in the completed root check.
- Focused Scripts host tests: **52/52**, including a six-second cold navigation
  followed by the real encoded handshake, never-loaded navigation expiry,
  loaded-silent expiry and non-renewing repeated loads. Bootstrap/notice tests:
  **17/17**. E2E typecheck and lint: **PASS**.
- `git diff --check`: **PASS**. Normal implementation commit hook:
  **37/37 tasks**, with no hook bypass.

The first complete root check failed on an unmodified
`ConsumerReleaseShowcase` test's React `act(...)` warning. Its isolated file then
passed **13/13**, and the entire root check passed on a subsequent run without
parallel builds. No assertion, warning policy or unrelated source was changed;
this is recorded as a transient verification failure, not a proven baseline bug.

Live Safari Web Inspector on the user's iPhone 17 Pro simulator (iOS 26.5)
captured Preview release `20260909114526-02f4b81` failing with
`TypeError: e.Promise.resolve is not a function`, before any runtime/load record
was created. Temporary local bundles then verified the real registered `/dymod`,
physical Tavern button reopening, page close, and a stable visible iframe using
`preview-proxy-cold-load-qa`. The remote Preview page still showed its deployed
access gate; the newly public configuration document was verified locally, not
deployed. Installed scripts were not persistently edited, and temporary servers
were stopped. Native Android remains unverified; the user's Android symptom is
supported by the cold-load regression, not an on-device acceptance claim.

The final parent-protection fixture is self-contained and behaviorally checked
against the complete local helper at JS-Slash-Runner
`4dd4b873f191accb5dd933089ddf36b846458585`; fresh checkouts do not need the ignored
`third-party/` directory. Historical runtime fixtures retain source provenance
and are not archived compiled bundles. Browser tests use actual newly built
entrypoints/controllers with local remote-page/Toastr adapters; no live CDN
cache HIT or Production upgrade is claimed.

**Journey log**

1. Earlier runtime delivery was reviewed at
   `b558f71fa..17c0a85d3` and recorded in `1d0daf706`. Historical ownership,
   immutable/local build identity and deferred disposal remain the foundation;
   this follow-up preserves their full-page upgrade policy.
2. Raw-window fixtures missed the real helper's bound Promise constructor and
   runner cleanup domain. Live Inspector evidence and full-helper red/green
   verification motivated the owning-document boundary repair and portable fixture.
3. The host spent its original five-second handshake budget on navigation too.
   A six-second cold-load regression reproduced that failure; phase-specific
   budgets repair it without granting retries an unlimited deadline.
4. Configurations was already a static shell, but middleware excluded it from
   public documents. The exact route exemption and existing ISR/layout tag owner
   suffice; testing the actual page/RSC pipeline catches cache vetoes that the
   existing Route Handler harness cannot prove.
5. Complete validation recorded one transient `act(...)` failure, followed by
   an isolated pass and a complete successful rerun without changing that test.
   Native Android and remote deployment remain explicit evidence limits.

## [S1] Problem

Updating the Workshop script does not necessarily update the controller in the
Tavern parent window. Bootstrap currently identifies ownership by the latest
complete public API shape, so earlier owned runtimes fail as foreign collisions.
A runtime that passes this check is reused without comparing its loaded release;
the controller keeps its original release ID. Channel or origin changes reject
registration before the button and `/dymod` are installed. Rejections are only
reported to the console.

Historical source demonstrates three relevant shapes: the Symbol-linked public
`images` getter at `de677d9b4`, the `api.open/getImages` handoff at `0d1729767`, and
the `api.open/getEntry/getImages` handoff at `07b10966d`. They have no readable
release identity. Restarting a script iframe preserves these parent-window
singletons. An old enabled global or character script can recreate them after
a full page reload.

Disposal also deletes the parent globals before a pending mutation settles.
The remaining owner latch is module-local, so a separately imported controller
bundle cannot observe that writer through the globals.

The released Preview bootstrap at `20260909114526-02f4b81` also fails on a fresh
host using JS-Slash-Runner's protected `window.parent`. Live iOS 26.5 Safari
inspection captured `TypeError: e.Promise.resolve is not a function`: the proxy
binds function-valued properties, so the returned Promise constructor has no
static `resolve`. No controller or page load record exists at that point.
Treating every such exception as an old-script conflict produces a misleading
reload loop. Existing fixtures used an unwrapped parent and missed this boundary.

## [S2] Design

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

Keep this behavior in the existing Scripts bootstrap/host owner. The current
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

The modal separates cold document navigation from protocol connection using its
existing lifecycle phase and single deadline timer. Frame loading has a bounded
20-second budget; the first document load starts the existing five-second
handshake budget. Retry offers and repeated pre-handshake load events cannot
renew that handshake budget. Closing, failure and successful connection cancel
the active timer. A slow first download is not itself a handshake failure, while
both a never-loaded document and a silent loaded peer still fail visibly.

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

## [S3] Out of Scope

- Runtime hot replacement, automatic uninstall/reload, moving in-flight actions,
  or forcing an unknown/legacy writer to stop.
- New session, snapshot, plan, installation-ledger or Tavern content migrations;
  changes to the completed Safari auth repair or native Tauri CHIPS initialization.
- Automatically disabling or deleting the user's old global/character scripts.
- Push, deployment, CDN publication/promotion/purge, or native app changes.

## Tasks

- [x] T1: Capture old-runtime and release-reuse regressions — acceptance: historical fixtures reproduce the current ownership rejection, and behavior tests expose silent old-release reuse before repair (covers: S1, S2)
- [x] T2: Separate runtime ownership, identity and lifecycle admission — acceptance: only a matching live current instance is reused; legacy, foreign, incompatible and cross-release instances remain intact and cannot be reported as upgraded (covers: S2; depends: T1)
- [x] T3: Protect initialization and final disposal — acceptance: concurrent same-release initialization shares one load, conflicting/uncertain loads do not replace the bridge, and no second controller starts before an existing mutation/disposal finishes (covers: S2; depends: T2)
- [x] T4: Connect visible recovery to both open entrypoints — acceptance: the button and `/dymod` share working open or reload-required feedback, repeated bootstrap does not duplicate handlers/notices, and no automatic reload or content write occurs (covers: S2; depends: T2, T3)
- [x] T5: Verify historical coexistence and reconcile documentation — acceptance: historical-object and built-browser tests cover failure/reload/current-open behavior, and the owning docs distinguish rerun from upgrade (covers: S2; depends: T3, T4)
- [x] T6: Complete repository checks and independent review — acceptance: relevant checks/builds finish, all critical findings are resolved and reverified, complexity review passes, and this document records the reviewed range (covers: S2, S3; depends: T5)

- [x] T7: Repair the real JS-Slash-Runner parent boundary — acceptance: a fresh protected parent initializes and opens the current controller; native runner cleanup removes unrelated runner-owned state while preserving the page runtime; all historical/concurrent regressions still pass and unexpected errors are not mislabeled as old-script conflicts (covers: S1, S2; depends: T6)

- [x] T8: Separate cold page loading from handshake timeout — acceptance: a first document load taking more than five seconds can still connect; never-loaded and loaded-silent frames fail within their own bounded budgets, and repeated load events do not prolong the handshake (covers: S2; depends: T7)

- [x] T9: Make configurations a public long-lived ISR document — acceptance: anonymous GET/HEAD reaches the exact configurations shell without session lookup/cache veto; ISR matches directory, disabled zone and private/write/descendant routes remain gated, and existing consumer-layout invalidation covers the page (covers: S2; depends: T7)
