---
feature: workshop-tavern-runtime-upgrade
status: in-progress
updated: 2026-09-09
branch: dev-cf
commits: 9ed0a4a32a5593ce6f0f3907044f03ca64f366d4..2390e4bb685cdc44fbb375f197a6bcac2123e2e5
---

# Workshop Tavern Runtime Upgrade

## Report

**What was built** — Workshop bootstrap now distinguishes historical ownership,
current lifecycle support, immutable controller identity, and liveness. Only an
active matching controller is reused. Historical, mismatched, unsupported, or
uncertain owners remain intact; both the existing button and `/dymod` present
persistent, dismissible advice to save work, disable outdated/duplicate scripts,
and reload the whole Tavern page. Fresh installation after that reload opens the
current controller. There is no automatic hot replacement or reload.

Concurrent matching runners share one parent load. Every joining runner bounds
its own wait, including after the initiating iframe is destroyed. Late imports
cannot free the uncertain owner or start a second controller. Disposal keeps the
parent-visible owner until the existing mutation settlement completes. Mutable
local builds receive a stable shared fingerprint in their bootstrap/controller
bundles, so the label `local` cannot hide changed code. The public API, commands,
message protocol, durable data and completed Safari auth repair are preserved.

Independent review approved the complete feature after its one blocking finding
was repaired and reverified. Compliance, correctness/security/data integrity,
codebase consistency, and necessity of added complexity each passed. All changes
are local commits; no push, deployment, CDN release, or native Tauri change occurred.

**Verification** — Final implementation checks completed successfully:

- `pnpm check --concurrency=2`: **56/56 tasks**, including Scripts **711 tests**,
  typechecking, lint and repository validators; 50 cached tasks.
- `pnpm build:cloudflare`: **5/5 tasks**, 4 cached.
- `pnpm build:vercel`: **5/5 tasks**, 4 cached.
- `pnpm --filter @daoyuan/scripts exec vitest run src/modules/workshop/tavern/entrypoint/bootstrap.test.ts`:
  **15/15** focused bootstrap tests.
- `pnpm --filter @daoyuan/e2e test:workshop-runtime --grep 'destroying the initiating'`:
  **2/2**, Chromium and WebKit, with native browser timers and two iframe
  replacements per case. Both cases failed before repair because no recovery
  notice appeared within 22 seconds; after repair both completed successfully.
- `pnpm --filter @daoyuan/e2e test:workshop-runtime --grep-invert 'destroying the initiating'`:
  **18/18**, covering three historical runtime shapes, release/channel/origin
  mismatches, concurrent loads, repeated opens, full-page recovery and bundle skew.
- `pnpm --filter @daoyuan/e2e typecheck` and `pnpm --filter @daoyuan/e2e lint`:
  **PASS**. `git diff --check`: **PASS**. The implementation commit's normal
  `pnpm check:affected` hook completed **43/43** tasks.
- Earlier integrated validation also passed `pnpm validate:module-boundaries`
  (**3972 production sources**) and the actual zone-backed
  `e2e/cross-zone/workshop-tavern.spec.ts` JS-Slash-Runner `/dymod` case (**1/1**),
  including the emitted local fingerprint, real Workshop handshake and
  uninstall/rebootstrap. The latter used direct local Workshop/Scripts origins
  and ran before the final joining-wait repair; the final bundled-browser suite
  above verifies that repair.

Historical fixtures reconstruct the shipped source shapes at `ff1eb015a`,
`18f1cc61c`, and `37db795a9`; they are not archived historical compiled bundles.
The isolated browser suite executes newly built real entrypoints/controllers,
with local adapters for Toastr and the remote Workshop page. Its results do not
claim a live TauriTavern or Production upgrade. A composed local Wiki proxy run
hit an iframe handshake timeout; direct zone origins passed. No baseline was
established for the proxy failure, and it is not classified as pre-existing.

**Journey log**

1. Historical ownership links, not the latest API key count, identify prior
   runtime cohorts. Recognition does not grant permission to execute or uninstall
   them; full-page recovery is the approved compatibility policy.
2. A module-local singleton cannot fence another emitted controller bundle.
   Keeping the existing parent owner until mutation settlement closes that gap
   without introducing a second mutation coordinator.
3. `releaseId: local` is mutable. A deterministic fingerprint in the existing
   builder distinguishes code changes without another manifest or storage lineage.
4. Independent review reproduced a destroyed-iframe timer failure missed by
   concurrent tests that kept both runners alive. Each joining runner now owns
   its deadline; real destruction and native timers are retained in regression tests.
5. Provider builds regenerated timestamp-only catalog outputs; those were
   compared as parsed JSON and restored. Local proxy limitations were investigated
   using direct zone origins while preserving the user's existing dev configuration.

## [S1] Problem

Updating the Workshop script does not necessarily update the controller in the
Tavern parent window. Bootstrap currently identifies ownership by the latest
complete public API shape, so earlier owned runtimes fail as foreign collisions.
A runtime that passes this check is reused without comparing its loaded release;
the controller keeps its original release ID. Channel or origin changes reject
registration before the button and `/dymod` are installed. Rejections are only
reported to the console.

Historical source demonstrates three relevant shapes: the Symbol-linked public
`images` getter at `ff1eb015a`, the `api.open/getImages` handoff at `18f1cc61c`, and
the `api.open/getEntry/getImages` handoff at `37db795a9`. They have no readable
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

- [ ] T7: Repair the real JS-Slash-Runner parent boundary — acceptance: a fresh protected parent initializes and opens the current controller; native runner cleanup removes unrelated runner-owned state while preserving the page runtime; all historical/concurrent regressions still pass and unexpected errors are not mislabeled as old-script conflicts (covers: S1, S2; depends: T6)

- [ ] T8: Separate cold page loading from handshake timeout — acceptance: a first document load taking more than five seconds can still connect; never-loaded and loaded-silent frames fail within their own bounded budgets, and repeated load events do not prolong the handshake (covers: S2; depends: T7)

- [ ] T9: Make configurations a public long-lived ISR document — acceptance: anonymous GET/HEAD reaches the exact configurations shell without session lookup/cache veto; ISR matches directory, disabled zone and private/write/descendant routes remain gated, and existing consumer-layout invalidation covers the page (covers: S2; depends: T7)
