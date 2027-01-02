# Versioned Schemas, Envelopes, and Lazy Normalization

Status: current stable architecture. This document owns unstable JSON boundaries and their producer/storage/consumer lifecycle. See the [versioned-envelope decision](../decisions/2026-07-16-versioned-schema-envelopes.md), [Registry/preview decision](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md), [post-launch compatibility decision](../decisions/2026-08-30-workshop-post-launch-compatibility.md), and [same-build boundaries and reader retirement decision](../decisions/2026-11-15-same-build-boundaries-and-reader-retirement.md).

Version identification and historical compatibility are separate decisions. A version identifies shape and detects stale/mismatched bytes on a boundary whose writer and reader can come from different builds; a same-build boundary ([§1.1](#11-same-build-boundaries)) has no version to identify. A historical reader exists only when an independently surviving byte/reference lifecycle can legitimately deliver old bytes to a supported new reader, and it is removed once that lifecycle has provably ended ([§2.5](#25-retiring-historical-readers)).

## Capability ownership

Contract history follows the capability that owns the bytes, regardless of its
current directory. Auth owns issuance/grant/session stores and codecs; Notifications
owns notification SQL/RPC/socket behavior and codecs; Wiki owns its complete
browsing and preference features, including storage codecs and historical migration
readers. Embed owns common iframe protocols; Search owns search formats while
Content/Data integration preserves project-specific admission. App names in rollout
ordering identify deployed producers and readers; moving source ownership does not
change the lifetime of their stored or in-flight bytes.
[Capability boundaries](./capability-package-boundaries.md) defines implementation
ownership; this document retains the same shipped lineages and compatibility duties.

## 1. Boundary inputs

Treat HTTP requests/responses, Redis/Runtime Cache/database JSON, custom JWE/JWT claims, browser storage/BroadcastChannel/postMessage, Widget/CDN/Registry/index/manifest JSON, and third-party API JSON as `unknown`. Decode with owning Zod schemas before domain/application use; JOSE separately verifies standard issuer/audience/time claims.

Owning codecs validate persisted JSON structure, supported envelope versions and
scalar formats such as UUIDv7, SHA-256, package versions and slugs. PostgreSQL does
not duplicate those checks. SQL retains relational identity/projection bindings,
foreign keys and uniqueness, own-row checks, append-only history, single-row
transition and immutability guards, counters and usage that many writers
maintain, and exact JavaScript-number boundaries. A codec cannot replace those
guarantees. SQL does not repeat a cross-table, quota or finalization check that
the owning TypeScript transaction already makes under its locks and CAS fences.

Apply that distinction to each predicate of a compound `CHECK`. A stored byte
count must be exact and nonnegative. A resource must have a positive length
and the fields required by its kind. A publisher's current allowance belongs
in the transaction that admits a new allocation. Lock the owner's usage row
before computing the change, include outstanding reservations, and commit the
allocation and its accounting together. A replay must leave the charge
unchanged. Changing an admission limit alone requires no SQL migration.
Check durable readers, in-flight reservations and execution budgets before
changing a limit. A lower limit must still allow historical evidence to be
read and cleanup to finish. See [Workshop content capacities](../compose/spec/workshop-content-capacities.md#release-images-and-private-storage).

Private-image references key their object foreign keys by object
identity alone: insert guards already bind the package, and package deletion
detaches objects by nulling their package, which a package-bound key rejected.

Every other Workshop trigger reads only its own row. These guards read another
table, each for a reason that no single owning transaction covers:

| Guard | Reason it stays |
| --- | --- |
| Delete branches of submissions, review decisions, Script Review attempts and decision evidence, validation runs and snapshot private sources, release publications, attempts, builds and objects, frozen entry-content references, package identities, version workflows and package audit events | Append-only history: a row leaves only through its owner's cascade, once the owning row is gone. |
| `workshop_guard_registry_object_cleanup_delete` | Append-only history: a ReleaseDocument object leaves only after every Registry request of its planned release, and a request leaves only while it never published. |
| `workshop_guard_submission_private_reference` | Submission image references leave with their submission, once its publication succeeded, or, for a rejected Submission, once a revision derived from it published the same asset with the same blob. |
| `workshop_guard_snapshot_private_source` and the snapshot insert branch of `workshop_guard_frozen_entry_content_reference` | A snapshot's first run seals its sources; only the entry-content backfill writes after it. |
| `workshop_guard_image_upload_intent_update`, `workshop_guard_private_image_object_update`, `workshop_guard_package_creation_intent` | Package and Draft lineage clears only after the referenced row is gone (`ON DELETE SET NULL`). Activating a private object also locks its processing upload, because the entry-content backfill activates objects without that lock. An object's `release_retained_at` is set once, only while a formal release references it. |
| `workshop_guard_authoring_draft_slice`, `workshop_assert_draft_current_revision_slice` | Every Draft save path writes slices; the transaction fence ties each slice to its Draft's revision CAS. |
| `workshop_sync_*` reference, allocation and usage triggers, `workshop_advance_trusted_catalog_revision` | Derived counts, usage and the trusted catalog revision that many writers maintain. |

Validation snapshots themselves have no delete guard. Retention pruning locks
the Drafts it prunes, skipping those another transaction holds, and deletes
only snapshots that are still unsubmitted and idle in that statement; runs
and submissions start only under their Draft's lock. A submitted snapshot
leaves only through its submission, whose guard rejects the delete.

Ordinary same-stack trusted TypeScript objects need no Envelope. Static authoring configuration can retain its own syntax or `$schema` with build-boundary runtime validation; public, cached, or cross-process delivery requires a registered wire lineage.

### 1.1 Same-build boundaries

A boundary is same-build when every writer and reader of its bytes is emitted
by one build artifact and nothing stores, caches or forwards the bytes beyond
that artifact's lifetime. Examples: a dedicated Worker the page loads through a
bundler-generated URL (its hash pins the bundle that created it), a
file one tooling run writes and the same run reads, or generated data that
only code of the same package build imports. Such a boundary still decodes
from `unknown` with its owning Zod schemas, but carries no Envelope, no
`schemaVersion`, no version-numbered schema or type names and no version
history in comments or lineage rows: a stale peer cannot exist, so a version
would detect nothing. It registers no lineage in `frozen-fixtures.ts`; its
README row states the same-build proof instead.

One realm of the build validates a large body whole, and the other does not
repeat it: its decoder checks the message's own fields and takes the body as an
object. The owning architecture page names the realm that validates each body.
This relaxation is for same-build messages alone.

A boundary is not same-build when any byte can outlive or leave the artifact:
browser or Tavern storage, Service Worker or HTTP caches, a page talking to its
own API across a deployment, iframes or windows of another origin or release,
Workflow or Queue payloads, Redis, KV, R2, Neon, CDN-published Scripts or any
external consumer. Those keep their lineages under §2. A boundary that
gains such a path becomes a v1 lineage at that change.

### Workshop execution ownership cutover

Workflow owns execution and Queue owns delivery and retries. PostgreSQL keeps
the business execution IDs (Publication attempts and Validation runs), their
inputs and outcomes, Registry snapshots and object cleanup evidence. It keeps no
Workflow instance ID, lease, attempt counter or concurrency permit: each
execution ID derives its one instance ID, the Workflow step's retry
configuration is the only retry budget, and image normalization capacity is
counted from the processing uploads themselves. See [Workshop runtime](./workshop-cloudflare-runtime.md#durable-execution-and-database).
The Registry Index object still owns its pathname, canonical hash and byte
length. Signed descriptors, retained bytes and the conditional pointer write
keep their existing contracts.

## 2. Current Envelope

```json
{"schemaVersion":2,"data":{"field":"value"}}
```

Root fields are transport metadata; business fields belong to `data`. Versions are positive integers, incremented for breaking shape or semantics. One encoder emits current bytes, or a registered down-level version that round-trips exactly ([§2.4](#24-entry-content-tag-and-down-level-emission)); business code never handwrites Envelopes. Ordinary Zod objects strip unknown fields rather than requiring exact keys or `.strict()`; dynamic-record constraints and cryptographic invariants are exceptions. Optional same-version additions require defaults/normalization; existing field semantics cannot be repurposed.

### 2.1 Classify lifecycle before compatibility

Compatibility is required for browser/operator durable state; database/Redis/cache/stable remote keys; Auth/session/cross-version messages; signed/public/independently released protocols; and historical immutable artifacts still reachable through current references.

First-party page read projections and their HTTP/RSC responses do not need historical readers, duplicate endpoints, or fallback shapes solely for already-open pages or a short deployment overlap. Update their in-repository producer and consumer together, validate the current contract, and require a page refresh on a version mismatch. This policy does not retire persisted bytes, externally consumed APIs, independently published clients, or mutation/recovery contracts. A response derived from historical storage still decodes that storage at its owning boundary.

A current-only lineage requires complete producer, byte set, reference/index closure, and reader to regenerate from the same checkout and switch atomically, or to use the first-party page refresh policy above, with no supported path from old durable artifacts to new readers. It strictly decodes current version; stale bytes fail closed or are safely regenerated. Being same-repository, Workshop-owned, session-scoped, or content-addressed alone does not establish this proof; a boundary that meets §1.1 needs no lineage at all.

Before changing an existing schema, answer:

1. Can bytes survive deployment, including HTTP/RSC, cached pages, cross-release iframe/window messages, browser/Tavern state, signed artifacts, or independent Scripts releases? If not, apply §1.1 instead.
2. Does the change add a required field, remove optional/default handling, narrow an enum, add strictness, or reduce a bound? Nullable still requires the key.
3. Does a historical reader use a frozen schema, or a live current/nested schema, derived extension, or identity migration followed by current-schema revalidation?

A live historical branch requires a default/normalizer, a genuinely frozen historical schema, or a new version with frozen old branch. Version names/comments do not prove freezing. Nested live structures invalidate nominal freezing. Tests must decode literal historical bytes; generating fixtures with current schemas/encoders proves nothing about history.

### 2.2 Workshop shipped baseline

Workshop's immutable release baseline is revision `b191b830fb2c3f14b6c660ff1a1ecbfc6e2bfab2` and Production Scripts `20260829181215-e693288` (2026-08-30). Earlier unpublished development shapes need no readers. The schemas actually shipped at that identity are each lineage's floor; branch names, `main..HEAD`, and pre-rebaseline development versions cannot substitute for it.

For a rolling change, expand readers and database constraints before switching writers, and contract only after old readers and writers are gone. When a database-only representation changes in a maintenance window, drain the old runtime and migrate directly with the matching release. Keep historical readers for durable bytes until reference and retention evidence shows they are unreachable. Shipped SQL, journals, snapshots, migration identities, and order remain immutable; append forward migrations. Earlier first-release/rebaseline text is completed historical context, never new authorization. No global clearing/rebaseline is normal schema evolution. Destructive rebaseline is exceptional recovery requiring exact-target evidence and explicit environment authorization, write fence, object inventory/readback, database reset/current-journal verification, compatible Worker checkpoint and Registry smoke before unfreezing; it is not a fallback for migration failure. No old `asset-in-place`, dual lineage, generic squash framework or speculative source matrix is supported.

Historical support can end with explicit lifecycle proof; it is not automatically permanent. Current-only exceptions cannot erase another lineage's shipped floor.

**One increment per Production release.** Compare the proposed release with the
previous Production revision and independently published Scripts/artifacts. A
lineage stays at its shipped version for compatible changes, or advances exactly
once for all breaking changes in that release. Preview iterations of that next
version do not establish Production history: fold their final shape into the next
version and remove intermediate readers, down-level writers and compatibility
fixtures. New independent lineages start at v1; an explicit entry-content tag also
accounts for the already shipped, implicitly v1 vocabulary. Preserve all actually
shipped older versions required by their byte lifecycles, including the launch
baseline above. SQL migration identities are ordered operations, not JSON schema
versions; already applied migration history remains append-only.

The 2026-11-01 release comparison uses `main-cf` revision
`5e2b890edb112fac431ae327b36ffb467b973d8a` and Production Scripts
[`20261026175130-401dbaa`](https://cdn.daoyuan.mayuworld.com/scripts/prod/releases/20261026175130-401dbaa/manifest.json),
source `7db3e090d06d907bbac79a117c6ec13014992eeb`. Both have frame v1,
host messages v8 and snapshot v5; Scripts also writes Ledger v2 and release
manifest v6. These are the previous release's versions, not replacements for the
older launch history. Frame/plan v2 (`f21bef889`) and v3 (`808be6d92`) were
introduced after these releases. Their final semantics are combined into v2;
only shipped v1 remains a historical reader and down-level writer. Frame commands
and apply plans live in the page/MessagePort preparation session, not durable
storage; the Ledger records the transaction identity, not a replayable frame.
Preview's v3 peers must reload after Workshop and Scripts are updated together;
unsupported messages fail before preparation or host writes. No persisted data
conversion or cleanup is required for this collapse.

CardManifest character-script integration uses the existing EC 2 vocabulary, without advancing CardManifest, Registry Index v5, trusted catalog v2, ValidationSnapshot, BuildPlan, PublicationBuild or PackageRelease. Full, compact and trusted CardManifest projections carry optional `contentVersion`; its absence retains EC 1 semantics and bytes. Index v1–v4 and trusted catalog v1 remain EC 1 readers. Script-bearing source switches add an optional `cardScripts` scope to plan/frame v2 using the existing source-addressed enabled-state contract; ordinary plans omit it and retain their previous encoding. Older strict readers reject the tagged Manifest or unknown switch scope before preparing writes. No historical signed Index, package artifact or stored publication is rewritten.

Production Scripts
[`20261105134126-44b3c81`](https://cdn.daoyuan.mayuworld.com/scripts/prod/releases/20261105134126-44b3c81/manifest.json)
(source `df0ba9d245d0952fd6dda0cf3e1eefef0d6d9658`) shipped snapshot v6 and
host messages v9. Script observation continues writing v6 with the existing
strict schema and codecs. Failed scripts reuse the open
`third-party-scripts-unreadable` notice and the existing common item locator
fields (`name`, `id`, `position`, `enabled`); no script-specific error schema,
field-path/reason record or new unusable-item scope is added. Raw failed items
stay in the owner capture. A partial script observation proves the valid items
it holds, but cannot prove an unrepresented script is absent.

Package-shared published images advance every lineage whose shipped reader
binds an image to its release. `main-cf` revision
`344f2f5553a391b3d863c37c2ee7c78adade01a2` and Production Scripts
`20261105134126-44b3c81` read Manifest v3, ReleaseDocument v3, compact Index
v5, RegistryPublicationSource v4, Plan v3, Build v4 and PackageRelease v5.
Each requires the release-keyed pathname (V1)
`packages/<packageRecordId>/releases/<version>/assets/<sha256>.webp`: archive
closure and the ReleaseDocument check it against the package version, and the
compact Index rebuilds a thumbnail locator from version and hash. A release
that names the package-shared pathname (V2)
`packages/<packageRecordId>/assets/<sha256>.webp` is therefore one new version
of each: compiler profile v4, Plan v4, Manifest v4, ReleaseDocument v4, Build
v5, PackageRelease v6, Index v6 and RegistryPublicationSource v5. The
version, never a content predicate at the reader, states the layout: v4
Manifests and ReleaseDocuments carry only V2 pathnames and earlier versions
only V1, so no reader rebuilds a pathname or guesses a layout, and every
shipped release keeps its signed bytes, objects and URLs. Nothing is migrated or republished; a package starts sharing images
with the next version approved after the writer deploys. See
[published images](./workshop-content-platform.md#published-images) for
storage, reuse and rollout order.

Registry Index v7 carries native CardManifest v2 data alongside compact v1
cards. RegistryPublicationSource v6 freezes either form of published card
data. Verify and hash each card in its original envelope before normalization.
Older Indexes remain readable and new publications use the lowest exact
representation. Publish readers before registering the first native v2 card.

### 2.3 Cryptographic and live-ABI exceptions

`.dymod` uses strict `{schemaVersion,payload,signature}`, with strict payload/content objects. Its protected RFC 8785 message contains `context: "daoyuan.workshop.dymod"`, schemaVersion, algorithm, keyId, and payload. Verify raw historical strict/canonical bytes, signature, and file closure before migration. Reject exotic/accessor/symbol/custom-array properties, own `__proto__`, lone surrogates, duplicate keys, or anything parsing would silently discard. The exception applies only to this signed format.

Registry descriptor, Index, and ReleaseDocument are independent strict lineages. Signature, raw hash/length, canonical identity, freshness, exact membership and locator bindings precede normalization. A low-level caller-selected key verifier is not build trust-root acceptance. CDN responses never extend the embedded trust root.

Tavern parent runtime is a surviving live capability, not serializable JSON. Frozen `.lifecycle` ABI v1 has owner `daoyuan-workshop`, immutable registration, and `getState(): active|disposing|disposed`; registration validates releaseId/channel/canonical origin and optional local buildId. Functions/references/load Promise gain no Envelope or storage. Recognize historical APIs from `ff1eb015a`, `18f1cc61c`, and `37db795a9` without invoking getters, disposal, or migration; require full-page recovery. Only matching active current release/channel/origin/buildId may re-register. Pending mutation disposal, orphan bridges, and rejected load remain blocking. This does not remove any historical JSON reader. See [runtime upgrade](../compose/spec/workshop-tavern-runtime-upgrade.md).

The owner bridge's optional `onWorldInfoActivated` callback is an additive live
capability. New runtimes keep prepared MOD random slots at their existing
placeholder when an older bridge cannot confirm native activation. Worldbook
names and entry UIDs used for this confirmation stay in the in-memory inventory;
entry indexes, ledgers, artifacts and persisted schemas are unchanged.

The durable script capture's optional `compareActive` read option and its
`activeMatchesStored` answer are additive too. Only a controller recovering from
a script write with an unknown outcome sends the option. An older bridge ignores
it and omits the answer, and a new controller then neither reports the
`script-activation-unconfirmed` notice nor asks that bridge's writer to activate
an unchanged collection, which it would write again. A new bridge's writer has
Helper load a target persistence already holds without writing it.

The owner bridge's optional `onHelperGeneration` callback is also additive: it
reports Tavern Helper's request, response-start and end events by generation
ID, and `onGenerationEnd` now passes the ID Helper gives a stop as an optional
argument. Older runtimes ignore both. A new runtime over an older bridge ends a
character-pool preparation only on native end and stop events, as before.

The owner bridge's optional `reloadWorkshopChat(characterId)` is additive too: it
re-renders the current chat when the given card is still current, after a native
chat save in flight has landed, and its own `chat_id_changed` does not reach
`onChatChanged` listeners. A current controller calls it once, as the last step
of a verified and recorded apply that wrote character Regexes, unless the chat
changed during the apply. A bridge without it still reloads inside its Regex
writer, so the new adapter treats its absence as nothing to do; an older
controller never calls it, and the new Regex writer then leaves the chat as
rendered until the next chat change.

### 2.4 Entry-content tag and down-level emission

Workshop entry content (Worldbook, Character, Regex and script entries) has one
frozen, versioned owner, the entry-content contract (EC) in
`@daoyuan/domain/entry-content`. EC reader range: versions 1–5. Version 1 is the shipped vocabulary, 2 adds
`script`, 3 adds optional per-Character injection switches, 4 adds
[entry operations](./workshop-dymod-format.md) and
[exact-baseline text patches](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#text-patches).
Entries of versions 1–3 state no operation and are read as additions.
Both JSON and text replacements require at least EC 4.
EC 5 adds optional `mvuScope` to Worldbook and Character additions. EC 4
remains a frozen reader for shipped operations, including those consumed by
Production Scripts `20261221172125-db3794f`. Native Regex and script bodies
and their private patch resources keep their existing tags.
A new kind or a field change in one kind is a new
EC version; no carrier lineage changes for it. Shipped-kind facts are immutable
in this in-band-tag model: changing one would alter how older tags are read and
requires an explicit per-version fact design. See the
[entry-content specification](../compose/spec/workshop-entry-content-contract.md).

**Open nested reference.** A frozen schema never reads a live list. Its one
permitted open reference is the in-band EC tag (`contentVersion`): a carrier
version admits every EC version in the reader range through
`byWorkshopEntryContentVersion`, and each tagged member is validated by that EC
version's frozen schemas, kinds and ordering keys. Historical bytes keep their
meaning because every tag is read by its own frozen version; what grows is the set
of tags a newer reader accepts. An unknown tag fails closed before interpretation.
Shipped carrier versions that predate the tag imply EC 1, and
`normalizeWorkshopEntryOrdering` gives them the current ordering keys (empty for
kinds their version could not contain). Nested envelopes without such a tag keep
pinning versions.

Orderings stay in each carrier's `ordering` as flattened `<group>Order` keys
(`worldbookOrder`, `regexOrder`, `scriptOrder`); the keys a document may contain
are fixed by its tag. Tag values: same-deployment carriers (Draft, slices,
Submission, snapshots, builds, releases, HTTP served to Workshop pages) write the
writer's current EC version; lineages with independent readers (frame/plan, Index,
Manifest, ReleaseDocument, Ledger) reach the lowest representable version through
down-level emission; the trusted catalog tags each release with the lowest version
of its entries, so catalog hashes do not move with the reader; a verified
ReleaseDocument keeps its signed tag after normalization.

**Down-level emission.** Writers emit the current version by default. The one
registered exception: a lineage whose bytes reach a supported reader that cannot
read the current version (an independently released Scripts runtime, Tavern
durable state read after a rollback) registers shipped versions on its codec
(`createVersionedEnvelopeCodec({ downlevel: [{ schemaVersion, envelopeSchema,
lower }] })`). `encode`/`encodeJson` emit the lowest registered version whose pure
`lower(data)` validates and decodes back through the lineage's own reader
deep-equal to the value. For JSON output, an object member whose value is
`undefined` is absent. Object transport and `encodeAt` distinguish that member
from an absent one. Array positions and typed bytes stay exact. If no older
version qualifies, the writer emits the current version.
`encodeAt(version, data)` encodes exactly, and `lowerDownlevelExactly` /
`lowestRepresentableDownlevel` serve wires that are not Envelopes. No content
predicate chooses a version. Hashed or signed bytes carry their version and sealed
replay never re-chooses: it reproduces the recorded version with the same `lower`
projection. Raising a floor follows reader retirement.

| Lineage | Registered floor | Reader that justifies it |
| --- | --- | --- |
| Frame command / apply plan | Plans use frame v3 / plan V3 unless either side records explicit built-in exclusions, which require frame v4 / plan V4. Other commands use the lowest exact version from v1 to v3 | Scripts runtimes released before plan V4 still handle plans without exclusions |
| Registry Index | v7 for native single-core cards. Earlier catalogs use compact v6 for shared thumbnails, v5 for newer entry kinds or v4 for EC 1 (frozen-plan replay tries v3, v2, v4, v5, v6, v7 exactly) | Same; v5 for Scripts runtimes released before package-shared images |
| `.dymod` Manifest and ReleaseDocument | v2 when the release is EC 1 (the content compiler profiles v3 and v4 record it); from profile v4, v2 or v3 only when the release publishes no image | Same, through the Index and installation |
| Package Installation Ledger | v2 for a legacy entity/Regex inventory, v3 with scripts, v4 with Character injection metadata; v5 for replacements or explicit bundle membership, v6 for explicit built-in exclusions | An earlier Scripts runtime after a rollback |
| DPoP IndexedDB state | v2 when the state has no Ed25519 fallback key | A cached page or rollback build that reads only v2 and would erase any other record |
| Host messages | v9 for the common messages, v10 for write-conflict reasons, v11 for script namesakes and cache-conflict details, v12 for replacement diagnostics, migration switch sources and complete reset plans, v13 for refusal and host checkpoints, requested changes, read progress, failed response metadata, extended write and readback evidence, unreachable originals and reset `gaps` | A Workshop page still open on an earlier Host protocol after deployment |
| Opening chat draft | v4 when the creator can round-trip the draft through v4 | Older cards and rollback readers can read drafts within their own text limits. Downgrade support excludes strings that fit the Unicode code point limit but exceed an older UTF-16 limit. See [Character Creator](../../packages/character-creator/README.md#wire-lineages) |

The host writes snapshot v6 when the installation records neither replacements
nor explicit bundle membership and the capture holds no global or preset Regex.
Snapshot v7 carries them, names global and preset Regexes by locator instead of
body, and drops component selection. Snapshot v8 carries explicit built-in
exclusions. Host messages use the lowest exact encoding from v9 through v13.
A page that cannot read a message must reload. A host that cannot read
the plan rejects it before preparing any writes.

### 2.5 Retiring historical readers

A historical reader is debt once its bytes can no longer arrive. Remove it,
with its frozen schemas, migration and fixtures, as soon as the owning lineage
row can record all of:

1. **Last writer.** The revision and date after which no Production writer,
   down-level writer or independently published Scripts release emits that
   version; check `main-cf` and the Scripts release manifests, not only
   `dev-cf`.
2. **Byte bound.** Where the bytes live and why they are gone: a TTL or cache
   freshness bound that has elapsed since the last writer, an in-flight lifetime
   (a sign-in round trip, an open message channel, a POST response), a
   best-effort store whose loss only repeats work, or a completed
   regeneration/backfill with its evidence.
3. **Failure.** What a straggler now meets: a cache miss, a refresh prompt, a
   fail-closed rejection or a repeated request.

Durable stores without such evidence (Neon rows, R2/Registry history, signed
`.dymod` and ReleaseDocument artifacts, browser localStorage/IndexedDB, Tavern
state) keep their readers. Retirement edits only readers: it never rewrites
stored bytes or shipped migrations. A lineage left with one version becomes
current-only and uses the single-version codec helper.

## 3. Registered wire lineages

Writers emit the listed current version, or a down-level version registered in [§2.4](#24-entry-content-tag-and-down-level-emission). Reader ranges include current plus the listed historical versions. Future/invalid versions fail closed unless an explicit cache-miss policy applies. Owning codecs and frozen fixtures are authoritative for exact fields; the lineage tables record lifecycle obligations, not a second schema implementation.

Each workspace lists the lineages its codecs own under "Wire lineages" in the README at its root, beside those codecs and the `frozen-fixtures.ts` that registers them, so adding or changing a lineage edits only its owner. Each row names the boundary, its current writer and its historical or current-only reader policy.

## 4. Frozen publication replay and opening lifecycle

Frozen execution survives deployments. New approvals use Plan/profile v2 and Manifest v2. Historical profile v1 produced Manifest v1 and v2. A sealed Build's original signed Manifest alone chooses version/signature: rebuild with the shared compiler/ZIP owner, verify original Manifest/artifact hash and length, continue original object confirmation, and never re-sign, replace envelope, or parse retired private key merely to reuse a signature. Unsealed old profile selects historical output from hash-verified SubmissionContent version; unknown/inconsistent nonempty presets reject. Keep these readers until incomplete/retry/sealed/Registry-reference/rollback inventories prove retirement. Current evidence does not establish retirement. See [sealed replay](../compose/spec/workshop-sealed-artifact-replay.md).

Opening content is owned by `@daoyuan/domain/opening/contracts`. Draft/Manifest/Submission/RD embed entry-ID keyed maps; shared exports/directories use bodies with IDs. Selected directory content is copied configuration, never durable chat identity. Build-local card pool/identity uses exact version registration and full source inputs in the same Regex artifact, with no independent remote JSON lifecycle. Presets do not become Tavern inventory/apply/snapshot/ledger members.

Registry writes immutable directory and verifies hash/length before Index/descriptor/fence/CAS advancement; empty directory is valid. Renewal reuses original Index/directory. Protected API returns original private/no-store bytes and checks descriptor freshness even on cache hits. Creator trusts exact HTTPS/bridge origin and validates Envelope/reference closure, without claiming independent signature verification.

Forward migrations `20260906091537_expand_opening_presets`, `20260906091837_validate_opening_presets`, and `20260906091838_contract_opening_presets` expand object kinds/JSON constraints. Contract replaces old v1-only CHECK with validated v1/v2 CHECK; it does not delete v1 rows/readers/artifacts. Reader/database first, writer second; old Index/review/HTTP clients reject new format and need updated builds. Rollback retains written-version readers. Frozen old Index plans restore their exact stored identity; source version alone cannot choose target version, overwrite/replan/delete is forbidden.

Opening durable values are independent lineages even when they reuse extra.daoyuanOpening. Pending retries the same attempt; export restores configuration without submission/extraction authority. No expiry/clear mechanism authorizes reader removal. New receipts allow editable ordinary entries without ownership hashes; old pending/entry ownership remains recoverable. Incomplete empty book may be retained and a new destination chosen.

New pending mvu freezes validated incremental results/skipped fields; preserve current stat_data and write only supported original-schema paths/types with actual schema defaults. Do not infer extension paths or recompute pending after variable-script change. V1/v2 pending retains its historical initialization and eligibility; v3 retains its frozen incremental result and single-message delivery.

Two-message openings save canonical opening information and the complete initial MVU envelope at message 0 before generating the story. An unfinished setup retains the creator marker as a recovery entry; completion removes it. The frozen first reply is appended at message 1 through native `createChatMessages` with `refresh: 'affected'`. MVU owns parsing and derives message 1 state from message 0; the creator does not parse commands itself. Completion requires checked native processing and persisted readback, not merely a created reply. Recovery recognizes the same attempt's existing reply without appending it again or overwriting its updated variables. Submission preserves inactive swipes/metadata and recognizes completion after later messages without rewriting the chat.

Exact destination-book legacy JSON conversion/unbinding is idempotent, preserves unrelated entries/metadata/settings, leaves undecodable content unchanged, verifies writes, and is nonblocking maintenance; it never scans other books or restores source binding.

## 5. Decoder and encoder ownership

`@daoyuan/schema/versioned-envelope` supplies primitives; each business owner supplies current and lifecycle-required historical Zod schemas, pure migration, current data schema, and one encoder. Prefer discriminated unions, so a current Envelope is parsed only by its own branch; a plain union, for unversioned legacy, wrapped (preprocessed or byte-checked) branches or same-discriminator different shape, lists the current branch first. Current-only has no historical schema/migration: decode parses its current Envelope schema once, including field defaults and normalization. Historical decoding validates the persisted shape, migrates it, then validates the resulting current data. A codec with historical readers parses a current Envelope once too: its current branch validates with the current data schema, the codec returns that data without migrating it, and `migrate` receives only historical outputs (the factory's types enforce both). A carrier whose current Envelope version holds in-band older content (an entry-content tag) reads it in that branch with `byWorkshopEntryContentVersionAsCurrent`: current content is validated once, older content by its frozen member and then, upgraded, as current. Frozen nested schemas that hashed records embed stay exact. Both factories validate writer input against the current Envelope schema.

Canonical hash/signature/UTF-8 quota uses owning encoder then RFC 8785 canonical-json, not JSON.stringify, physical database size, or handwritten sorting. Signed historical verification and current-memory migration are distinct stages; migration never writes back immutable artifacts. Generation is publication ordering, indexSha256 is content identity, neither is schemaVersion/ETag. Package available/withdrawn and release available/yanked are separate states.

Local file-card admission caps are 16 MiB UTF-8, depth 32, 4,096 Worldbook+Regex entries, 200,000 JSON nodes, 4 MiB per string. Reject whole input, never truncate. Strict five-part marker plus exact package/version/full hash and ReleaseDocument entry closure determines identity; absent snapshot membership has PACKAGE_RELEASE_NOT_IN_SNAPSHOT/no verdict, mismatched hash fails, withdrawn no-locator is unverified-withdrawn. Title/body similarity is not fallback identity. Raw/projected data stays in tab memory.

Legacy scalar storage fallback applies only if input is not valid JSON; valid unknown-version Envelope cannot be reinterpreted as a scalar. Prohibit JSON/HTTP type assertions, Partial as decoder, exact-key handwritten schemas, version types without runtime verification, duplicated reader/writer shapes, and new positional cross-process data.

## 6. Redis and atomic Lua

TypeScript Zod is format authority. Lua reads the same version set, writes current Envelope only on successful commit, and shares valid/historical/corrupt/future fixtures with TypeScript. Use one named ARGV command Envelope and named result Envelope; Redis KEYS order remains ABI. Keyspace generation is distinct from value schema version. Permanent scalars/retired-writer poison/KEYS ABI remain validated scalar/literal values rather than fake Envelopes.

Default migration is lazy read normalization. Backward reader compatibility does not guarantee old deployments can read new writes. Rollback additionally needs reader-first rollout, new keyspace, or an explicitly planned dual-write strategy.

## 7. Failure and verification

Invalid public writes return stable 4xx without persistence. Invalid external/cache reads are misses; corrupt/future counters/limiter fail closed. Browser records follow owning delete/ignore/rebuild policy. Public artifacts reject installation with resource/version diagnostics. Tavern connection failures clean up frame/ports/controller/subscriptions and expose finite local results without raw payload. Third-party response failures never enter Auth/business logic. Third-party unknown-field forwarding may use loose object only after owned invariants are verified, never for project Envelopes.

Every codec tests current roundtrip, literal historical normalization or representative old-version rejection, safe unknown-field stripping (strict crypto instead rejects every nested unknown member), future version, required/type/bound/corrupt cases, and Lua equivalence where applicable. Crypto also covers protected-field tamper, canonical JSON/Base64URL, key/domain rejection, and verify-before-migrate.

Each workspace registers the production files that declare its versioned codecs, with their lineages, under `codecs` in the `frozen-fixtures.ts` at its root; a codec change registers it beside the code it changes. `tooling/verification/tests/schema-frozen-fixtures.test.ts` loads every workspace's registrations and fails on a file declaring a versioned codec that no workspace registers, a stale entry, or an entry registered twice or outside its workspace; actual owning tests prove each historical branch with fixed JSON/object/canonical literals. Arbitrary helper imports or variable names are not evidence. Local resource-measurement and browser-navigation harnesses are registered as explicit `sameBuildExceptions`; current-only codecs test rejection and regeneration instead of a speculative history matrix. Generic codec declarations are included in scanning.

Graph/boundary gates reject unverified JSON/storage assertions and unencoded responses, constrain shared schema imports, and must track aliases/assignment with real schemas rather than parse/decode function names. Alias/assignment scanning remains unimplemented. Internal cross-storage routes use owning shared schema/Envelope and reject scheme-relative/backslash/control-character paths.

## 8. Diagnostic and consent lifecycles

Optional X-Workshop-Failure-Id correlates safe server event/local client report without changing status/Envelope/cache/HEAD semantics; historical responses may omit it. Expected input failures keep local evidence, never raw exception/body/credential response.

Safe `workshop.failure` v1 allows optional durationMs (nonnegative phase milliseconds), actionId and field; missing historical values remain absent. Safe logs never return into business state. Sentry groups by stage/field/reason, while random IDs only correlate. Worker diagnostic additions preserve missing historical evidence rather than inventing causes. Raw Error.cause stays local memory; internal cross-bundle errors use finite code/owner schema, not instanceof or exception-text inference. Reporting failure never replaces operation result or mutation authority.

Sentry business fingerprints apply to validated owner failure events; unclassified global browser errors retain SDK grouping. SDK environment comes from the deployment target and agrees with known failure context. Final Workflow step failures are owner-reported before SDK automatic capture can mark the thrown object as already captured. Expected Validation claim-wait errors remain local warnings while execution falls back to settlement; only exhausted settlement promotes them to an owner error. Other nonterminal retries retain their existing warning and recovery semantics.

Editor mutation diagnostics use explicit action labels for saves, structural edits, validation, submission, and failed validation-status reads. Automatic uncertainty checks retain the triggering action's diagnostics. Server phase diagnostics reuse the existing optional `error.phase`, `classification`, `code`, and `durationMs` fields; no new wire version or stored business value is introduced. The producer is the current server boundary, storage is retained operational telemetry, and readers continue accepting historical v1 events without those fields. Missing historical phase/classification facts remain absent rather than being reconstructed from current code.

Phase runners retain the original thrown object and keep its innermost failed phase in memory until the owning failure report. The final server reporter enriches the failure once; forwarding adapters do not repeat that work. Labels and error classifications come from fixed code-owned sets; bounded cause inspection may recognize driver/transport codes but never emits exception text, SQL, parameters, constraint names, schema issue values, URLs, or credentials. Unknown exceptions stay explicitly unclassified. Phase duration measures the owning failed operation, not the whole request: profile preparation includes transaction setup and preparation, while commit timing starts only after the callback succeeds. These diagnostics do not establish rollback, change retry policy, or turn a committed validation/submission into a failure when deferred dispatch fails. Concurrent failures with distinct error objects remain isolated; a reused error object retains its first phase annotation rather than being mutated by later catches.

User-consented browser reporting sends only Error name/text/stack/cause through the final gate, excluding arbitrary object/request/identity fields, attachments and breadcrumbs. Tavern errors are sent directly from their own realm only after current consent; otherwise remain local console. Exception text can contain private content, so localized product settings disclose this. See [consented reporting](../compose/spec/workshop-consented-error-reporting.md) and [actionable feedback](../compose/spec/actionable-error-feedback.md).
