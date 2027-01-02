# Tavern Integration and Local Installation

`@daoyuan/tavern-runtime` alone owns Tavern Host/controller API, capture, mutation and lifecycle; Scripts supplies configured delivery entrypoints. In the Workshop iframe, Previewer owns preview/intent/UI and Workshop Client owns shared Auth/embed/Tavern integration, with no arbitrary host API. These [package boundaries](./capability-package-boundaries.md) are target ownership, not a claim that all current App modules have moved. Wiki remains Auth issuance authority. One parent runtime survives script iframe restarts and uses frozen live lifecycle ABI; compatibility and actual writer/reader versions are [registered separately](./schema-evolution.md).

## Ownership and capture

One managed secondary Worldbook per card uses stable internal identity, actual binding/relationship entry and disabled ledger; keep empty book after last uninstall. Both relationship control entry and installation ledger never enter any LLM prompt/context and are not content authority. Their control JSON lives only in extra.daoyuanWorkshop, never name/content/primary or secondary keys/group/automation or another prompt-scanned field. Fixed distinct names contain no installation identity. Creation/rewrite sets disabled, empty content/keys, selective strategy, zero probability and no incoming/outgoing recursion; existing read identity requires disabled/empty body/valid credential without rejecting harmless changed defaults. Supported host compatibility must prove raw Tavern↔Helper extra roundtrip and prompt sentinel absence with include-names both on/off; absent proof fails management before capture/apply, never name-guesses or writes. Raw control Envelopes stay within local Tavern persistence, the host cache and native host events. They never enter HTTP logs or telemetry. The Workshop iframe receives only minimized decoded installation state and bounded orphan diagnostics. Ordinary user bodies remain editable. Exact ownership needs complete binding/ledger/marker/inventory, not name alone. Friendly names are presentation; absent entry extra can read shipped five-part identity, but invalid/conflicting/future metadata cannot fall back. Installed Worldbook and Character entry names use `[MOD|DLC][package name][version][entry display name]`; the display name comes from verified release entities or the same field in a verified installation record, with legal brackets preserved.

Capture includes exact current card/main book/managed book/Regex/installed replacements/environment coverage. Current avatar only determines relevant charLore binding; at most 1,024 bound books. Observation budget is 160 MiB/16,384 records, 6,291,456 UTF-16 units/string, 1,024 keywords/trimStrings each of 16,384 units. Main/managed/current-card scope has priority; complete global/preset scopes fit remaining budget or coverage=false rather than truncation/fake-empty. Failed relevant optional environment is unknown, not disabled. Host read deadline is 30 s; cancellable bridge capture/prepare/cancel deadline 60 s. Snapshot encode/transfer/decode bytes have their own 160 MiB ceiling (`WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes`), distinct from the artifact aggregate and the accumulated Preview ReleaseDocument budget. Prepare and fresh preflight reject a complete required target that exceeds snapshot bytes or records before any write. Durable per-field, artifact and local-file limits retain their existing semantics.

## Source-target apply

One strict plan (V4, down-level V3) describes source/target physical package inventories, built-in Regex/main-book/script switches, each replacement target's declarations with its merged `contentSha256` and `reconcile`/`restore` write, and preserve-current/restore-signed content intent. Each side groups declarations once by target. The source records the Ledger's owner version. The target uses the selected release version for package entries and states `coreVersion` once for built-ins. The host regroups declarations by provider to verify the signed inventory, including patch-only releases. No physical UID/Regex ID/raw body/display metadata in wire. Root evidence is unique signed release closure; prepare separately carries same pinned descriptor+Index raw canonical proof bytes. Scripts independently verifies trust-root/signature/freshness/hash/membership/RD/.dymod. Signed proof never becomes a durable ledger or plan-hash field. Orphan marked Regex can enter source only when complete observable uniquely equals signed material.

Frames from v3 can also carry `historicalDocuments` for signed text edits whose
package owner body changed and for removing a yanked release whose captured
markers need proof. For removal, verify the source inventory in signed order
and require the exact release to be absent from the target. Only source
matching sees that inventory. It cannot supply a target body or a provider. Verify canonical ReleaseDocument bytes against
the descriptor-bound Index's package, version, length, hash and artifact
identity. Reuse already verified source or target material when available.
Core history comes from separately pinned card originals. History is transient
proof only. It grants no installed membership or write authority. Both sides
of reconciliation use the [same merge](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#cross-version-three-way-merge).

Prepare once materializes/fixes exact locators/hash/readback scope. Confirm fresh capture must match the current character, bindings, installed inventory, and the plan's source targets before any writes. Optional runtime and external Regex observations do not make a plan stale. Main-book switch writes preserve new annotations after the title's first line. When the plan leaves character Regex alone, managed Regex identity, order and switches remain in the comparison and bodies stay outside it. Persist in fixed order: character Regex, main-book switches, managed book/body/binding/ledger/selection, first card binding. An already bound managed book and ledger are reused without a write when the complete managed target and authority are unchanged. Capture and fresh apply preflight require unique UIDs across all managed Worldbook entries, including the Binding and Ledger. A collision raises a bounded Worldbook diagnostic before any character mutation, even when the plan reuses the book. Prepare also checks the target UIDs for a rewrite. Primary Worldbooks and installation maintenance inspection and repair are outside this check. A managed book containing ordinary unclaimed entries is a blocking finding with local name and UID evidence, because replacement would omit them. Fail on first error; no false multi-resource atomicity or durable journal. After any successful mutation, failure is partial apply with observed drift/recovery, never blind retry. The host has no conditional-write transaction, and this is not external CAS: Workshop assumes one writer. Another tab or process can edit a book between the preflight capture and the write; the write can overwrite it, and the final capture cannot detect unrelated edits overwritten in that window. Recheck exact session/action fence before every new persistent write; character change/reload invalidates remaining work while an already started host call is allowed to settle and verify. A mutation latch prevents a second writer but never authorizes continuing invalidated writes. No silent automatic rebase changes the user-reviewed planHash.

A current owner may expose the optional live `applyWorldbookWrites` capability. Primary switches patch the raw book from preflight. For a managed rewrite, the owner preserves book-level and retained-entry host fields from that capture and writes the complete target directly, including on first creation. The parent Tavern page owns the [native save](../compose/spec/workshop-tavern-host-contract-failure-ownership.md#worldbook-mutation-reads) through runner teardown. An existing-book write needs no intermediate settings or Worldbook read. Creation refreshes the host's name list when available. Character Regex and script writes keep their durable activation checks, and the first binding keeps its bounded settings confirmation. An acknowledged Worldbook edit stays `unknown` until the final full-target comparison marks it `confirmed`. The mutation latch holds unsettled writes. Older live adapters keep their uncached per-write preconditions and durable confirmation.

One authoritative final capture must equal full target; success carries old source snapshot identity plus final snapshot bytes as next baseline. It runs after every host write returned or acknowledged submission, so a read that fails gets exactly one more read while the session is current, never another write: it verifies the target, finds drift (partial apply) or fails again and leaves the apply written but unverified. A write whose host call failed or timed out with unknown submission never reaches final capture. The verified capture seeds runtime content without an immediate reread; an invalidation during or after that readback, a session or deferred-bridge change, or a failure starts a fresh read. Starting the readback clears invalidations that predate it, and later events stay pending. The capability is additive live ABI; no frame/message, durable schema or deployment version changes.

Built-in entries switch natively; their bodies change only through replacements. Before any write the host rebuilds every replacement target from verified material: the exact original (registered card source for built-ins, the signed entry of the exact owner release for packages), every contributing signed patch, the shared domain merge and the plan's `contentSha256`; a conflict, invalid patch or result, unavailable original or mismatch refuses the plan with a v12 reason naming the target, pointer and contributors. `reconcile` writes only when the expected content changes, so local edits survive; `restore` writes when the observed content differs from the expected one. Each record and plan entry states the exact owner version its content was computed from; when the target's owner changes version (a card replaced by another core version, or an upgraded owner package) the host recomputes from the new original and writes the result, since the old record cannot be a local edit of it. Writes happen in place and keep the owner, book, UID, identity and live switch; removing the last patch restores the original from the owner's final exact version, and no backup of an overwritten body is kept. The character-pool DLC adds a [template check](../compose/spec/workshop-single-core-and-entry-replacement.md#official-character-pool-dlc). First installation, upgrade and downgrade use restore-signed for every target package entry. Preserve-current is allowed only for the same installed package/release with complete matching captured ledger inventory; same-release switch changes preserve body unless the user explicitly restores that entry. Upgrade/downgrade can reuse stable packageId+entryId physical UID/Regex ID, but body/display metadata comes only from verified exact signed material. Ledger v5 records explicit built-in membership, including on-demand Workshop Injection, including an empty set. Earlier cards use v2–v5 when exactly representable. The retired component selection sidecar is ignored. Plans V1/V2 from older pages migrate to V3 unless they switch or upgrade the character-pool implementation, which fails that action with `plan-unsupported`. User modifications do not become signed source fact.

Every package containing any restore-signed entry requires one exact artifact transfer. An all-preserve package may use zero artifacts; an exact transfer may supply missing trusted display metadata without overwriting preserved body. Capture is read-only: the next normal apply updates retained Worldbook/Character names and entry extra from verified installation metadata, without redownloading release material, preserving UID, current content and behavior. Duplicate/foreign transfers reject. Prepare freezes Registry validity, domain-separated planHash, source/target and readback scope; apply rechecks descriptor validity before its first write and compares the fresh preflight source without re-materializing/reallocating target.

For the [5.7.0 bundles](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#570-ownership),
snapshot v7 captures the Ledger's `installedBuiltinDlcs` selection.
An explicit uninstall adds `excludedBuiltinDlcs` to Ledger v6 and snapshot v8.
A plan with this field on either side requires frame v4. All other plans
still use frame v3. An older record leaves absent DLCs available to dependencies.
The controller verifies the selected graph against the authenticated Index
and the pinned card, then checks the primary bindings. When a DLC and its
last patch provider leave together, the controller restores the verified
card original and disables it. Reinstalling an unpatched DLC preserves
local body edits. Installation and native switches remain independent.

## Installation maintenance

A host whose ready capabilities announce `installationMaintenance` answers inspect/prepare/apply maintenance in frame v2/host v9; a frame never sends them otherwise. Inspection is one durable read of every `DaoYuan Workshop · ` book's controls, current-card links first, per book error tolerant: an unreadable book or a link to a missing book is a row (`unreadable`/`dangling`), never a failed inspection; books past the 1,024-book/16,384-entry read budgets and records past 256 are counted, not listed. Other cards' links come through the optional owner `describeWorkshopCharacterLinks`, which a read scope serves from the scan's own settings read: additional links from persisted `charLore` (keyed by avatar without extension) and primary links from loaded cards' `data.extensions.world`; without it, when it fails, or when it exceeds its card bound (`WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards`: 1,024 linked and 1,024 requested cards, re-decoded by the host) or any card's primary link is unreadable (not fully loaded or malformed), coverage is `current-card` and deletion is unavailable. Shallow or incomplete cards are read from persistence within the existing scope. Failed settings or character reads retain other known links and the first bounded failure diagnostic; the affected Worldbook records carry it in their existing v9 `diagnostic` field with `field: worldbook-bindings`, preserving content-read failures. The page explains the cause and offers another check or continuation to migration. No message fields or schema versions are added. If no record carries a binding diagnostic, the notice retains its general incomplete-coverage explanation. Rows carry only an opaque per-inspection handle, bounded display names, status/reasons, owner relation and decoded package identity; installation IDs, character IDs, control Envelopes and UIDs stay in the controller. Only the current card is repaired: unbind (drop a link), bind (link its unbound claimant), detach (the owner drops one claimant's Binding entry from the stored raw book, keeping every other entry and field, and its link) and delete (whole book through Helper `deleteWorldbook`, only when no other card links it). Prepare rereads durably, rejects a repair the fresh state no longer offers as `stale`, and rejects a set leaving the current card with more than one installation, an unbound claimant, or a missing/unreadable Workshop link (`repair-postcondition`). Apply follows source-target apply: same writer latch and phases, a fresh preflight whose facts digest must equal the prepared one before any write, a fence before every write, then detach, one rebind, and deletes, each deletion owner-rechecked against the captured raw fingerprint and confirmed absent from the persisted index. Any failure after a write is partial; the final durable inspection must show the planned result or the terminal is `verification-failed`. Prepare, preflight and the final inspection read touched books only as canonical raw fingerprints, so a book with entries the content model cannot represent stays repairable. Detach saves without its own persistence reread: the final inspection reads each detached book whole and requires its canonical raw to equal the prepared book without its Binding. `maintenance-result` is a mutation terminal retained, acknowledged and replayed like `result`; every terminal, cancellation and character change retires earlier handles and prepared repairs. The owner functions are additive live ABI.

In the page, Settings › Migration exists only in a Tavern embed; its content and the bridge load lazily when the section opens, and a host without the capability gets an update-the-script notice instead of a request. The page builds each current-card repair as a complete set (keep one claimant: bind it if unlinked, detach every other claimant, unbind every stray link; deleting a linked book completes the card around the remaining claimant), so the postcondition rejects only a stale choice. Both the maintenance section and Local Preview subscribe to every settled mutation terminal: a repair drops Local Preview's baseline and preparation locally (the host already discarded it; a cancel would retire the repair's fresh handles), and a source-target apply drops the section's handles. Copy migration writes nothing itself: every readable installation list with `manual` packages is a source, regardless of the book's name, ownership, repair status or advisory actions sent by older hosts. The page hands those package IDs and the bridge session to Local Preview, which reads the target card (joining the page's own first read when one is in flight), keeps the packages and version choices present after that read, adds missing packages unlocked as one batch solved once, and counts only new additions (a package the Worker rejects is reported as not added). As with an explicit reread, replacing a previously imported snapshot clears unsaved edits and undo history, so the page asks first when there are any; declining drops the handoff. Neither target repair state nor an existing installation requires deletion before copying. The user reviews, prepares and applies through the existing target ownership and write checks; the source book stays untouched.

On a 5.7.0 target, an explicit inspection can also offer 5.6.0 native
switches through Host v12. A durable roster identifies registered source
cards and their primary books, even without a Workshop installation.
Match reviewed UIDs and names, then send only the logical bundle targets
and enabled values with a display label and optional inspection handle.
Missing or ambiguous entries leave the corresponding target choices
unchanged. Without readable switches the existing package copy remains
available. Include switches separately on request, after package selection,
as one undoable preview change for installed bundles. The user still
reviews and applies on the target. Never infer removal from disabled rows.
Deploy the page reader before Scripts and retain the previous readers.

The result notification counts what was added, what the preview already had, the
built-in DLCs left out because the card uninstalled them, and what failed with its
reason. It tells switches that were staged, already equal, without an installed DLC
and not copied apart. Only staged changes read as a success, and a package that
failed does not hide the rest.

Repair covers only which Worldbooks the character uses, and says so. What the
preview's last read found about the entries is a notice of its own beside a healthy
binding. It says that this check did not read them again and links to the
configuration page, so Repair needs no Worldbook scan of its own.

Migration presents a batch action failure in its result notification, including the
failure reason and copyable diagnostics. It does not also publish that failure
through the ordinary action-error notification. Registry failures still update
session-wide availability. If the target-card read already presented a Tavern
or Registry failure, migration closes its progress notification without adding
another read-failed notification. A Registry failure also stays with Registry
feedback rather than being repeated as a Tavern operation failure. Dismissing
save progress covers all phases of the same prepared preview; a new failure
still presents its own diagnostics.

## Character script observation and activation

Capture retains the complete raw script array and parses each item independently,
including direct folder members. Valid scripts continue into recognition and
preview. Failed scripts reuse the existing v6 open unreadable-script notice and
common item locator fields, so the existing diagnostic list can name the script.
There is no new snapshot version, script-specific error shape, field-path detail
or reason enumeration. Diagnostics stay bounded by the existing notice budget.
An incomplete observation cannot prove that an unrepresented script is absent.
File-card previews use the same observation and keep their raw document in memory.

Unreadable built-in script switches remain non-editable and unchanged through resolution and edits to readable entries. The character-script master switch remains
an execution gate; stored data or parsing alone never proves successful script execution.

Global/preset ID discovery is independent of character observation. An unavailable
auxiliary scope prevents allocating an ID whose collision safety cannot be
established, while character scripts remain readable. Stored/loaded differences
are checked separately before native script mutation, without hiding the stored
observations or blocking unrelated Tavern writes.

That check reads the loaded card as SillyTavern stores it. Tavern Helper saves
the loaded card's extensions as JSON, so an undefined or non-finite value a
running script keeps in memory is not an unsaved edit. Each item is compared as
Helper's own parse loads it, without the `data`, `info` and button lists running
scripts rewrite. Workshop's observation limits play no part, so runtime state
Helper is still saving for a script too large to observe is not an edit either.
Every other difference still refuses the write, as does a card whose scripts
SillyTavern has not loaded (a lazily loaded card) or Helper cannot load. The
writer's last check before its save compares the loaded and stored collections
in the same JSON form, with nothing ignored, so a Helper save still in flight is
refused as before.

Each durable script capture carries the comparison as Console/Sentry-only
evidence, attached to a refusal. It states whether the loaded scripts were
compared, missing or invalid, both item counts, the number of differing items,
fixed difference classes (count, order, identity, an item Helper rejects, or the
script field that differs) and whether the installed Helper saves this card into
its own file. Helper before 4.11.0 posts its saves to `<name>.png`, so a card
re-imported under another file name never receives them and its difference
lasts until Tavern reloads. No script source, name or ID is reported. The owner
bridge returns the evidence as an optional field: an older bridge omits it, an
older adapter drops it, and a shape the adapter cannot decode is dropped
without failing the capture. It never reaches the Tavern wire or a stored value.

Mutations overlay the complete raw array by unique raw ID, reserving IDs even on
unparseable items and preserving untouched items. Prepare and fresh preflight
check synchronization, native acceptance and preservation only for changed script
mutations. Observation limits alone do not prevent changing another script if
Helper accepts and preserves the failed raw item. The writer confirms the full
array before activation and refuses a JSON roundtrip that changes its values.
It never writes a filtered list of successful observations. Existing host failure
diagnostics report native write refusal without new error fields.

A later Worldbook binding saves the character form, whose hidden
`#character_json_data` card JSON is the base of the whole card SillyTavern
stores. In the same task as the activation check, a form editing this card takes
the confirmed card's `json_data`, as selecting the card does, so the next native
save keeps Helper's variables and other extensions however stale or empty the
form was; the visible fields and their drafts are separate inputs and stay. A
form editing another card or creating one is left alone. Without a character
form the owner refuses the write before any request. It never reselects the
character, so a busy chat save cannot stall it. Failures identify the predicate
through the existing content-free `hostOperation`/`hostPhase` evidence.

The 60-second whole-write deadline starts before persistence. It bounds the
caller's wait, reports an unknown outcome and stops the remaining apply;
`pendingWrite` keeps the mutation latch until the owner settles. A submission
that would start after the deadline elapsed on the clock is refused as not
submitted, even before the deadline's timer callback runs. Helper activation is
such a submission. A late owner completion cannot replace the reported failure
with success.

So a script write that settles after its deadline can leave persistence and
SillyTavern's loaded card on the target while Helper still runs the collection
it loaded before. Until a capture or script write confirms otherwise, the
controller asks each capture after a script write with an unknown outcome to
compare Helper's collection with the stored one, as Helper loads both and apart
from runtime state. A difference, or a Helper collection it cannot read, adds the
open `script-activation-unconfirmed` notice: the page says the scripts are saved
but may not run, and that applying again loads them. The next apply then calls
the script writer even when nothing changed. A target persistence already holds
is not written again: in the task of the writer's usual identity, reviewed-state
and unsaved-edit checks, Helper loads it and the writer confirms Helper's
collection. A refused check leaves Helper and the notice as they were, and a
target captured for another character is refused. Nothing replays a write
without the user's apply. Switching characters reloads Helper's collection from
the loaded card and starts a new session. An owner bridge without the comparison
omits its answer, and the controller then neither warns nor recovers.

An apply that changes the character's scoped Regexes, whether it installs,
updates, toggles or removes them, ends with one chat reload. The controller
requests it after the final durable comparison has passed and the outcome is
recorded for replay, and only when neither the card nor the chat changed during
the apply; the writers never reload. The reload re-renders shown messages and
lets SillyTavern rebuild its Regex panel, whose reorder stores the rows it
shows, and ask its first-use consent for the card's Regexes. When the user
allows them, SillyTavern's own follow-up reload is skipped by its reload lock
while the refresh runs, so the owner runs that one reload itself. It reads the chat
back from storage, so while SillyTavern reports a chat save in flight the owner
waits for that save to land, up to 60 seconds. A failed reload, or a save that
does not land, keeps the verified result and leaves a notice that reloads the
chat on click without writing anything again. No-op, refused, failed and
replayed applies never reload.

## Concurrency and terminal recovery

One writer/mutation latch is parent-owned across controller bundle/session reload. preflight may close; mutating/verifying cannot close/Escape/backdrop/cancel. Shared phase predicate owns this behavior; modal dismissibility separately covers recovery/terminal lifecycle. Each mutation step has a 60-second confirmation budget covering the host call, any matching save event and, where the writer owns it, durable readback; the apply's final capture has its own readback. Expiry reports partial apply with an unknown write outcome, stops the remaining plan and sends safe stage/target/timing diagnostics. It never asserts that the write failed to persist, aborts an opaque host write or retries it. The controller queue retains the in-flight call until it settles. Retiring its bootstrap runner invalidates the remaining plan while the parent continues tracking the submitted write. Late completion cannot replace the reported failure with success. Character switch/reload invalidation queues behind that settlement, with no background second writer.

The frame may acknowledge the timeout failure and close the modal while the host call is still pending. Closing hides the existing frame without disposing its session. Reopening retains that frame and cannot start another writer; session reload and runtime replacement remain blocked. The parent releases its mutation latch only after both terminal acknowledgement and controller queue settlement. A call that never settles therefore remains fenced, but the page shows an explicit unconfirmed-save failure instead of indefinite normal saving. This uses the existing failure protocol and runtime lifecycle ABI; independently deployed older peers retain their historical presentation/timeout behavior until updated.

Exact result/failure is retained until matching channelId/sessionNonce/actionId terminal-ack after iframe settles. Lost ACK/business port uses new terminal-ready port to replay exact terminal only; page repeats ACK without settling twice. No capture/prepare/apply capability resumes on recovery port. Runtime content published from the verified final capture is non-authoritative for the result and cannot define success; it is reused without an immediate reread unless an invalidation during or after the final read, a session/deferred-bridge change or a failure requires a fresh read. Uninstall revokes public reads/new registration immediately, leaves disposing globals/bridge until mutation settlement then removes only exact owned references, preserving foreign replacements.

## Session, runtime, and public API

Iframe inherits trusted-URL allowlist, sandbox without top-navigation, storage-access permission, no-referrer and exact event.origin/event.source; no broader duplicate frame implementation. Window offer/handshake/port ready shares fresh actionId/channelId/sessionNonce and pageOwnedChrome. Theme starts allowlisted query then same port; only ready connection accepts business. Retry creates new attempt/channel/controller/MessageChannel. Exact parent/frame/origin/document lease and unknown codec validate; pagehide destroys pending actions/listeners/port. Failure is finite controller-incompatible/recovery classification with safe stage/field/reason/status, no host body/names/IDs/keys/decoder payload.

The current host gives navigation and bridge startup separate 20-second budgets. Document `load` starts bridge startup; the first valid handshake starts the host-owned five-second controller-ready deadline. The frame bounds only discovery of the first offer, then keeps the offered port until the host either acknowledges readiness or removes the failed session. Historical hosts use earlier deadline origins: the launch host at Git `b191b830fb2c3f14b6c660ff1a1ecbfc6e2bfab2` starts its five-second deadline at session creation, while `20c51b17f` starts it at document load after a bounded navigation phase. Each host owns finite failure cleanup, so the frame defers readiness timing to that host release instead of imposing a duplicate deadline. Current recovery distinguishes navigation (`frame loading`), missing bridge/handshake (`frame startup`), and missing controller acknowledgement (`connection deadline`). The shared timing constants live with the Tavern protocol; terminal-result replay retains its separate retry cadence.

After installing its listener, a current frame sends one independent portless `request-connection` Envelope v1 that names its document (`documentId`). The host validates the exact active frame/source/origin, latches a pre-load request, and sends one stable ordinary offer after load. A post-load request replaces an unacknowledged legacy offer once and stops legacy retries; repeated requests of one document, and requests of shipped pages without `documentId`, cannot replace the port or renew startup. A same-origin replacement before load keeps the frame window and origin, so the offer made at load can miss the replacement's later listener: a request naming another document replaces an unacknowledged offer once more, without renewing startup. Offers use the same ordered window-message stream, so earlier legacy offers precede this final offer. A request arriving after an accepted handshake cannot replace its controller, even while character pinning is pending. Navigation after readiness was requested or a handshake accepted invalidates that document; explicit Reload creates a fresh session. Only peers without the request continue the historical 750-millisecond discovery cadence, including compatibility with shipped clients whose initial wait was only five seconds.

An embedded page starts its bridge from the app shell as soon as it knows it is framed; neither the session controls nor Local Preview initialization precede the bridge module and its request. When that module cannot load or evaluate, or starting it throws, the page sends one independent portless `startup-failed` Envelope v1 with a bounded reason (`bridge-unavailable`, `bridge-activation-failed`). Before a handshake, the host validates the same frame/source/origin and replaces its wait with a `frame startup` / `frame-startup-failed` reload recovery naming that reason. Like a request, a report before load waits for load and yields to a later request from a newer document. Without a report, for example when the page's own scripts cannot run, the generic startup deadline still applies; hosts without the reader ignore the message.

Business envelopes and their historical readers are unchanged. Old hosts ignore the optional request; old clients still receive unsolicited offers. Full timing recovery requires both updated peers: mixed deployments retain the historical peer's startup/retry limitations until upgraded, without requiring an atomic Workshop/CDN release.

Live lifecycle v1 recognizes old getter/two-method/three-method API ownership without invoking/disposal/migration; incompatible release/channel/origin/build/ABI needs whole Tavern recovery. Current active matching runtime only may re-register. Pending disposal/orphan bridge/rejected load blocks new install.

Public DaoyuanWorkshopAPI is frozen open/getEntry/getImages; same content scan/revision supplies controlled enabled character/worldbook entry metadata/primary keys, images and random selection. No body/secondary key/Regex/Registry locator/credentials crosses public entry contract. Same revision is cached, mutation success/partial failure invalidates, term overlay returns Wiki-only on absent/invalid/stale/uninstall. Host native Auth bridge publishes after trusted handshake and revokes on invalidation.

Reader-first Workshop deployment precedes Scripts host/snapshot writer upgrades; independent CDN/old pages/Worker/durable ledgers keep history reachable. No prelaunch v2–v11 unpublished shapes need revival, but shipped v1 and subsequent registered versions stay until concrete inventory/TTL/cleanup/rollback proof. Historical ledger migrates only on explicit apply, never read. Valid LKG within freshness can apply; no persistent highest-generation comparison. [Runtime upgrade](../compose/spec/workshop-tavern-runtime-upgrade.md), [read capacity](../compose/spec/workshop-tavern-read-capacity.md) and owning schemas/tests provide exact implementation evidence.
