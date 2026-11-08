# Local Configuration Preview and Dependency Checking

Target source ownership follows the [capability-package specification](./capability-package-boundaries.md): `@daoyuan/previewer` owns the complete preview session, Worker lifecycle, state, actions, panel/graph/diff/diagnostic UI and capability tests. `@daoyuan/registry` owns its complete browser acquisition/pinned-cache lifecycle and server discovery/publication capability. Previewer defines the narrow snapshot/release-access port; Registry supplies verified facts and failure/freshness outcomes without leaking its contexts or repositories. `@daoyuan/workshop-client` binds shared Auth/embed/Tavern integration. App pages and configured Worker entrypoints bind those package operations; they do not retain a second session or business orchestrator. Workshop's existing Preview provider binds Auth's artifact-consumer policy to Previewer's authorization port; Previewer imports neither Auth nor Registry implementation. These are target boundaries, not evidence that all current App modules have moved.

Consumer preview is anonymous browser-owned capability. A selected file or trusted Scripts host supplies LocalSnapshot; card/body/actual binding/proposal remains only tab/Worker memory and never API/log/storage. One signed pinned Registry Index plus on-demand exact ReleaseDocuments/.dymod describes public facts for all users. SSR current generation is independent; no user lease/URL/Cookie/server solver binds it.

## Import and exact identity

File JSON admission bounds: 16 MiB UTF-8, depth 32, 4,096 Worldbook+Regex records, 200,000 nodes, 4 MiB per string. Reject whole input without truncation. Tavern observation has its own larger typed capacity, not arbitrary-file node quota. Worker alone decodes/hashes/projects; UI receives bounded summaries/details, not full raw state in React context.

CardManifest recognizes registered exact formal name/aliases/version, not fuzzy title/content/hash guess. SourceBinding permits editable body but requires unique reviewed physical identity/observable match; partial/ambiguous coverage is diagnostic, not permission. Managed package marker must match pinned package/version/full artifact hash and RD entry closure. Missing snapshot membership yields PACKAGE_RELEASE_NOT_IN_SNAPSHOT/no verdict; wrong hash fails. Withdrawn no-locator is explicit unverified-withdrawn historical state. Never infer current identity from friendly name.

Actual/default/proposed state is separate. Ordinary components select functionality; entry switches independently preserve intent. Packages use explicit install root/pin/exclusion/update/remove lifecycle. Restoring authenticated package defaults checks the target package's blocking diagnostics; unrelated component findings do not prevent editing those defaults. All selection context, directory/detail shortcut and configuration view share same tab session and merged graph. Choosing new card invalidates old results then clears actual/proposed/pins/exclusions/provenance/undo; it never migrates old proposal onto unrelated card.

## 6. Registry Index

Verify descriptor raw strict canonical bytes/signature/build trust-root/freshness, then raw Index hash/length/canonical identity and exact schema, then RD hash/closure and selected entry facts. Generation is publication order, hash is content identity, schema version is wire lineage. Pin one generation; valid last-known-good may support preview/apply only within freshness policy, never unverified/expired authority or highest-generation durable state.

Current Index v4 restores full v3 in-memory model losslessly; v1/v2/v3 readers and frozen plans remain. Descriptor renewal reuses old bytes; storage/Neon/old page/independent Scripts means Index is not current-only. Public availability distinguishes package withdrawn and release yanked, retains tombstone diagnostics and exact immutable historical facts. Preset directory is separate immutable hash-bound object, not local inventory.

Budgets: Index 16 MiB uncompressed, 10,000 packages/releases total, 256 releases/package, 100,000 relation edges, 64 Manifests. RD 18 MiB (12 MiB before the script capacity budgets); proposed closure 768 releases, 160 MiB accumulated verified RD, 10,240 entries. Images load separately. Profile-limit returns CLIENT_PROFILE_LIMIT_EXCEEDED with dimension/actual/limit; 75% watermarks alert. v4 removed unused publication Brotli-budget computation; HTTP compression remains CDN representation, not identity.

Before the first ReleaseDocument fetch, authenticate every resource and reserve the complete
plan's declared byte total against the existing aggregate budget. Up to six workers each read
a distinct plan index once. The exact-byte reader allocates one output buffer of that resource's
authenticated length and rejects shorter or longer decoded bodies. The sum of in-flight and
completed document output capacities therefore cannot exceed the already accepted plan total;
per-request counters add no separate admissibility check. This is a document-output budget,
not a measurement of browser transport buffers, total process memory or garbage collection.
Bytes transfer to Worker without a duplicate main-thread body; the Worker retains its separate
verified-closure budgets and watermarks.

Each active document read has a 30-second deadline for its response and full body;
queue time does not consume it. The session bounds the complete batch at 90
seconds and cancels all remaining reads on failure, supersession or disposal.
Six concurrent readers therefore allow a healthy large batch to span multiple
30-second windows without leaving a stalled read unbounded.

## Solve and Worker lifecycle

Import inspection yields actual identity/coverage first; proposal then selects versions with WASM PubGrub/semver adapter, hydrates exact closure, and checks unified graph/content/diff. Solver failure is no verdict with finite infrastructure stage; no API/server fallback. Final graph sorts independent nodes stably and separate Worldbook/Character/Regex order. Domain owns dependency-solving semantics and the common semantic vectors; Previewer owns its Worker/WASM implementation, generated artifacts and execution tests regardless of consumer count. The Rust kernel owns one resource-limit profile; bindgen emits its browser-safe TypeScript metadata at `@daoyuan/previewer/resolver-profile`, which the input/output schemas consume. WASM parity tests verify the same limits without copying numeric profiles into TypeScript. Profile metadata and executable WASM have separate entries.

Registry/network adapter accepts only authenticated locators, never local body. Cross-realm bytes fully revalidate at receiving boundary. Verified same-process readonly data is passed directly; obsolete WeakSet capability wrappers/repeated object defense are removed, not recreated. Hydrated closure composition/equivalence uses the pinned Index identity and exact package/version/availability facts: the Index already fixes each verified immutable ReleaseDocument's hash and length.

ReleaseDocument verification borrows its package from the decoded Index without
parsing that package again. Apply planning borrows the closure's decoded ReleaseDocuments without repeating
their full persisted-schema parse. The closure hydration boundary authenticates
and decodes their bytes; the independently released Tavern host still verifies
the transferred signed evidence before preparing writes. A missing character-script
capture with an unreadable-script notice is reported as unreadable data, rather
than inferred to mean unsupported Helper APIs. Partial observations continue to
allow plans involving readable scripts.

The Worker's document module retains only the latest committed, profile-bounded public evidence closure. Both actual-state hydration and proposal actions use its fetch planning to read and verify only missing releases under the same Index identity. Importing a card or Tavern snapshot, including the readback after apply, clears prior card/proposal state, selections and undo while retaining that public evidence for reuse; it never installs retained selections into the new snapshot. A completed action replaces the retained closure rather than accumulating proposal history, and disposal clears it. Proposal actions commit without a fetch round trip when none are new.

The actual batch includes Ledger releases and all available releases recognized
in the captured physical content, including packages not yet in the Ledger.
Source evidence remains in the closure when its target is removed or changed.
Graph, diff and detail views include unrecorded physical entries from the existing
package-content inventories, so cleanup is visible without adopting those packages
as installation targets. This adds no Tavern reads, writes or verification stages.

Several package intents can travel as one batch: the Worker leaves out intents it rejects, folds the rest into one proposal action, solves once and records one undo step. Budget accounting reads verified byte-length metadata; only a consumer that needs wire bytes requests their defensive copy. Package content borrows the already decoded, frozen ReleaseDocument. The main Preview message channel uses current-only v4 and its selected-detail channel uses current-only v3 under the lifecycle below; apply planning keeps request v1 with reply v3, and the nested resolver uses v2.

Worker runtime is dispatch/commit/lifecycle facade with private intent coordinator and checkpoint owner; UI has no second mutation state machine. Query/action generations cancel stale results before publish; failures roll back to action checkpoint. Local detail expansion returns bounded visible evidence/omitted counts and never telemetry/upload. Expired Registry turns proposal readonly, aborts in-flight work; pagehide/unmount/reload terminates Worker and releases snapshot/proposal, BFCache cannot revive old state.

### Preview message lifecycle

The main request/response Envelope is current-only. Version 3 introduced the locale-neutral graph, diff, and diagnostic projection; version 4 carries a failure's exception as bounded text instead of a cloned Error, and rejects prior and unknown versions. The selected-detail Envelope is also current-only: version 2 replaced preformatted node titles/notices with locale-neutral facts, and version 3 adds the Worker record's failure ID and the same exception text; it rejects v1, v2 and unknown versions. This classification replaces the earlier assumption that surviving cached Worker assets alone require historical projection readers. The complete ownership and reference closure is:

- `WorkshopPreviewProvider` loads its session module and platform Worker factory from the same client module graph. `createBrowserWorkshopPreviewSession` creates a new session; that session alone constructs the dedicated Worker and attaches its private decoder/listener. There is no Worker adoption, global pool, SharedWorker, service-worker routing, or transferred main-protocol port.
- Selected-detail requests use that session's same private Worker. `WorkshopPreviewWorkerRuntime.handleMessage` dispatches them in the same runtime, and the session's same message listener decodes their responses. Pending detail requests live only in the session's in-memory map and are rejected on disposal. The detail channel has no separate Worker, port, asset reference, independent reader, or stored/exported response. Its former v1 and v2 bytes cannot reach a v3 reader through a supported mixed-build path; an old page keeps its old complete session/Worker closure.
- Apply-planning requests and replies use this same dedicated Worker and private session listener. Request v1 and reply v3 are current-only; v3 carries an optional diagnostic exception as bounded text and the Worker record's optional failure ID and, for plan-invalid replies, optional rejected `subject`, bounded `evidence` and `evidenceOmission` (evidence that failed its schema, named by kind and schema paths) fields decoded with the reply. Pending plans have no stored/replayed reply, separate port, Worker adoption, or independently loaded reader. An old page retains its complete reply reader/Worker closure. Only the separately validated Tavern apply plan leaves this channel, without the exception; its independent Tavern/Scripts compatibility is unchanged.
- Cloudflare's `?worker` import emits a hashed factory-to-Worker URL and a hashed nested resolver URL. Next's `new Worker(new URL(..., import.meta.url))` owns the equivalent build reference. Deployment verification checks the emitted Worker reference and file. Immutable caching retains those exact bytes under their exact URLs; there is no mutable latest-Worker endpoint. An old document retains its old module references. Missing old assets fail bootstrap rather than selecting a different Worker.
- Consumer layouts retain their provider during same-build navigation. The pinned vinext runtime generates one RSC compatibility ID for both client and server, checks it before decoding or committing live, prefetched, and cached navigation responses, and performs a full-document navigation on mismatch. Next's navigation cache also rejects a different build identity. Thus a deployment cannot attach a new route projection consumer to a retained old provider through supported navigation.
- Requests, responses, pending actions, and projections live only in the owning session/Worker and React store. They are never saved to browser storage, server storage, HTTP/RSC, exports, another tab, or the Tavern parent. Tavern snapshots, Registry artifacts, and apply plans use separate codecs; imported snapshots produce a fresh projection rather than replaying one.
- Error responses may additionally carry the originating exception as bounded name/message/stack text for the error and up to five causes, which the receiving realm rebuilds as Error objects. Browser structured clone does not keep an Error's class name, WebKit drops its cause, and Chromium refuses the whole message when a cause cannot be cloned, so the replies do not depend on cloning Errors. The nested resolver and main Preview Worker remain one build-owned channel; absent exceptions keep failure handling unchanged. This exception is local diagnostics, not a new Tavern or persisted JSON field. The browser's existing reporting-consent gate controls remote Sentry delivery.
- `pagehide`, provider disposal, and the last connection lease terminate the Worker, detach listeners, reject pending work, clear Registry/session references, and replace the projection with an ended state. BFCache does not preserve a usable Worker session. Reload or rollback creates a new page/session using that build's complete module and Worker closure; no stored projection needs migration or a retention window.

Malformed or mismatched messages end the local session; unavailable assets surface the existing bootstrap/reload recovery. Only the owner can post to a dedicated Worker, so a request a Worker cannot decode or answer is raised to the owner as a Worker `error` event (the resolver first answers an addressed request with a `worker-communication` failure); it never leaves the owner's request pending. This proof depends on the dedicated session ownership, emitted reference closure, navigation guard, and absence of stored/replayed projections together. Reassess it before adding Worker adoption, a mutable asset URL, service-worker rewriting, projection persistence, cross-document replay, or navigation that mixes build identities. The proof does not retire any Registry, Tavern, Scripts, or other independently surviving contract.

One diff distinguishes actual/proposed content/switches and explicit preserve-current/restore-signed. Tavern apply capabilities are eligibility only; all paths use same complete source-target planner/evidence/CAS/readback. When hydrated Tavern evidence fails that planner's source preflight, an otherwise applicable verdict carries blocking TAVERN_APPLY_SOURCE_UNVERIFIED instead of reporting checks passed beside an absent apply action. Unsupported-card ledger removal requires no mixed component/entry/content change. Import diagnostics may show decoded local name/locator evidence only locally; safe resource/stage/code goes observability without body or raw exception.

Verify budgets/identity/unknown versions/canonical/hash/signature/freshness, exact closure, yanked/withdrawn candidates, two-stage solve/false UNSAT/determinism/cancel/watchdog/real Worker artifact drift, shared navigation state, query/action stale isolation, local no-network privacy, actual/default/diff/restore and realistic Tavern source-target permissions.
