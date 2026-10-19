# ADR: Separate public API discovery from content readiness

> Status: Implemented. Date: 2026-08-27. Entry snapshot amendment: 2026-08-28.
>
> Workshop is released. The first-release change below is historical; subsequent public API/artifact evolution follows [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Specifications: [readiness](../compose/spec/workshop-public-api-readiness.md), [public error codes](../compose/spec/workshop-public-api-error-codes.md), and [installed entries/term widget](../compose/spec/workshop-installed-entry-api-term-widget.md). Predecessor: [runtime image API](../compose/spec/workshop-runtime-public-images-api.md).

## Context

The old frozen parent-window facade exposed `open()` and a synchronous images getter. Installation/character changes cleared content and started an asynchronous ownership/Worldbook/Regex/ledger scan; a present facade therefore did not imply ready content. Early reads threw a generic unavailable error without a reliable completion signal.

JS-Slash-Runner 4.8.14 provides `initializeGlobal`/`waitGlobalInitialized`. Publication wakes consumers already waiting and makes the Tavern value available through iframe getters. This only discovers a name: it does not establish ownership, report failure, uninstall, or model repeated content generations.

## Decision

### D-001: Separate discovery and content readiness

`waitGlobalInitialized('DaoyuanWorkshopAPI')` establishes a safely owned frozen facade, not successful content. Read current content with `getEntry(): Promise<WorkshopEntryIndexEnvelopeV1>` and `getImages(): Promise<ImageIndexV2>`, both joining the Host's current generation attempt.

Publish the facade as soon as safe, even with empty/failed content, so `open()` remains available. The first-release API replaced the synchronous getter with methods, without Promise getters, `ready() + images`, aliases, or fixed-delay examples. Treat the helper's fulfilled value as `void`; after waiting, read the iframe global proxy rather than relying on a generic return declaration.

### D-002: Host owns the facade; bootstrap publishes its name

Host creates/freezes one facade and exposes it through frozen `runtime.api`; `runtime.api.open` and `runtime.open` are the same closure. Host mounts only `window.__DaoyuanWorkshopRuntime__`. Bootstrap verifies Runtime ownership and publishes with `initializeGlobal('DaoyuanWorkshopAPI', runtime.api)` as the sole public-global writer.

Explicit `runtime.api` replaces the old owner symbol/second facade. Before publication reject foreign values; afterward read back exact identity. The internal runtime property is not a supported third-party entry.

Only the first successful exact publication emits the existing payload-free internal entry invalidation so an earlier term source can refresh. Same-value repeat and failed publication emit none; this is not public subscription.

### D-003: Global initialization is a required capability

Validate `initializeGlobal` shape before Host/bridge effects. Missing, malformed, or synchronously failing capability fails closed under bootstrap diagnostics. Direct assignment fallback is forbidden because it cannot wake earlier helper waiters and creates load-order-dependent behavior.

### D-004: Uninstall terminates Runtime and API identity

Repeated live bootstrap reuses the exact Runtime, registers its bridge, and republishes the same facade idempotently. `uninstall()` irreversibly disposes it and deletes only globals still exact-equal to its own values; foreign replacements remain untouched.

Retained `open` becomes inert; pending/future content calls reject, and retained `registerBridge()` rejects. No old reference revives the identity. During a real in-flight mutation, exact internal ownership retains Controller/session/port until terminal ACK; a new install fails before mount/subscription/scan/modal effects until that owner drains.

After cleanup, bootstrap creates/publishes a new identity. Controller exports an explicit idempotent install function invoked every bootstrap, so ESM caching does not suppress installation decisions. Do not use cache-busting URLs, once-only top-level effects, or resurrectable tombstones.

### D-005: Waiters follow the latest generation

One shared completion serves all same-generation entry/image calls. Replacement settles the old internal completion; resumed callers compare attempt identity and loop onto the newest completion. They never return stale results or expose a superseded error/retry protocol.

A terminal completion contains stable classification or a recursively frozen content snapshot, rather than pointing to a second nullable cache. Return only after confirming the attempt remains current. Uninstall settles disposed completion so retained waiters terminate. Calls launch no extra scan/poll/retry state machine.

### D-006: Bootstrap failure has no second public protocol

Do not add failure/status globals/events, fake facades, ready promises, or JS-Slash-Runner private event calls. Existing bootstrap diagnostics report injection/install/publisher/readback errors.

If first publication fails, remove only the newly written exact-equal public property; retain Host-owned internal Runtime for idempotent retry. Preserve existing successful publication and foreign replacement. Helper waiting has no cancellation/failure channel. Callers may impose an external deadline but cannot claim it cancels the helper; content methods have no universal timeout.

### D-007: Image errors describe caller recovery

The public contract promises only `code`:

| Code | Meaning |
| --- | --- |
| `WORKSHOP_IMAGES_EMPTY` | Trusted completed content has no images. |
| `WORKSHOP_IMAGES_INVALID` | Workshop data cannot safely produce a complete ImageIndex v2. |
| `WORKSHOP_IMAGES_READ_FAILED` | Host reading could not complete. |
| `WORKSHOP_API_STALE` | The retained API identity is disposed. |

The first-release change removed `WORKSHOP_IMAGES_UNAVAILABLE`. Classify once at the narrowest boundary with complete evidence. Do not expose reason/stage/fields/IDs/cause/raw exception/retryability/metadata, convert invalid into empty, or publish stale/partial/fabricated-empty data. Internal diagnostic owners retain detail. Attempt classification stays stable; existing lifecycle events create new attempts.

### D-008: Entry reads return one batch snapshot

The facade has exactly `open + getEntry + getImages`. `getEntry()` accepts no identity and returns current v1 Envelope `{ revision, workshopOrigin, entries }`. Entries expose only `packageId`, signed `packageDisplayName`, `version`, `entryId`, `kind`, `displayName`, and physical primary `primaryKeys`.

Eligibility requires current character association, Binding/Ledger/marker and complete physical inventory closure, and `enabled === true` controlled Character/Worldbook entries. Exclude Regex, control entries, ordinary/unmanaged/disabled content. Publish no body, secondary keys, navigation URL, image bytes, ReleaseDocument/Registry locator, mutation/install controls, or session information.

`workshopOrigin` is canonical HTTP(S) origin. The admitted first-party term source uses shared route builders to derive exact release/embed URLs; the embed route pins Registry snapshot and reverifies signed ReleaseDocument. Empty entries resolve `[]`. Invalid authority/index rejects `WORKSHOP_ENTRIES_INVALID`, host failure `WORKSHOP_ENTRIES_READ_FAILED`, disposed API `WORKSHOP_API_STALE`; error contract remains code-only.

`revision` is an equality token within one API identity, not an ordered time or persistent cross-reload value. Freeze all nested objects/arrays. Valid empty input updates observed identity/revision; if presentation is already Wiki-only it must no-op before registry replacement, matcher compilation, popover cleanup, or page reconciliation. Removing a real Workshop overlay performs only its necessary removal once.

### D-009: One scan creates one cached content snapshot

`readWorkshopTavernRuntimeEntities()` is the sole authority. One fresh scan per attempt atomically materializes entry index, random Character candidates, and image result. Public methods wait on the in-memory completion without network, cloning, or rebuilding indexes.

Entry/image outcomes differ independently: entries without images remain valid; cross-kind image-name conflict invalidates only images. Invalid ownership/Ledger/inventory or failed host read blocks the entire content snapshot.

Keep at most one normalized projection cache. Exact entity+origin equality permits frozen reuse; image-only changes retain equal entry metadata/revision. Reuse is allowed only after a matching fresh scan, never as pending/failure stale fallback.

### D-010: Mutation terminals require fresh closure

On actual `mutating`, immediately supersede pre-write content. Preflight/confirmed zero-write failure does not clear it. Success or any post-mutating failure, including partial apply, starts a fresh scan and produces current available/invalid/read-failed state; no pre-write entry/image/random cache may escape.

One `contentRefreshPending` boolean folds chat changes during mutation into terminal scan. A later in-flight change supersedes that scan; terminal ACK/deferred bridge activation scans only the latest bridge/chat state. Internal payload-free entry events notify same-bundle term consumers only when the terminal entry key changes; they are not public subscriptions or another generation owner.

## Acceptance criteria

Verify early/late helper discovery, exact three-method frozen identity, collision checks, cold/refresh/concurrent calls, stable errors, transparent supersession, uninstall/reinstall, mutation drain/ACK, and no hanging retained calls. Prove one scan serves all projections, exact cache reuse, independent image classification, and unchanged entry revision on image-only changes.

Verify partial apply always rescans, chat changes fold into one latest follow-up, first successful publication invalidates once, repeat/failure emits none, and empty Wiki-only results are a real no-op. Browser fixtures must exercise real parent globals/helper events/iframe getters. Scripts focused/full checks, typecheck/lint, asset build, module boundaries, and relevant browser checks prove behavior. Remote release/deployment/real Tavern acceptance need their own authorization/evidence.

## Consequences

Callers first discover the facade, then await needed content. `open()` survives empty/failing content; concurrent reads share work and return an atomic current snapshot. Continuous generation changes can extend waiting until current success/failure/disposal; caller deadlines remain caller policy. Snapshots do not subscribe to future changes.

Synchronous getters, stale generation results, duplicate public writers, direct assignment fallback, fake failed facades, internal-stage public error taxonomies, per-entry rescans, public subscriptions, and stale post-mutation cache were rejected because they duplicate lifecycle or weaken current-content truth.
