# Local Configuration Preview and Dependency Checking

Target source ownership follows the [capability-package specification](./capability-package-boundaries.md): `@daoyuan/previewer` owns the complete preview session, Worker lifecycle, state, actions, panel/graph/diff/diagnostic UI and capability tests. `@daoyuan/registry` owns its complete browser acquisition/pinned-cache lifecycle and server discovery/publication capability. Previewer defines the narrow snapshot/release-access port; Registry supplies verified facts and failure/freshness outcomes without leaking its contexts or repositories. `@daoyuan/workshop-client` binds shared Auth/embed/Tavern integration. App pages and configured Worker entrypoints bind those package operations; they do not retain a second session or business orchestrator. Workshop's existing Preview provider binds Auth's artifact-consumer policy to Previewer's authorization port; Previewer imports neither Auth nor Registry implementation. These are target boundaries, not evidence that all current App modules have moved.

Consumer preview is anonymous browser-owned capability. A selected file or trusted Scripts host supplies LocalSnapshot; card/body/actual binding/proposal remains only tab/Worker memory and never API/log/storage. One signed pinned Registry Index plus on-demand exact ReleaseDocuments/.dymod describes public facts for all users. SSR current generation is independent; no user lease/URL/Cookie/server solver binds it.

The [public release views](./workshop-cache-invalidation.md#exact-release-browsing)
share the consumer's pinned Index with the Preview dock. The views read only
presentation data. They keep no full documents and supply no proof to the
Worker. A Tavern capture may start on mount and require exact documents even
before an install action. Count these reads against the actual-snapshot plan
when measuring browsing. The proposal still solves with the pinned Index
before fetching missing selected documents and any required historical bases.
The authenticated byte reader, the Worker evidence closure and the installation
proofs have their own lifetimes.

## Import and exact identity

File JSON admission bounds: 16 MiB UTF-8, depth 32, 4,096 Worldbook+Regex records, 200,000 nodes, 4 MiB per string. Reject whole input without truncation. Tavern observation has its own larger typed capacity, not arbitrary-file node quota. Worker alone decodes/hashes/projects; UI receives bounded summaries/details, not full raw state in React context.

CardManifest recognizes registered exact formal name/aliases/version, not fuzzy title/content/hash guess. SourceBinding permits editable body but requires unique reviewed physical identity/observable match; partial/ambiguous coverage is diagnostic, not permission. Managed package marker must match pinned package/version/full artifact hash and RD entry closure. Missing snapshot membership yields PACKAGE_RELEASE_NOT_IN_SNAPSHOT/no verdict; wrong hash fails. Withdrawn no-locator is explicit unverified-withdrawn historical state. Never infer current identity from friendly name.

Actual/default/proposed state is separate. The card is one fixed core; Entry Groups batch built-in switch edits (turn all on, turn all off, restore each member's effective default) without being stored, and entry switches independently preserve intent. Packages use explicit install root/pin/exclusion/update/remove lifecycle. Restoring authenticated package defaults checks the target package's blocking diagnostics; unrelated findings do not prevent editing those defaults. All selection context, directory/detail shortcut and configuration view share same tab session and merged graph. Historical relations are interpreted per exact release (`normalizeReleaseRelations`): an ineligible release is never a candidate, a pinned one fails and an installed one blocks until removed or upgraded. Replacements are analysed per target before any write: providers in merge order, merged result or the conflicting JSON Pointers with contributors, invalid patches or results, unavailable originals and the character-pool check, which names the draw slot, controller, directory entry or directory rows injection cannot use; Restore local edits restores only targets whose content differs from what the current installation expects. A modified card-owned entry that no patch targets offers the same restore to its published original: only when UID, title and owner still identify one captured record, and only after the original is read and verified. The restore is an undoable intent planned as a replacement without providers, so Preview re-evaluates injection with it and Apply uses the same evidence, CAS and readback; the entry's switch and every other edit stay. Choosing new card invalidates old results then clears actual/proposed/pins/exclusions/provenance/undo; it never migrates old proposal onto unrelated card.

## Registry Index

Verify descriptor raw strict canonical bytes/signature/build trust-root/freshness, then raw Index hash/length/canonical identity and exact schema, then RD hash/closure and selected entry facts. Generation is publication order, hash is content identity, schema version is wire lineage. Pin one generation; valid last-known-good may support preview/apply only within freshness policy, never unverified/expired authority or highest-generation durable state.

The Index writer emits compact v4 through v7 as [schema lifecycle](./schema-evolution.md#24-entry-content-tag-and-down-level-emission) registers; v1/v2/v3 readers and frozen plans remain. Descriptor renewal reuses old bytes; storage/Neon/old page/independent Scripts means Index is not current-only. Public availability distinguishes package withdrawn and release yanked, retains tombstone diagnostics and exact immutable historical facts. Preset directory is separate immutable hash-bound object, not local inventory.

Index, ReleaseDocument and preview-closure budgets are Domain constants (`@daoyuan/domain/registry/snapshot-limits` and the Registry snapshot budgets). Images load separately. Profile-limit returns CLIENT_PROFILE_LIMIT_EXCEEDED with dimension/actual/limit; 75% watermarks alert. v4 removed unused publication Brotli-budget computation; HTTP compression remains CDN representation, not identity.

A changed text baseline can require a second fetch plan after the selected
ReleaseDocuments reveal their signed edits. Only missing historical owners
are fetched. They share the verified closure and its limits through undo and
reimport. Their own declarations never trigger more fetches or enter the
installation. The Worker sends the necessary original bytes with the apply
proof unless the same release already travels with a selected archive.

Before the first ReleaseDocument fetch, authenticate every resource and reserve the complete
plan's declared byte total against the existing aggregate budget. Up to six readers (two on low-memory devices) each read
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

The Worker retains one committed, profile-bounded public evidence closure.
A new card or Tavern capture keeps only the releases still installed or
recognized on that card, under the same Index identity. Both hydration lanes
verify the missing releases. Refresh clears proposals and undo. Only the
current action owns a rollback checkpoint. Expiry or disposal releases the
reuse cache.

Repeated Tavern imports can reuse large immutable string values from the
previous projection. A prefix only selects a candidate. The reader compares
the complete canonical token, checks the full schema, verifies canonical
equality against the received text and checks the requested snapshot ID on
every import. No wire buffer or previous serialized document is cached.
A rejected import leaves the committed projection and undo intact.

Downloads keep evidence order and run up to four at a time. Batches account
for artifact and ReleaseDocument bytes together, with a 16 MiB working
budget. A larger valid release runs alone. This scheduling budget does not
change the aggregate admission limit. The page transfers the completed
buffers to Tavern, whose verifier consumes each private pair in turn.

The actual batch includes Ledger releases and all available releases recognized
in the captured physical content, including packages not yet in the Ledger.
Source evidence remains in the closure when its target is removed or changed.
Graph, diff and detail views include unrecorded physical entries from the existing
package-content inventories, so cleanup is visible without adopting those packages
as installation targets. This adds no Tavern reads, writes or verification stages.

A batch folds accepted package intents into one proposal. The proposal owns
package provenance and the distinction between a manual root and a dependency.
Pinning a proposed dependency makes it a manual choice. Unlocking keeps the
choice and drops the version constraint. Clearing a new choice releases its
root so another package can still depend on it. Cancelling an uninstall restores
the captured ownership and switches. An explicit exclusion prevents that
package from being selected.

[Character pool planning](../../packages/previewer/src/domain/character-pool.ts)
compares the merged proposal with the distributed rosters, including after
an entry group edit. An automatic suggestion uses an exact constraint only
for the additional solve. Both passes can reuse the committed evidence and
the additional pass can reuse documents verified by the first. Only the
chosen result commits its switches, package intents, evidence and undo step.
A missing release, conflict, failed optional read or invalid slot template
leaves the first proposal available with a warning. A stale or mismatched
reply cannot select either result. Explicit dependencies and installed
packages keep their usual constraints.

Budget accounting reads verified byte-length metadata; only a consumer that needs wire bytes requests their defensive copy. Package content borrows the already decoded, frozen ReleaseDocument. The main Preview message channel, its selected-detail and apply-planning messages, and the nested resolver channel are same-build boundaries under the lifecycle below: they carry no Envelope and decode with plain Zod schemas.

Worker runtime is dispatch/commit/lifecycle facade with private intent coordinator and checkpoint owner; UI has no second mutation state machine. Query/action generations cancel stale results before publish; failures roll back to action checkpoint. Local detail expansion returns bounded visible evidence/omitted counts and never telemetry/upload. Expired Registry turns proposal readonly, aborts in-flight work; pagehide/unmount/reload terminates Worker and releases snapshot/proposal, BFCache cannot revive old state.

### Preview message lifecycle

Every Preview Worker message is a same-build boundary: the page and its dedicated Worker, and that Worker and its nested resolver Worker, always come from one build artifact, so requests and replies carry no Envelope or `schemaVersion` and decode with plain Zod schemas. Apply-planning and resolver messages are strict. One realm validates each large body: the WASM solver checks the graph it receives, so the resolver Worker decodes the request around it, and a graph the solver refuses leaves the check incomplete. The Preview Worker parses each projection when it builds it, which strips unknown members and so keeps the projection an allowlist of what React may read; a projection that fails its schema fails the action there. The page decodes the state around the projection and takes the projection as sent. The other fields of main messages and all selected-detail messages strip unknown members in both realms. A `progress` message carries no projection: the page keeps the last one the Worker sent, including one that belongs to a superseded action and is not shown. A message that does not match the current schema ends the session. The complete ownership and reference closure is:

- `WorkshopPreviewProvider` loads its session module and platform Worker factory from the same client module graph. `createBrowserWorkshopPreviewSession` creates a new session; that session alone constructs the dedicated Worker and attaches its private decoder/listener. There is no Worker adoption, global pool, SharedWorker, service-worker routing, or transferred main-protocol port.
- Selected-detail requests use that session's same private Worker. `WorkshopPreviewWorkerRuntime.handleMessage` dispatches them in the same runtime, and the session's same message listener decodes their responses. Pending detail requests live only in the session's in-memory map and are rejected on disposal. The detail channel has no separate Worker, port, asset reference, independent reader, or stored/exported response. Bytes from another build cannot reach this reader through a supported mixed-build path; an old page keeps its old complete session/Worker closure.
- Apply-planning requests and replies use this same dedicated Worker and private session listener. Error replies carry an optional diagnostic exception as bounded text and the Worker record's optional failure ID and, for plan-invalid replies, optional rejected `subject`, bounded `evidence` and `evidenceOmission` (evidence that failed its schema, named by kind and schema paths) fields decoded with the reply. Pending plans have no stored/replayed reply, separate port, Worker adoption, or independently loaded reader. An old page retains its complete reply reader/Worker closure. Only the separately validated Tavern apply plan leaves this channel, without the exception; its independent Tavern/Scripts compatibility is unchanged.
- Vite resolves `new Worker(new URL(..., import.meta.url))` in Workshop, including the nested resolver. Both URLs are hashed in the build. During development the Wiki proxy forwards the resulting Workshop asset paths without interpreting a `?worker` import in Wiki's own root. Deployment verification checks both emitted Worker references and files, and requires the Preview Worker to resolve the nested path against its own location: Chrome for Android has rejected a bare root-relative path in a nested `new Worker`. Immutable caching retains those exact bytes under their exact URLs; there is no mutable latest-Worker endpoint. An old document retains its old module references. Missing old assets fail bootstrap rather than selecting a different Worker.
- Consumer layouts retain their provider during same-build navigation. The pinned vinext runtime generates one RSC compatibility ID for both client and server, checks it before decoding or committing live, prefetched, and cached navigation responses, and performs a full-document navigation on mismatch. Next's navigation cache also rejects a different build identity. Thus a deployment cannot attach a new route projection consumer to a retained old provider through supported navigation.
- Requests, responses, pending actions, and projections live only in the owning session/Worker and React store. They are never saved to browser storage, server storage, HTTP/RSC, exports, another tab, or the Tavern parent. Tavern snapshots, Registry artifacts, and apply plans use separate codecs; imported snapshots produce a fresh projection rather than replaying one.
- Error responses may additionally carry the originating exception as bounded name/message/stack text for the error and up to five causes, which the receiving realm rebuilds as Error objects. Browser structured clone does not keep an Error's class name, WebKit drops its cause, and Chromium refuses the whole message when a cause cannot be cloned, so the replies do not depend on cloning Errors. The nested resolver and main Preview Worker remain one build-owned channel; absent exceptions keep failure handling unchanged. This exception is local diagnostics, not a new Tavern or persisted JSON field. The preview Worker loads no Effect and receives no trace context: a failure's `failureId` joins the Worker's Console record to the page's record, whose operation names the page's action. A failure that leaves the state usable travels in the state response instead of failing the action: the page reports a check the solver refused under the Worker's ID, while an unavailable optional document or card original stays a Console record and a finding in Checks with its reason and ID. The browser's existing reporting-consent gate controls remote Sentry delivery.
- `pagehide`, provider disposal, and the last connection lease terminate the Worker, detach listeners, reject pending work, clear Registry/session references, and replace the projection with an ended state. BFCache does not preserve a usable Worker session. Reload or rollback creates a new page/session using that build's complete module and Worker closure; no stored projection needs migration or a retention window.

Malformed or mismatched messages end the local session; unavailable assets surface the existing bootstrap/reload recovery. Only the owner can post to a dedicated Worker, so a request a Worker cannot decode or answer is raised to the owner as a Worker `error` event (the resolver first answers an addressed request with a `worker-communication` failure); it never leaves the owner's request pending. This proof depends on the dedicated session ownership, emitted reference closure, navigation guard, and absence of stored/replayed projections together. Reassess it before adding Worker adoption, a mutable asset URL, service-worker rewriting, projection persistence, cross-document replay, or navigation that mixes build identities. The proof does not retire any Registry, Tavern, Scripts, or other independently surviving contract.

### Findings, adjustments and failures

Each problem has one place, and the page's other surfaces count it or link to it:

- What is wrong with the configuration is a finding in Checks. The Worker projects every finding, including the ones that do not block saving, such as directories that chat cannot filter, entries a reimport reset and an optional read that failed. The tab's count, the verdict and the first finding therefore agree. A finding that explains a blocked plan stands for its cause, so the same cause is not listed twice. The page adds only the actions that need the session, such as taking back a declined DLC or copying a report.
- What saving changes is listed in Adjustments with its scope and Undo.
- A failed action is reported once by the session's notification. Its control says only that nothing changed, and keeps its focus. An entry or body that could not be read stays beside its control with Retry, and a result that a newer action replaced is neither shown nor reported.
- A card that is no longer current says so over the map with the one step that changes it: another read, or opening Workshop from Tavern again. Only a verified baseline enables saving, whether or not the notification of the failed read is still open.
- Machine codes and recorded evidence go into the copied report. The page names the item and its entry and shows an ID beside the name where it is needed to find the entry.

Reading the character again, choosing another file and starting a migration replace the preview. Each asks first when undo steps or a prepared save would be lost. A first read does not ask, nor does a retry when nothing changed since the last read or save started; an edit made after a failed read does, and the page never reads over such an edit by itself.

One diff distinguishes actual/proposed content/switches and explicit preserve-current/restore-signed. Tavern apply capabilities are eligibility only; all paths use same complete source-target planner/evidence/CAS/readback. When hydrated Tavern evidence fails that planner's source preflight, an otherwise applicable verdict carries blocking TAVERN_APPLY_SOURCE_UNVERIFIED instead of reporting checks passed beside an absent apply action. Unsupported-card ledger removal requires no mixed entry/content change. Import diagnostics may show decoded local name/locator evidence only locally; safe resource/stage/code goes observability without body or raw exception.

Verify budgets/identity/unknown versions/canonical/hash/signature/freshness, exact closure, yanked/withdrawn candidates, two-stage solve/false UNSAT/determinism/cancel/watchdog/real Worker artifact drift, shared navigation state, query/action stale isolation, local no-network privacy, actual/default/diff/restore and realistic Tavern source-target permissions.
