# Installed entry API and term widget integration

## Public contract

The frozen `window.DaoyuanWorkshopAPI` has `open(): void`, `getEntry(): Promise<WorkshopEntryIndexV1>` and `getImages(): Promise<ImageIndexV2>`. `getEntry()` is a complete batch snapshot, not a single-entry lookup. Its Envelope v1 data is `{ revision, workshopOrigin, entries }`; each entry contains `packageId`, `packageDisplayName`, `version`, `entryId`, `kind: character | worldbook`, `displayName` and `primaryKeys`.

The exact `@daoyuan/domain/entry-index` leaf owns Zod decoding; the canonical exact-release and entry embed path builders are Workshop page paths in `@daoyuan/content/workshop-identity`, which encode the decoded identities. Depend only on narrow identity grammar and image limits, not complete Dymod/ReleaseDocument/SemVer closures. Scripts never imports Workshop app source. Encode identity/metadata only, with no `href/embedHref`; same-version unknown fields use the common stripping policy. Validate canonical HTTP(S) origin, stable order and duplicate identity, then deeply freeze values. Revision is an opaque positive equality token within one API identity, never a persisted timestamp or cross-reload ordering key.

Publish only proven current-character managed, physically enabled Worldbook/Character entries from the existing ownership/ledger/inventory scan. Primary keys come from validated physical entries, at most 256 per entry and 4096 UTF-16 units each. Exclude secondary keys, bodies, Regex, control entries, disabled/unmanaged entries, image bytes, Registry locators and session/write state. Exact embed content separately verifies its signed Registry release.

Empty entries succeeds. Unsafe ownership/inventory/index produces `WORKSHOP_ENTRIES_INVALID`; failed host reads produce `WORKSHOP_ENTRIES_READ_FAILED`; stale facades retain `WORKSHOP_API_STALE`. Errors promise only `code`, not internal stages or causes. Envelope v1 is shipped history: retain it while reachable and follow [schema evolution](../../architecture/schema-evolution.md) for future changes. Removed prelaunch URL fields do not create a second writer/alias.

## One scan and generation

The existing Host content attempt owns generations, supersession and staleness. One authoritative scan atomically derives entries, random Character names and images into a frozen content snapshot. Public calls wait for the current attempt and follow replacements; they do not scan, fetch, clone or rebuild. Uninstall settles stale.

Entry/image projections have separate outcomes: an entry without images remains discoverable; an image-name conflict does not erase valid entries. Ownership/inventory/read failure blocks both. Cache at most the previous normalized projection; reuse only after an exact fresh scan including origin, never while pending or failed. Preserve entry revision when only images changed.

Entering real mutation supersedes old content. Success and any failure after mutation require a fresh terminal scan; confirmed preflight failures with zero writes do not. Character changes fold into the existing pending refresh flag and terminal/deferred-bridge behavior without another generation counter or state machine.

## Widget projection

Wiki highlights install immediately without waiting for Workshop. Attach one source adapter to the existing Widget. Register the internal state event before asynchronously checking the API so late publication is observed. Decode the envelope and admit origin before deriving absolute canonical URLs. Same API identity/status/revision is a no-op for registration, matcher compilation and DOM scanning. Failures, staleness, invalid/future envelopes, unsafe origin and uninstall atomically clear the Workshop overlay; epochs discard late results. Existing uninstall/pagehide stops clean listeners and pending ownership.

Each entry maps to `id = workshop:${packageId}:${version}:${entryId}`. Character maps to character; Worldbook to lore. Title/display name and trimmed, nonempty, deduplicated primary keys form literal terms. Current Workshop records have priority 0 while Wiki alternatives remain. Show package attribution and an honest Workshop source badge; do not fabricate Wiki biographies, realms or summaries. Canonical identity/origin derives exact release and embed URLs. Popovers do not acquire image data.

Merge overlay and Wiki into one synchronous matcher. Replace that matcher and streaming-tail capabilities on the existing controller, then refresh once. Keep one observer, streaming controller, event bridge, custom-element owner, popover and modal. Registry replacement updates/removes metadata and closes stale popovers/warmed frames. DOM equivalence includes ordered candidate IDs so alternative-only changes reconcile correctly.

Only a frame warmup or open checks the selected package. It reads Wiki
visibility and the public Workshop package publication in parallel from the
admitted origin, without credentials, under one 1.5 second deadline. The
[shared resolver](../../../packages/domain/src/wiki-package-publication/index.ts)
checks the same package, entry ID, kind and content versions as independent package pages.
A match replaces only the path of the themed iframe URL. The installed release
remains the warmup key and the fallback if discovery fails, the Wiki reports a
missing page or error, or the frame never becomes ready. Replacing the iframe
drops messages from the previous window. Closing the frame cancels discovery.

## Embedded access gate

Denied exact Workshop embed documents render a dedicated gate using the same `EmbedModalBridge`. It sends ready/route-change before presenting unauthenticated, denied or provider-unavailable outcomes. Login/account switching reuses the bound BrowserAuth sign-in and refreshes the original safe URL after session changes; unavailable offers honest same-URL retry. Ordinary pages retain their ordinary gate. Preserve auth, cookies, CSP, sandbox, origin checks, noindex and integrity/withdrawn-release 404 behavior.

Verify actual public API, generation outcomes, same-revision no-ops, late API/results, matcher alternatives, safe-origin canonical links, real embed handshake and access recovery. Dependency graphs must keep broad host/artifact contracts out of term runtime. Shared UI and existing safety checks remain the owners.
