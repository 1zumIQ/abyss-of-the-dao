# Versioned Schemas, Envelopes, and Lazy Normalization

Status: current stable architecture. This document owns unstable JSON boundaries and their producer/storage/consumer lifecycle. See the [versioned-envelope decision](../decisions/2026-07-16-versioned-schema-envelopes.md), [Registry/preview decision](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md), and [post-launch compatibility decision](../decisions/2026-08-30-workshop-post-launch-compatibility.md).

Version identification and historical compatibility are separate decisions. A version always identifies shape and detects stale/mismatched bytes. A historical reader exists only when an independently surviving byte/reference lifecycle can legitimately deliver old bytes to a supported new reader.

## Capability ownership

Contract history follows the capability that owns the bytes, regardless of its
current directory. Auth owns issuance/grant/session stores and codecs; Notifications
owns notification SQL/RPC/socket behavior and codecs; Wiki owns its complete
browsing and preference features, including storage codecs and historical migration
readers. Modal owns common iframe protocols; Search owns search formats while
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
The forward `20261105101157_contract_codec_validation` migration
removes the duplicate format checks without rewriting stored JSON.
`20261113175339_contract_redundant_trigger_checks` drops the deferred validators
and cross-table trigger queries that repeated TypeScript checks, and
`20261114003020_contract_remaining_guard_checks` drops the remaining ones, from
Registry, Script Review and Blob cleanup to package deletion. Guards fence
an execution by its business identity and status; they no longer compare a
stored Workflow run ID, which `20261113190212_contract_workshop_execution_state`
drops.
Private-image references likewise key their object foreign keys by object
identity alone: insert guards already bind the package, and package deletion
detaches objects by nulling their package, which a package-bound key rejected.
The forward `20261107191011_contract_private_image_package_keys` migration
replaces those keys and drops the package-scoped unique constraints that only
backed them.

Every other Workshop trigger reads only its own row. These guards read another
table, each for a reason that no single owning transaction covers:

| Guard | Reason it stays |
| --- | --- |
| Delete branches of submissions, review decisions, Script Review attempts and decision evidence, validation runs and snapshot private sources, release publications, attempts, builds and objects, frozen entry-content references, package identities, version workflows and package audit events | Append-only history: a row leaves only through its owner's cascade, once the owning row is gone. |
| `workshop_guard_registry_object_cleanup_delete` | Append-only history: a ReleaseDocument object leaves only after every Registry request of its planned release, and a request leaves only while it never published. |
| `workshop_guard_submission_private_reference` | Submission image references leave with their submission, or once its publication succeeded. |
| `workshop_guard_snapshot_private_source` and the snapshot insert branch of `workshop_guard_frozen_entry_content_reference` | A snapshot's first run seals its sources; only the entry-content backfill writes after it. |
| `workshop_guard_image_upload_intent_update`, `workshop_guard_private_image_object_update`, `workshop_guard_package_creation_intent` | Package and Draft lineage clears only after the referenced row is gone (`ON DELETE SET NULL`). Activating a private object also locks its processing upload, because the entry-content backfill activates objects without that lock. |
| `workshop_guard_authoring_draft_slice`, `workshop_assert_draft_current_revision_slice` | Every Draft save path writes slices; the transaction fence ties each slice to its Draft's revision CAS. |
| `workshop_sync_*` reference, allocation and usage triggers, `workshop_advance_trusted_catalog_revision` | Derived counts, usage and the trusted catalog revision that many writers maintain. |

Validation snapshots themselves have no delete guard. Retention pruning locks
the Drafts it prunes, skipping those another transaction holds, and deletes
only snapshots that are still unsubmitted and idle in that statement; runs
and submissions start only under their Draft's lock. A submitted snapshot
leaves only through its submission, whose guard rejects the delete.

Ordinary same-stack trusted TypeScript objects need no Envelope. Static authoring configuration can retain its own syntax or `$schema` with build-boundary runtime validation; public, cached, or cross-process delivery requires a registered wire lineage.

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

Apply `20261112051845_contract_workshop_execution_ownership`,
`20261113175339_contract_redundant_trigger_checks`,
`20261113190212_contract_workshop_execution_state` and
`20261114003020_contract_remaining_guard_checks` in one Production maintenance
window with the matching Workshop release. Preview applies the last one as an
ordinary forward migration with the release that adds it:

1. Pause admission of Validation, Publication, Script Review, Registry and
   cleanup producers. Let the old Workflows and Queues finish the work they
   already accepted, including retries and unresolved dead letters. Stop the
   old Workshop runtime and operator processes that write the database.
2. Run `daoyuan db migrate --target <target> --apply` from the new release.
   Apply any already pending forward migrations in the same window. The
   execution migration removes the old fields, tables and guards in one
   transaction; the trigger migration then drops checks that the new
   release's TypeScript owns. The execution-state migration drops the stored
   Workflow run IDs of Publication attempts, builds, objects and Validation
   runs with their three-column fence keys (attempt keys replace them), the
   upload-intent lease and attempt counter, and the normalization permit
   table, and rewrites the guards and views that named them. Old writers set
   and compared those columns, so keep them stopped after it commits; an
   upload still processing finishes or expires at its own deadline. The
   remaining-guard migration then drops the cross-table re-checks, including
   package deletion's handoff check, and expects the new release's package
   deletion, which removes Registry requests before their ReleaseDocument
   objects.
3. Start the matching Worker, check readiness, and reopen admission.

The drain retires queued messages and Workflow checkpoints from the old
execution protocol. Historical Validation reports, publication outcomes,
signed Registry snapshots and object deletion evidence remain readable.

## 2. Current Envelope

```json
{"schemaVersion":2,"data":{"field":"value"}}
```

Root fields are transport metadata; business fields belong to `data`. Versions are positive integers, incremented for breaking shape or semantics. One encoder emits current bytes, or a registered down-level version that round-trips exactly ([§2.4](#24-entry-content-tag-and-down-level-emission)); business code never handwrites Envelopes. Ordinary Zod objects strip unknown fields rather than requiring exact keys or `.strict()`; dynamic-record constraints and cryptographic invariants are exceptions. Optional same-version additions require defaults/normalization; existing field semantics cannot be repurposed.

### 2.1 Classify lifecycle before compatibility

Compatibility is required for browser/operator durable state; database/Redis/cache/stable remote keys; Auth/session/cross-version messages; signed/public/independently released protocols; and historical immutable artifacts still reachable through current references.

First-party page read projections and their HTTP/RSC responses do not need historical readers, duplicate endpoints, or fallback shapes solely for already-open pages or a short deployment overlap. Update their in-repository producer and consumer together, validate the current contract, and require a page refresh on a version mismatch. This policy does not retire persisted bytes, externally consumed APIs, independently published clients, or mutation/recovery contracts. A response derived from historical storage still decodes that storage at its owning boundary.

A current-only lineage requires complete producer, byte set, reference/index closure, and reader to regenerate from the same checkout and switch atomically, or to use the first-party page refresh policy above, with no supported path from old durable artifacts to new readers. It strictly decodes current version; stale bytes fail closed or are safely regenerated. Being same-repository, same-build, Workshop-owned, session-scoped, or content-addressed alone does not establish this proof.

Before changing an existing schema, answer:

1. Can bytes survive deployment, including HTTP/RSC, cached pages, iframe/Worker messages, browser/Tavern state, signed artifacts, or independent Scripts releases?
2. Does the change add a required field, remove optional/default handling, narrow an enum, add strictness, or reduce a bound? Nullable still requires the key.
3. Does a historical reader use a frozen schema, or a live current/nested schema, derived extension, or identity migration followed by current-schema revalidation?

A live historical branch requires a default/normalizer, a genuinely frozen historical schema, or a new version with frozen old branch. Version names/comments do not prove freezing. Nested live structures invalidate nominal freezing. Tests must decode literal historical bytes; generating fixtures with current schemas/encoders proves nothing about history.

### 2.2 Workshop shipped baseline

Workshop's immutable release baseline is revision `e69328810bc0f6bd0bbd4baa2169b0638166af9a` and Production Scripts `20260829181215-e693288` (2026-08-30). Earlier unpublished development shapes need no readers. The schemas actually shipped at that identity are each lineage's floor; branch names, `main..HEAD`, and pre-rebaseline development versions cannot substitute for it.

For a rolling change, expand readers and database constraints before switching writers, and contract only after old readers and writers are gone. When a database-only representation changes in a maintenance window, drain the old runtime and migrate directly with the matching release. Keep historical readers for durable bytes until reference and retention evidence shows they are unreachable. Shipped SQL, journals, snapshots, migration identities, and order remain immutable; append forward migrations. Earlier first-release/rebaseline text is completed historical context, never new authorization. No global clearing/rebaseline is normal schema evolution.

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
`25f350a589413aac8fb24cd2efcf5f3fc378f468` and Production Scripts
[`20261026175130-401dbaa`](https://cdn.daoyuan.mayuworld.com/scripts/prod/releases/20261026175130-401dbaa/manifest.json),
source `401dbaaa4f433337bc37020cc93843f1b2874684`. Both have frame v1,
host messages v8 and snapshot v5; Scripts also writes Ledger v2 and release
manifest v6. These are the previous release's versions, not replacements for the
older launch history. Frame/plan v2 (`175475880`) and v3 (`b8ba3626c`) were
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
(source `44b3c81c8ba7e7e46b0c8995f37f4d770d251149`) shipped snapshot v6 and
host messages v9. Script observation continues writing v6 with the existing
strict schema and codecs. Failed scripts reuse the open
`third-party-scripts-unreadable` notice and the existing common item locator
fields (`name`, `id`, `position`, `enabled`); no script-specific error schema,
field-path/reason record or new unusable-item scope is added. Raw failed items
stay in the owner capture. A partial script observation proves the valid items
it holds, but cannot prove an unrepresented script is absent.

Package-shared published images advance every lineage whose shipped reader
binds an image to its release. `main-cf` revision
`d1545e7051c84d0f0c2223040f5a94e4f75af2a2` and Production Scripts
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

### 2.3 Cryptographic and live-ABI exceptions

`.dymod` uses strict `{schemaVersion,payload,signature}`, with strict payload/content objects. Its protected RFC 8785 message contains `context: "daoyuan.workshop.dymod"`, schemaVersion, algorithm, keyId, and payload. Verify raw historical strict/canonical bytes, signature, and file closure before migration. Reject exotic/accessor/symbol/custom-array properties, own `__proto__`, lone surrogates, duplicate keys, or anything parsing would silently discard. The exception applies only to this signed format.

Registry descriptor, Index, and ReleaseDocument are independent strict lineages. Signature, raw hash/length, canonical identity, freshness, exact membership and locator bindings precede normalization. A low-level caller-selected key verifier is not build trust-root acceptance. CDN responses never extend the embedded trust root.

Tavern parent runtime is a surviving live capability, not serializable JSON. Frozen `.lifecycle` ABI v1 has owner `daoyuan-workshop`, immutable registration, and `getState(): active|disposing|disposed`; registration validates releaseId/channel/canonical origin and optional local buildId. Functions/references/load Promise gain no Envelope or storage. Recognize historical APIs from `de677d9b4`, `0d1729767`, and `07b10966d` without invoking getters, disposal, or migration; require full-page recovery. Only matching active current release/channel/origin/buildId may re-register. Pending mutation disposal, orphan bridges, and rejected load remain blocking. This does not remove any historical JSON reader. See [runtime upgrade](../compose/spec/workshop-tavern-runtime-upgrade.md).

The owner bridge's optional `onWorldInfoActivated` callback is an additive live
capability. New runtimes keep prepared MOD random slots at their existing
placeholder when an older bridge cannot confirm native activation. Worldbook
names and entry UIDs used for this confirmation stay in the in-memory inventory;
entry indexes, ledgers, artifacts and persisted schemas are unchanged.

### 2.4 Entry-content tag and down-level emission

Workshop entry content (Worldbook, Character, Regex and script entries) has one
frozen, versioned owner, the entry-content contract (EC) in
`@daoyuan/domain/entry-content`. EC reader range: versions 1–2 (1 is the shipped
vocabulary, 2 adds `script`). A new kind or a field change in one kind is a new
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
deep-equal to the value; otherwise the next, and current always represents.
`encodeAt(version, data)` encodes exactly, and `lowerDownlevelExactly` /
`lowestRepresentableDownlevel` serve wires that are not Envelopes. No content
predicate chooses a version. Hashed or signed bytes carry their version and sealed
replay never re-chooses: it reproduces the recorded version with the same `lower`
projection. Raising a floor follows reader retirement.

| Lineage | Registered floor | Reader that justifies it |
| --- | --- | --- |
| Frame command / apply plan | v1 when every package is EC 1 and the plan upgrades no Card Regex in place | Scripts runtimes released before script support and in-place character-pool upgrades |
| Registry Index | compact v4 when every available release is EC 1 and v5 otherwise, each only while every thumbnail is release-keyed (frozen-plan replay tries v3, v2, v4, v5, v6 exactly) | Same; v5 for Scripts runtimes released before package-shared images |
| `.dymod` Manifest and ReleaseDocument | v2 when the release is EC 1 (the content compiler profiles v3 and v4 record it); from profile v4, v2 or v3 only when the release publishes no image | Same, through the Index and installation |
| Package Installation Ledger | v2 when the inventory has no script | An earlier Scripts runtime after a rollback |
| DPoP IndexedDB state | v2 when the state has no Ed25519 fallback key | A cached page or rollback build that reads only v2 and would erase any other record |

Host messages and the host snapshot register nothing: snapshot v6 and host
messages v9 are always written, so pages cached before the Scripts release fail
the connection on v9 until reloaded. The codec registrations own all down-level
selection, including frame v1 only when it represents the complete plan.

## 3. Registered wire lineages

Writers emit the listed current version, or a down-level version registered in [§2.4](#24-entry-content-tag-and-down-level-emission). Reader ranges include current plus the listed historical versions. Future/invalid versions fail closed unless an explicit cache-miss policy applies. Owning codecs and frozen fixtures are authoritative for exact fields; this inventory records lifecycle obligations, not a second schema implementation.

### Wiki, Catalog, Scripts, and browser state

I18N has not shipped to Production. Its locale preference is a current-only `en`/`zh` Cookie; the former localStorage envelope and locale event payload are retired without migration. Same-document change events carry no data. This exception does not change other shipped browser or Scripts contracts.

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Agent search | V1 path Envelope v1; independent V2 paging path v2 | Keep V1 HTTP/decoder; V2 cannot reinterpret truncated V1 as complete pages. `packages/publishing/src/agent-knowledge/contracts.ts` |
| Agent continuation | URL-safe Base64 Envelope v1 | Bind query/scope/version/limit/offset/resource/provider; corruption/query mismatch rejects, changed resource/provider yields `STALE_RESOURCE`; no permission or persistence. `packages/publishing/src/agent-knowledge/contracts.ts` |
| Applause HTTP/cache | v3 | Read flat v1 and Envelope v2. `catalog/applause/protocol` |
| Site notification socket frames | path-versioned `/api/notifications/v1/*` | New lineage from the [dedicated Worker decision](../decisions/2026-10-30-dedicated-notification-worker.md). A breaking frame change adds a new path, because open tabs keep their build. `@daoyuan/notifications/contracts` |
| Site notification stored polls | Envelope v1 | `NotificationFeed.polls` lives in durable storage, so retain readers once shipped. Other Feed and User columns are relational. `packages/notifications/src/worker/feed.ts` |
| Site notification administration HTTP and RPC | initial v1 | Commands and results cross independently deployed Workshop and Worker units; keep this contract through the move to a service binding. `@daoyuan/notifications/contracts` |
| Earlier site notification HTTP, socket, RPC and Actor storage | retired | Removed under the owner's start-empty decision, with reachability evidence in the [decision](../decisions/2026-10-30-dedicated-notification-worker.md#reachability-evidence-for-removed-readers). Old tabs receive 410 until the catch-all is removed. Clearing the stored data still needs separately authorized tombstones. |
| Auth session response/session-changed | v2 | Read v1/unversioned legacy. `auth/contracts` |
| Auth session JWE | current-only v3 with current legalVersion | Old v1/v2 requires login; no retained session secret. `auth/session/server` |
| OAuth state | current-only v5 with legalVersion | Reject v1–v4/legacy; restart login. Wiki discord-oauth/server |
| Ordinary OAuth start | v1 JSON or form `request` encoded by same codec | Keep shipped JSON POST/201. Form writes state Cookie and returns 303; popup form requires requestId. GET/flat/old consent reject. `auth/contracts`, Wiki start route |
| Popup result/result channel | result v2, optional verified-state requestId; existing outer channel ID | Keep unversioned popup/v1 channel and shipped v2 without ID. Unbound source requires exact origin/surface/random requestId/real other Window; legacy without ID requires already-bound source. Final grant/session verification remains. Wiki callback response |
| Other Auth errors/messages | v2 | Read v1/legacy. `auth/contracts` |
| Embed Cookie probe | v1 | Shipped first version. `auth/contracts` |
| External bridge capability/open | shipped v2 unchanged | Independently released host/cached frame keeps v2 reachable; attempt TTL does not retire bridge. `auth/contracts` and Auth's host bridge, bound by the owning Widget/Tavern runtime |
| External bridge recovery navigation | independent shipped Envelope v1 unchanged | Retain v1 historical reader for independently released host/cached frame/old-page recovery; do not infer v2 from capability/open lineage |
| Capability request | new independent `request-external-auth-capability` v2 | Source/type only; exact source/origin validation, existing unsolicited announcement remains; old host ignores request. No ACK/retry/store. `auth/browser` |
| Host opener failure | new independent `external-auth-open-failed` v2 | Host → frame, source/type/bridge ID only, sent only when the host opener threw; the frame accepts it from its bound parent and bridge and ends the attempt as `navigation-unavailable`. Old frames ignore it and keep their deadline; old hosts never send it. No ACK/retry/store. `auth/contracts`, Scripts embedded platform |
| External attempt/result/Redis | current-only v2 with legalVersion | Existing reader unchanged, reject v1/flat; five-minute attempt can be recreated. Excludes host/frame bridge |
| DPoP attempt/result/state | current-only v2/legalVersion | Restart old attempts. Wiki dpop-consumer |
| DPoP grant/access claims | current-only payload v2, v2 HKDF/legalVersion | Old credentials require `reauth-required`. `auth/server/dpop-consumer` |
| DPoP IndexedDB state | v3 native, anonymous or Ed25519 fallback; down-level v2 for native or anonymous ([§2.4](#24-entry-content-tag-and-down-level-emission)) | Read v2/v3. v2-only builds never meet and erase a native credential, and fallback keys are only created where those builds cannot use DPoP. Other invalid state becomes a new anonymous generation. `auth/browser` |
| Redis Applause account-day quota | v2 | Read persisted tuple v1 through the writer fence and Beijing-day TTL. New writes persist only v2; source/global legacy limiter fields have no current readers. |
| Redis Applause Lua command/result | Bundled current envelope | Each binary executes its own script SHA or its exact source on NOSCRIPT. Positional script results cannot survive as stored data. `redis/scripts/script-protocol.ts` |
| Quota/preferences/modal/markers | quota v4; portrait v3; image v1; favorites v2 entry IDs; other preference v1; history v2/scalar v1 | Quota v2/v3; portrait scalar/v1/v2; favorites legacy array/v1 names map through the permanent registry, unknown names drop; history raw path/flat/v1; other scalar/array lazy rewrite. Image v1 has no old reader. Owning colocated codecs |
| Share/migration payload | share v2; migration v3 entry-ID favorites | Share reads flat v1; migration reads flat v1 and v2 names through the same registry mapping. Preserve browser keys. sharing/preferences codecs |
| Applause/modal iframe messages | v3/v2 | Read flat v2/flat v1. Shared protocol entries |
| Dataset index | v3 | Current-only fully rebuilt generated tree. data/artifacts |
| Character artifact | v5 ordered images | Current-only; reject v1–v4. No temporary source locators enter artifact |
| Lore detail/index | v3/v2 | Current-only; detail owns full managed ordered images, index does not duplicate them |
| Fortune/Changelog | v2/v3 | Current-only rebuilt tree. Changelog canonical portrait/oldPortrait/newPortrait includes URL/dimensions/LQIP |
| Catalog Image Manifest | v6 | Current-only Git state regenerated/synchronized with branch-matching reader; usage is version/name/index, reject v1–v5; physical namespace remains characters/images/v1 |
| Upstream ImageIndex | strict third-party v2, no Envelope | Validate character/sect, open themes/tags; project to owning generated artifacts. Content image contracts |
| Vinext patch capability manifest | v2 | First lineage; unknown/missing capability rejects. Wiki patch verification |
| Fortune description HTTP | v1 | Shipped first version; owning client-data codec |
| Catalog Search manifest/documents | v1/v2 | Deployment-local current-only; complete manifest/artifact/routes/consumer atomic closure. Three scope indexes, not a fourth aggregate |
| Orama artifact | native persistence JSON | Engine/version/fingerprint/hash/decoded-body caps and recovered-key closure bound by manifest; no project Envelope |
| ModalAsset/Modal Links | v4/v2 | Wiki v4 content-addressed full body/path/manifest rebuild is current-only and rejects Workshop branch. Workshop v4 protected entry-preview HTTP has independent client lifecycle and must retain v4 reader. Shared modal/asset and Wiki client-data |
| Term index/summaries | v3/v2 | Read flat v1/v2 and flat v1. Shared term codecs |
| Script release manifest | v6 | Read flat v1 and Envelope v2–v5; normalize current browser-revalidate/one-day-edge policy. v6 optional consent-loaded Sentry is not invented for old manifests. Scripts manifest codec |
| Public applause registry | v2 | Read flat v1; permanent identity owner unchanged |
| Wiki Dataset pointer, catalog, manifest and entry document | each initial v1, unreleased | KV resources are re-projected from PostgreSQL and Git, so a KV shape change republishes and old readers last only while a deployed Wiki or the retention window reaches old bytes. The entry document is also the `workshop_wiki_entry_revisions.document` column, which is permanent history: retain its readers once Production holds a row. Named Dataset resources (`wiki:resource:*`) and search artifacts keep their own lineages listed above; once Wiki reads them from KV, their current-only readers must also cover what the retention window reaches. `content/wiki-dataset`. [Design](./wiki-datasets-and-workshop-publishing.md) |
| Wiki publication Workflow input | initial v1, unreleased | The task of one run: `publish` with the origin that requested it, `retain`, or `takedown` with the package and entry. Queued instances keep it across a deployment; no Production instance has been created, so the origin and the takedown task were added in place. An input this version cannot read fails its run without a step. `wiki-authoring/publication` |
| Wiki catalog pointer binding messages | initial v1, unreleased | The advance request and its result between Workshop's publication Workflow and the Wiki's `WikiCatalogPointerBinding`, two independently deployed Workers; `read` answers the Wiki Dataset pointer Envelope. A lineage of its own, apart from the Dataset schema. Deploy the Wiki side first: a Workshop that calls before the entrypoint exists fails its step and retries, losing nothing. `content/wiki-dataset` |
| Wiki catalog pointer Durable Object state | initial v1, unreleased | The pointer, pending and settling refreshes and the retry count, stored by the Wiki's `WikiCatalogPointer` across deployments. State this version cannot decode is replaced from the `wiki:current` copy with a full refresh, which loses no publication. The refresh target it holds is also the body of the Wiki's internal page-refresh request, sent within one Worker version. Wiki `platform/providers/cloudflare/catalog-pointer` |

Portrait v3 stores independent female/special preferences; old male/female/special becomes neither/female-only/special-only. Priority is special > female > default. New `daoyuan_character_gallery_image` v1 stores independent nai/real switches, both default off; invalid/missing/future values return both off.

Term-summary instructions now have an English source and exact Chinese I18N translation; existing generation still explicitly selects the original Chinese bytes. promptVersion remains 2 and no summary regeneration/cache invalidation occurs. Its runtime prompt SHA-256 remains `5bfa50b06122e477e617aed06243155bebd47f6fbda283efe1b233f1a569379b`. This source-language change does not alter TermSummary wire or generated content identity.

Catalog search manifest binds three independent character/lore/fortune document sets and primary Orama/fallback payloads with hashes. Seven URLs share deployment-local searchRevision; six payloads exclude their own derived revision. Search artifact identity is source version, scope and revision (plus runtime namespace for provider caching); manifest `generatedAt` remains schema-validated metadata and is excluded from revision. A timestamp-only dataset update cannot reject an otherwise verified cached immutable manifest. Agent-knowledge response/cursor resource timestamps retain their existing independent validation. Consumer metadata is deployed atomically with Wiki routes, not RSC/latest discovery. Workshop Registry Search only reuses generic substring provider over its pinned Index; it adds no search lineage.

Orama persistence format 2 disables unused property-sort indexes. Queries retain the same tokenizer, match tiers, BM25 scores, and application ranking; only native persistence configuration and its fingerprint change. Rebuild snapshots, manifests, and revision metadata together under the existing deployment-local closure. Freshness validation compares actual payload bytes and hashes, including the disabled-sorter representation; it never normalizes native index fields.

### Workshop persistence, publication, Registry, and HTTP

Workshop admission rejections now return the existing v1 mutation-error envelope (`data.code/message`) instead of an empty API body, preserving HTTP 401/403/503 semantics and status-based clients. No rejection body is persisted or replayed. Document rewrites carry those actual statuses; current Cloudflare RSC rewrites use 200 transport so the router can render the same sign-in/denied/unavailable views without a hard reload. Both retain no-cache recovery. Production artifact/readiness admission changes are intentional; handler authentication and Preview admission remain intact. See the [access policy](./workshop-production-access-gate.md).

Database preflight/catalog CLI observations now emit v2 reports with nullable Neon project metadata, the observed role, and a verified non-secret connection target. V1 reports remain historical operator files; repository operations consume newly queried observations, with no persisted-report decoder or path that reloads archived reports into a current operation. The separate durable rebaseline control schema is unchanged. No historical observation is rewritten or used as current target proof. See the [PostgreSQL migration operating contract](./workshop-postgres-supabase-migration-spec.md).

| Boundary | Writer | Historical policy and owner |
| --- | --- | --- |
| Signed `.dymod` | strict signed root v4: the v3 payload (tagged with `contentVersion`, entries as EC references, `script` at `scripts/<entryId>.json`) whose Blob URLs name package-shared V2 image pathnames; down-level v3, or v2 when the release is EC 1, only for a release without images ([§2.4](#24-entry-content-tag-and-down-level-emission)) | Read v1–v4; retain original verified wire/signature, verify archive closure before normalizing. Closure binds the layout to the signed version: v1–v3 Blob URLs are release-keyed V1 pathnames of the manifest's version, v4 URLs are V2 pathnames of the package. v1/v2 imply EC 1 and never admit scripts. `dymod/domain/codec`, shared transport verifier |
| Authoring Draft | Envelope v4: Regex/script entries are resource references (`name`, `enabled`, Regex `localId`, `draft_private`/`inherited_release` source) | Read v1–v4 after original base canonical hash/length; v1 gains empty preset collection and v1/v2 gain empty `scriptOrder`; v1/v2 never admit scripts. A v1–v3 Draft holding inline Regex/script bodies fails closed (`LegacyInlineEntryContentError`) until the maintenance backfill converts it to v4; the legacy v3 reader remains for that backfill. content/domain/draft and draft-storage. [Regex/script assets](../compose/spec/workshop-regex-script-assets.md) |
| Draft slices | v4 (entry values hold Regex/script references) | Read v1–v4, verify slice hash/length/revision; v1–v3 inline Regex/script entry values fail closed until backfilled. v1 forbids opening_presets address; ordering values parse with their wire version. The newest persisted base/slice version selects the historical aggregate identity; the current v3 identity is also accepted because a current writer seals v3 over older rows. Full Draft final validation |
| Authoring read projections | no new storage shape | Read known base/slice v1/v2/v3 in read-only transaction; script entries project their name and `scriptOrder` position; validate selected fields and relevant complete slices, tombstone never falls back. Lists read identity/name/order/length without unseen-body or aggregate hashing. Full materialization/submission/diff/review/artifact keeps full checks. [Selective reads](../compose/spec/workshop-hot-path-performance.md#dashboard-and-section-selective-reads) |
| Authoring entry HTTP | entry list v2, entry read v3, entry commands v3, entry source read v1, Draft diff v2 | Entry commands v3 replace Regex/script body edits with the metadata command (`PATCH …/entries/:id/metadata`); creation and replacement go through the asset entry-content upload. v1/v2/v3 create, import or update commands that carry a Regex/script body are rejected with `ENTRY_CONTENT_RESOURCE_REQUIRED`, never silently ignored. Entry read v3 returns reference metadata and resource facts; the readonly source read v1 (`GET …/entries/:id/source`) materializes one entry. The strict entry-kind unions gained `script`, so each moved to v2 earlier. Entry list/read responses accept only their current v2/v3 envelopes, and Draft diff reads accept only v2; old pages refresh, and the editor has no inline-resource view for old server responses. Historical Draft/base/slice decoding remains at storage. V1 commands keep their meaning and cannot carry scripts or `scriptOrder`; an absent `scriptOrder` in a v1 reorder leaves scripts unchanged. `editor/authoring/domain`, `editor/domain/entry-mutations` |
| Validation Report UI metadata | immutable terminal ValidationRun v1 | SQL projection validates owning fields, source version/run/snapshot/Submission/count/gate/failure lineage. No second report or findings-body claim; canSubmit is UI only. Execution/submission/replay keeps full hash/schema |
| ValidationSnapshot | v4 with Draft v4 and trusted catalog v2 | Read v1–v4, verify original identity then normalize nested Draft and catalog. A backfilled v1–v3 row keeps its version, hash and length and holds legacy entry-content markers: narrow readers read the markers as references; validation execution reconstructs the original value and checks its recorded identity first; catalog v1 never contains scripts. Shipped v1/v2 envelopes reject catalog v2 and scripts. `domain/submission/validation-snapshot`, `domain/resolution/contracts` |
| SubmissionContent | v4 (Regex/script references) | Read v1–v4; v1 gets empty presets and v1/v2 empty `scriptOrder` after historical validation. Never overwrite immutable content/hash: a backfilled v1–v3 candidate holds markers in place of moved bodies; Script Review and compilation reconstruct and verify the recorded identity, narrow readers use the marker metadata |
| ReleaseAuthoringSnapshot | v4 (inherited Regex/script references bound to the snapshot's release) | Read v1–v4 through SubmissionContent codec; preserve original publication/diff lineage. Backfilled v1–v3 rows hold markers that read as `inherited_release` references of their own release. Every narrow identity check of a frozen record (validation inherited sources, next-version Drafts, review baselines, Registry ReleaseDocument projection, publication planning) goes through `frozenRecordIdentityMatches`/`frozenRecordHashMatches`; only readers that consume bodies reconstruct with `verifyLegacyEntryContentRecord` |
| BuildPlan/compiler profile | Plan v4, `workshop-dymod-content-v4` profile v4, ZIP profile v1/v2 | The frozen profile decides where a publication's images are published and signed: profile v4 at package-shared V2 pathnames, profiles v1–v3 at release-keyed V1 pathnames, also when such a plan is built after the writer deploys. Plan v3 froze the archive writer profile for approvals (v1, then v2 from the script capacity writer step); archive profile limits are literals, never the live capacity; read Plan/profile v1–v4 with original verified identity; profile v1 produced both Manifest v1/v2, so profile alone cannot choose replay; profiles v2/v3 produce Manifest v2/v3 and profile v4 Manifest v2/v3/v4. Shipped Plan v1/v2 envelopes reject profile v3 and Plan v3 rejects profile v4 |
| PublicationBuild | Envelope v5 | Read v1–v5 and original nested Plan v1–v4/Manifest v1–v4; shipped Build v4 rejects Plan v4 and Manifest v4, and Manifest v4 requires a profile v4 plan; preserve sealed identity, signature and inventory |
| PackageRelease | Envelope v6 (admits Build v5) | Read v1–v6 without rewriting nested Build/AuthoringSnapshot; each asset pathname is the layout of its plan's profile; historical preset comparison treats missing collection as empty. Shipped v5 rejects Build v5 |
| Publication object ledger and cleanup items | relational rows, no Envelope | An image row names its own V1 or V2 pathname; `20261113105704_contract_shared_release_image_keys` relaxes the pathname check and keeps destination uniqueness for release-scoped keys only, so publications of one package may reference one package-shared image. Shipped rows are unchanged |
| Asset entry-content HTTP | independent v1 begin/attach commands and responses, raw native JSON upload | New lineage; only the entry-content routes emit its error codes. The stored resource is the frozen tagged Draft entry `{ contentVersion, type, content }`; no entry-content schema changes meaning. [Regex/script assets](../compose/spec/workshop-regex-script-assets.md) |
| Submission queue summary | v1 | Initial old-row NULL→deterministic v1 is explicit one-time backfill; source hash/lineage unchanged; future versions require codec |
| CardManifest administration response | shipped v1 | Retain v1; administration/domain/contracts |
| Signed RegistrySnapshot descriptor | strict signed v1 | Raw canonical/signature/freshness owner stays shared; Workshop composes trust root and publication. Future versions verify old identity first |
| Registry Index | strict canonical v6: compact v5 shape (per-release `contentVersion`, omitted when 1, and `<kind>Entries` counts of that version, omitted when zero) plus `thumbnail.pathnameVersion: 2` on a package-shared thumbnail, omitted for a release-keyed one; down-level compact v5, or v4 while every available release is EC 1, while every thumbnail is release-keyed ([§2.4](#24-entry-content-tag-and-down-level-emission)) | Compact v4/v5 carry no thumbnail pathname and their readers rebuild the release-keyed one, so they cannot represent a package-shared thumbnail. Read v1–v6 after original hash/length/canonical identity; v1 openingDirectory is null and older releases are EC 1 with zero counts for later kinds. A v5 reader isolates a release whose tag it does not know instead of failing the Index. Descriptor/history/old plans/pages/independent Scripts require old readers; Scripts runtimes before script support keep verifying v4 until the first script-bearing publication. [Index v4](./workshop-registry-index-v4.md) |
| OpeningDirectory/protected HTTP | v1; 8 MiB canonical cap | Immutable content-addressed locator, Index/history/independent creator mean not current-only. Every API read checks descriptor freshness and closure; old null locator yields incompatible |
| OpeningDirectory bridge/HTTP error | independent v1 lineages | Exact origin/source/nonce/requestId; finite error codes, no invalid/future input enters Draft; cached iframe/old Regex remain reachable |
| Registry metadata Queue wake-up | shipped v1 | Correlation/reconciliation/continuation only; ledger owns durable FIFO/failure. Retain still-deliverable queued v1 |
| Registry consumer-cache refresh header | optional GET `X-DaoYuan-Registry-Cache-Refresh` Envelope v1 | Missing header retains full mutable-Registry refresh; old receivers ignore the additive header and use their existing full refresh. New receivers reject malformed/unknown explicit versions with 400 through the existing retry boundary. Header identifies persisted requests or publication/attempt identity; their stored source and Workflow/Queue lineages remain unchanged. [Scope contract](./workshop-cache-invalidation.md#refresh-failure-and-mixed-version-behavior) |
| ReleaseDocument | strict v4 for Manifest v4 builds: the v3 document (tagged with `contentVersion`, EC published forms, restated `defaultEnabled`) whose asset pathnames are package-shared V2; v3 for Manifest v3 builds and down-level v2 for EC 1 releases, both with release-keyed V1 pathnames | Read v1–v4 after raw hash/length; each version admits only its own pathname layout, and the Index crosscheck binds a V2 pathname to the package and content and a V1 pathname also to the release version. v1/v2 imply EC 1, v1 gets empty presets/order and orderings normalize to the current keys before Index crosscheck; the model keeps its signed tag and whether its images are release-keyed (`schemaVersion` 3 for v1–v3) or package-shared (4). Sealed v1–v3 builds replay their original projection |
| CardManifest | strict v1 with optional entry-content tag (absent means EC 1; EC 2 admits source-backed scripts) | Retain exact historical core versions/hashes; catalogVersion is series note, not exact identity. 5.4.0 and 5.4.2 both map to v54 through registration |
| RegistryPublicationSource | v5: v4 (script counts) whose package projections are the Index v6 model, so a release thumbnail may be package-shared | Read v1–v5 after original database source hash; shipped v4 rejects a package-shared thumbnail and reads unchanged as v5; old counts gain zero presets and scripts, old avatar stays null. Idempotent preparation and maintenance retry compare decoded source facts plus the original request lineage/timestamp, so a newer envelope version alone cannot make a pending or failed request diverge. Frozen sourceEnvelope/sourceHash are never overwritten; sealed publication keeps using that original identity. |
| Exact release/package detail/release entries HTTP | current-only v3 | Current server projections include `contentVersion`, preset/script counts, and script entries ordered after Regex. Readers reject older HTTP shapes and require refresh; persisted Registry publication sources, signed Index/ReleaseDocument, and independent client protocols retain their own historical readers. |
| Other Registry/page projections | each shipped v1 | Retain package list/history/relations/README/assets/directory/publisher and consumer projections. Consumer package/exact-release counts gained an optional `script` count read as 0 when absent, like `openingPresets`: producers before it rejected script releases |
| Browser ReleaseDocument presentation | no Envelope; owning Zod schemas validate preset summaries/detail branch | Same-build page-memory UI, no HTTP/Worker/RSC/store; no writer or reader has serialized it since the shipped baseline `e69328810bc0`, so the former test-only v1 codecs are removed. Old page keeps its own modules. Script entries are listed after Regex and detailed as inert source text. Underlying RD v1/v2 lifecycle remains independent; explicit collection disambiguates overlapping IDs |
| Authoring/moderation/governance/audit | each shipped v1 | HTTP/durable audit/database/rolling deployment require readers; owning authoring/moderation modules |
| Authoring Dashboard HTTP | paged v1 at `/workshop/api/authoring/dashboard/packages` | The former full-list endpoint is removed. Already-open older Dashboard pages must refresh after the switch; no compatibility window is maintained for this read. |
| Opening-presets authoring | GET/save result v1; independent PUT/command v2 | Full presets/order/expectedRevision. Existing section mutation merges against current Draft preserving presets; v1 PUT rejects; CAS emits DRAFT_REVISION_CONFLICT |
| Review decision response | v2 with role-only reviewer identity | Read shipped frozen v1 and current v2; discard historical display labels after validating their role binding. UI derives English/Chinese labels from the role. Database decisions stay unchanged; the v1 request command gained only the optional opaque `analysisViewToken` (an earlier server strips it, an earlier page omits it), which Script Review's decision record reads |
| Review detail | current-only v4 with script-capable bundled sections | Read current detail responses, including required summary, tags, relations and role-only decision identity. Older HTTP shapes require refresh; stored Submission and decision history retain their owning decoders. |
| Review sections | current-only v3 | Read current section responses with explicit entry metadata and tagged entry-content previews, including scripts. Older HTTP shapes require refresh. Queue and request commands are unchanged. |
| Review diff and raw entry | current-only v2 each | Bounded diff and raw entry responses keep their entry-content tags, including script kinds at EC 2; obsolete outer v1 responses require refresh. The full content diff stays a per-request server value. |
| Other review/validation/publication | each shipped v1 | WorkItem remains draft/awaiting_review/rejected/approved/published; review action approve/reject; Report v1 uses rulesetVersion. Does not override separately registered changed lineages |
| Asset image protocol | shipped v1 | Three-minute same-origin bounded source admission; plan-owned canonical allocation and short ready owner. No Raw/grant/callback historical development formats |
| Other publication persistence | archive context/failure v1; publish/failure-record result v2 | Read old publish/failure-record v1 to resume old Workflow. Cleanup batches and items are relational rows; the unused cleanup envelopes had no writer or replay reader. Cleanup row decoding keeps the original object identity checks, including the optional `blurDataURL` for images |
| Deployment artifact | current-only v1 provider/target/config SHA-256 | Entire isolated dist/.vercel artifact generated/consumed in same execution; never published or referenced by runtime; mismatch rejects, next build safely regenerates |
| Private download capability | v1 | Shipped initial Cloudflare response; future versions reject. [Private artifact delivery](./workshop-v2-patch-1-private-artifact-delivery.md) |
| Local file card input | third-party bounded JSON, no writer/Envelope | Zod projection, exact marker/Index/RD closure; stays browser-local |
| Resolver request/response | shipped v1 | Exact coreVersion plus install roots/activation/replacement/candidate/pin/exclusion; selected closure/order response. Preserve reachable page/Worker v1; never infer version from name |
| Local Preview Worker | current-only v4 | Dedicated Worker, decoder, and in-memory projection share one build/session; exact hashed asset references, cross-build navigation reload, and disposal close the lifecycle. Reject v1–v3/future messages; recreate the session. v4 carries a failure's `exception` as bounded name/message/stack text with up to five causes instead of a cloned Error, whose class name every browser and whose cause WebKit drops. The overlay's `tavern-apply-evidence` diagnostic detail is a same-closure addition to this current-only projection. [Lifecycle proof](./workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Local Preview selected-detail channel | current-only v3 | Selected node labels and notices carry locale-neutral facts. Uses the same dedicated Worker, private session listener, and build/session closure as the main Preview channel, with no independent consumer or persisted replay. v3 adds the Worker record's optional `failureId` and the bounded exception text. Reject v1/v2/future messages; recreate the session. [Lifecycle proof](./workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Apply/resolver Worker | Apply current-only request v1, reply v3; resolver v2 | Apply replies share the main Preview channel's build/session closure; old pages retain their complete old reader/Worker closure. Reply v3 carries the optional exception as bounded text outside the Tavern apply plan and the Worker record's optional `failureId`, plus optional plan-invalid `subject`, bounded `evidence` (inventory evidence names entry-kind differences) and `evidenceOmission` (kind, issue count and schema paths of evidence that failed its schema, never its values) fields, because structured clone drops an Error's own fields; reject v1/v2/future replies and recreate the session. No exception enters Tavern wire, storage or exports. The nested resolver Worker is created by the preview Worker from the same build; v2 carries the solver failure's exception as bounded text and rejects v1. [Lifecycle proof](./workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Script Review Sandbox runner | current-only job v1 and result v1 | Each job is one standard-input and standard-output exchange between the Workshop Sandbox Durable Object and a runner process inside one stage run; nothing is persisted, cached or replayed. `wrangler deploy` builds the image with the Worker and each Worker version starts containers from its own image, but a retried step can reach a container an earlier version started, so this is not an atomic switch: the runner answers a job of another version with `job_rejected` in its own version, and the stage throws on any result that is not its current version or that rejects the job, so the core retries the step and then records the stage as failed. Spans are named start/end positions. The runner cannot import the codec, so it reads the job without type assertions and writes against the exported Envelope type; its test decodes the spawned runner's literal output with the Worker codec. `script-review/workflow/sandbox` |
| Script Review classifier | no Envelope: third-party OpenAI Decisions request and answer through AI Gateway | A boundary input ([§1](#1-boundary-inputs)), not a lineage this repository versions: the classification stage and Agent excerpt tool share the evidence projection, request policy and answer decoder (user text parts and predicate questions, as AI Gateway accepts them), requiring the recorded model and exactly one probability per question; a malformed answer throws for a stage retry or tool failure. The classify step returns derived per-script probabilities in its unchanged output shape, which report v1 records; the Agent's tool answers remain in its turn and review, never report scores. Current `script-review-risk-v2` adds authored metadata, derived excerpts and tool coverage and changes the predicates; replayed v1 scores retain their original set ID. Agent hints attach current predicate definitions and input coverage only to that same set, never reinterpret historical scores. `script-review/workflow/classifier` |
| Script Review Agent classifier input | initial unversioned JSON: attempt-scoped workspace files | `scriptReviewAgentClassifierFiles` writes `evidence/classifier-input/<entryId>.json` during workspace preparation when classification is delegated. The Agent tool reads the immutable review-workspace copy and decodes its `context` text parts with Zod; the note, question-set ID and question definitions are for the Agent to inspect, while the classifier owns the actual request framing and questions. Sandbox copies cannot change the tool's input. Missing input refuses classification without a call; malformed JSON or context fails the tool before billing. These files live in the Agent's durable workspace until preparation replaces them or settlement destroys it, so they can survive a Worker deployment: retain the initial context reader for still-running attempts; a future breaking shape needs versioning and a reader for these reachable bytes, not a current-only assumption based on attempt scope. `script-review/workflow/agent-classifier` |
| Script Review Agent settings rows | no Envelope: operator-edited SQLite rows | The singleton `WorkshopScriptReviewSettings` object's `providers` and `agent` tables are edited by operators directly in the Cloudflare dashboard, so they are a boundary input ([§1](#1-boundary-inputs)): Workshop returns the selected columns as stored and Script Review decodes them with its owning Zod schema on every read, naming invalid columns without their values. Tables are created if absent and only ever gain nullable or defaulted columns; a reader selects named columns, so an earlier Worker version keeps reading them. `sdk_revision` is nullable but required by the decoder, so an `agent` row stored before it existed reads as invalid (`agent.sdk_revision`) and the stage fails retryably until an operator sets it. `script-review/domain/agent-settings` |
| Script Review Agent snapshot and answer | no Envelope: attempt-scoped Workflow step data and model output | The `snapshot agent settings` step output (decoded settings, model identity and reference revisions, never key values) and the settings the Agent stores for its review turn live only for one attempt and are written and read by the same run's code. The review turn's structured answer is model output and a boundary input: Think validates it with the per-run Zod schema the stage builds, the Workflow resolves every cited location in the verified text, and only the derived comments, snippets and overall review reach report v1. A schema change applies to new attempts; a replayed run reuses its recorded step results. `script-review/workflow/agent-stage` A run that recorded its snapshot before `sdkRevision` existed fails its prepare step, and an administrator retries it as a new attempt. Report v1's `references` revisions are opaque labels: `project-documents` was a 64-hex content digest and is now the 40-hex SDK commit, which fixes the same instructions and documents; `tavern-helper` stays a commit. |
| Script Review report panel input | no Envelope: client component props | The panel takes the attempt's ID, status and failure, the report as `none`, `unavailable` or decoded report v1, and optional script names as props, and derives its view in memory; it writes, caches and replays nothing, and adds no lineage beside report v1 and the attempt failure, which keep their own codecs. The review page delivers it over HTTP as the Script Review analysis view below. `script-review/domain/report-view` |
| Script Review Agent settings administration view | current-only v2 | The read-only `GET /workshop/api/admin/script-review/agent-settings` response: decoded settings with a `keyConfigured` flag and required `sdkRevision`, `unconfigured`, or the invalid columns. This no-store read projects current settings; it does not decode archived HTTP views or retain the earlier missing-revision shape. It never carries a key value. `script-review/domain/agent-settings` |
| Script Review SDK publication manifest | initial single-version v1 | `MANIFEST.json` of one published review SDK commit under `script-review/references/<commit>/` in the private bucket, written last by the publishing command so it marks a complete publication: the commit, the SDK `contract`, the pinned Tavern Helper version, the network allowlist and the trusted file paths. A manifest that is unreadable, of another commit or of another contract leaves the Agent stage unavailable; it is never reinterpreted. This replaces the Tavern Helper snapshot manifest at `script-review/references/<revision>/tavern-helper/MANIFEST.json`, whose reader was removed on 2026-10-30: no supported reader reaches that key, since the current reader asks only for `<commit>/MANIFEST.json`, and those objects stay in the bucket without expiry, so rolling a Worker back finds them intact. `script-review/domain/references` |
| Script Review analysis view | initial single-version v1 | The `GET /workshop/api/review/submissions/:submissionId/script-review` response, read by the review page's polling client: `not_applicable`, `unavailable`, or the latest attempt with its report (`none`, `unavailable` or report v1 data, which keeps its own codec), script names, the decision record, a retry offer and the view token. It carries no profile ID or report storage descriptor. Cached pages and rolling deployments decode it with the codec; a later change is a new version. `script-review/domain/analysis-view` |
| Script Review view token | v1 digest, versioned by its `script_review_view_v1_` prefix | A SHA-256 digest over a domain separator, the submission ID and the view shown (no attempt, unavailable, or attempt ID, status and report delivery). Pages hold it only while shown and send it with a decision, which matches it against the recorded history of the submission at once; nothing stores the token. Another digest definition needs a new prefix, and a decision server must keep matching every prefix a cached page can still send. `script-review/server/view-token` |
| Script Review retry command and response | initial single-version v1 | `POST …/script-review/attempts`: client request ID (the new attempt's ID), the failed attempt seen and canonical skipped tool stages; the response names the attempt, whether it is new and its stages. Errors use the Workshop transport codes plus `SCRIPT_REVIEW_NOT_FOUND`, `SCRIPT_REVIEW_RETRY_CONFLICT` and `SCRIPT_REVIEW_DATA_INTEGRITY_FAILED` in a single-version v1 error Envelope. `script-review/domain/transport` |
| Script Review decision record and attempt initiation | no Envelope: immutable database rows | `workshop_script_review_decision_evidence` holds one insert-only row per decision (view shown and latest attempt at the decision as typed columns) and `workshop_script_review_attempts` gained the initiating administrator and skipped tool stages of retries, both added by an expand migration; earlier retry rows keep both null and read as no skipped stages, and decisions before the record have no row. Script Review decodes rows with its owning Zod schemas; the analysis view carries the record as `scriptReviewDecisionRecordSchemaV1`. A Workflow run replaying a start step recorded before the columns existed reads no skipped stages, which matches those attempts. `script-review/domain/decision-evidence` |
| Script Review report cleanup message | initial single-version v1 | The `script_review_report_cleanup` cleanup outbox payload and Queue message: `{ outboxId, packageRecordId }` for one deleted unpublished package, decoded by `scriptReviewReportCleanupMessageCodec` beside the other cleanup lanes' codecs, with frozen v1 bytes pinned in its test. A redelivered or resent message carries the same bytes; a future version needs a reader for queued v1 messages until their 14-day retention and every pending outbox row have passed. |
| Script Review report cleanup ledger | no Envelope: guarded database rows | `workshop_script_review_report_cleanups` holds one row per report object an unpublished package's deletion handed off, with typed columns copied from the report descriptors of the attempt rows that deletion locks. Its guard admits only `pending` rows, allows only `pending` to `deleted` or `blocked` and keeps identities and settled rows unchanged; rows are never deleted. Columns change only through forward migrations. |
| LocalSnapshotProvider target | proposed v1, not implemented | Records target boundary only; not proof of runtime assembly |

Review detail optional `initialSections` is emitted only when the page explicitly queries it, reuses section pagination, and is not persisted. Metadata refreshes omit it and use existing section reads. Unsupported queries surface their errors without retrying a legacy URL. See [HTTP lifecycle](../compose/spec/workshop-hot-path-performance.md#review-http-lifecycle-and-compatibility).

### Tavern and opening durable values

| Boundary | Writer | Reader/lifecycle policy |
| --- | --- | --- |
| Frame commands/source-target apply plan | Envelope v2 (plan v2), down-level v1 ([§2.4](#24-entry-content-tag-and-down-level-emission)) | Strict plan, signed evidence, current attempt identity. Plan v2 packages carry their release's `contentVersion` (checked by Rules against the verified ReleaseDocument tag) and entry kinds of that version. The same v2 also admits a Workshop character-pool member that keeps its implementation while its superseded generated body becomes the current reviewed form of the same slot and core version (no other field changes). Shipped v1 requires every Card Regex content change to switch the implementation. Frame v1 is emitted exactly when every package is EC 1 and nothing is upgraded in place; other plans use v2. An earlier Scripts host rejects v2 before preparing it and the page reports an incompatible controller; reloading Tavern loads current Scripts. Scripts reads v1/v2. Frame v2 also carries `inspect-installations`, `prepare-maintenance` and `apply-maintenance`, which v1 cannot hold; a page sends them only when host v9 ready announces `installationMaintenance`. The Preview-only split between script-capable v2 and upgrade-capable v3 is folded into one Production increment; it has no intermediate reader or down-level writer. Deploy the Workshop reader before releasing Scripts, and verify the Scripts release before resuming approvals and applying upgrades. |
| Tavern connection discovery | independent initial Envelope v1 | Portless `request-connection` carries only frame source/type; exact active iframe/source/origin validation, no persistence or business authority. Workshop sends once after listening; new Scripts retains a stable offer, old Scripts ignores the request, and new Scripts preserves unsolicited discovery for old pages. Cached pages and independent CDN releases require retaining this reader once shipped; business host/frame lineages are unchanged |
| Host messages | Envelope v9 | Read v1–v9; v6 diagnostic reason/status/stage expansion cannot be inserted into strict v5, and v7 concrete materialization/readback/session reasons, readback-slot fields and optional public packageId/entryId cannot be inserted into strict v6. v8 adds a required, nullable failure `evidence` (Ledger, write completion, final verification, failed host read); v1–v7 failures decode with `evidence: null` (unavailable), while a v8 writer always sends an object, possibly empty. v9 adds the `character-scripts` field, write target and readback slot, seven script failure reasons and `character-regexes-unsynchronized`, none of which strict v8 can hold; unshipped v9 also folds in installation maintenance: optional ready `installationMaintenance` (absent from v1–v8 reads as unsupported; their strict ready shape is unchanged), `installations`, `maintenance-prepared` and the `maintenance-result` mutation terminal, the `installation-maintenance` stage with `inspection`/`repair-selection`/`repair-target` fields and `inspection-expired`/`repair-unsupported`/`repair-postcondition` reasons, the `worldbook-deletion` write target and the `installations` readback slot; that last reason joined v9 while Preview and Production Scripts were still `401dbaa`, before any Scripts release carried v9. Workshop reader first, Scripts release second; a page still on v1–v8 fails the connection on v9 until reloaded. Rollback retains v9 |
| Host snapshot | Envelope v6 | Read raw v1 and Envelope v2–v6; preserve original canonical identity, normalize old Worldbook defaults without inventing evidence. v6 (data V4) adds captured top-level Tavern Helper scripts, Ledger script identities, `characterScripts`/`scriptExecution` coverage, the character script switch, and `unusableItems`: every stored item of a covered collection (`primaryWorldbook`, `characterRegexes`, `globalRegexes`, `presetRegexes`) that a capture could not represent, by 1-based host `position`, `id`, `name` and `enabled`, never its body. A coverage key is true only when the snapshot accounts for every stored item of that collection, as content or as an unusable item; every reader of a stored Regex switch, from Tavern or a card file, reads `disabled` by truthiness as SillyTavern does. v1–v5 decode with no scripts, no unusable items and both script coverages false (unknown, not empty). **Evolution:** observed content, coverage keys, environment facts and any changed meaning need a new version. Two extension points do not: notice codes (`diagnostics`) are open, and notices and unusable-item locators keep fields a reader does not know. A reader withholds a clean verdict for a notice it does not know and ignores fields it does not know; a code or field, once defined, keeps its meaning, and host write safety never depends on a reader understanding a notice. The final v6 shape shipped in Production Scripts `20261105134126-44b3c81`; retain its reader and canonical bytes. Earlier Preview-only shapes have no readers. 160 MiB/16,384 observation capacity, unusable items included, does not expand write quotas. The snapshot byte ceiling is its own read limit, not the artifact aggregate; the current observation ceiling is part of shipped v6. Prepare and fresh preflight measure the complete required target before any write |
| Package Installation Ledger | v3, down-level v2 while the inventory has no script ([§2.4](#24-entry-content-tag-and-down-level-emission)) | Read shipped v1/v2/v3; v3 inventories may record `{ kind: 'script', scriptId }`, the only ownership evidence for a native script. No writes on read, next explicit apply migrates in-place; old Scripts rejects v3, so a Scripts rollback leaves script installations frozen and scriptless installations working |
| CardComponent selection sidecar | independent strict v1 | Same ledger transaction installationId/revision/planHash; missing key bootstraps, empty selection valid. Canonical sort/dedupe after bounds/ID validation. Actual switches and current component identity determine reconciliation |
| Entry extra identity | extra.daoyuanWorkshopEntry v1 | Full package/version/artifact hash/entry/kind; absent metadata permits shipped five-part name reader, invalid/future/conflicting metadata never falls back |
| Opening single/collection exports | two independent Envelope v1 | Only shareable configuration; legacy importer reads original unversioned single/array/saved collection/daoyuanCharacterPresets. Invalid/future Envelope never falls back or rewrites legacy keys |
| Opening chat Draft/pending | Envelope v4 at `daoyuan.opening.draft.v1:<encoded avatar>:<encoded chatId>` | Read v1–v4, no write on read. V4 distinguishes single-message recovery from two-message openings; freeze settingEntries, setupText, verified mvu and the generated firstText when available. V1/v2 normalize mvu to null and retain historical initialization; v3 retains its frozen MVU and single-message semantics |
| Historical opening entry ownership | entry.extra.daoyuanOpening shipped v1, no new writer | Read attemptId/avatar/chatId/retainedHash/settingHash solely for old pending recovery; never lock editable body or delete entry by hash |
| Opening book receipt | book.extra.daoyuanOpening independent v1 | attemptId/avatar/chatId proves first save; separate from entry ownership/editable content |
| Opening message completion | initial-message extra.daoyuanOpening independent v2 | Read v1/v2. V2 records single-message or two-message layout; v1 normalizes to single-message. Server readback proves completion and prevents reinitializing or appending to completed openings |
| Opening setup/reply receipts | message.extra.daoyuanOpeningSetup and message.extra.daoyuanOpeningReply, independent v1 lineages | attemptId/worldbookName identifies the exact setup at message 0 and reply at message 1. Creation receipts do not prove native MVU processing or completion |
| User error-report preference | independent browser Envelope v1 | Missing/invalid/future/storage failure means off; consent cannot be inferred across partitions |
| Workshop package favorites | independent browser Envelope v1 (`daoyuan_workshop_package_favorites`) | Package IDs only; Wiki shares the origin but keeps its own key. Malformed or future bytes are preserved, and favoriting stays disabled until they are readable. Writes re-read storage first so other tabs' changes survive; `storage` events refresh open tabs. `registry/domain/favorite-packages` codec, `registry/ui/client/favorites` store |
| Error-report consent bridge | independent connection-bound Envelope v1 | Boolean plus exact window/origin/connection identity, outside business port; revoke on disconnect, old peers ignore, no durable host consent |

Host and snapshot evolution retained the same connection offer identity: window ready, frame handshake, and port ready echo actionId/channelId/sessionNonce and pageOwnedChrome. Theme starts as allowlisted light/dark query and later travels on the same port. Every retry gets fresh attempt/channel/nonce/MessageChannel. Invalid/incompatible/messageerror/deadline failure returns fixed controller-incompatible or local recovery state without raw decoder/host payload.

First package installation/upgrade/downgrade uses restore-signed for every target entry; preserve-current requires same package/release and complete matching captured ledger inventory. Same-release switch changes preserve body unless explicit restoration; stable physical IDs may be reused while signed body/display metadata comes from verified exact transfer. Any restore-signed requires exact artifact, all-preserve can use zero artifact; missing signed display metadata may be supplemented without replacing body. Duplicate/foreign transfers fail.

Source-target apply owns full controlled inventory/component/Card Regex/main-book switch. Target bodies express preserve-current or restore-signed intent; no host body/physical UID/Regex ID leaks into wire. Root evidence alone carries needed signed releases; prepare additionally carries pinned canonical descriptor/Index for independent Scripts verification. Prepare materializes one stable target and locator/hash/readback scope; user confirmation performs fresh full-source CAS. Persist Card Regex, main-book switch, managed book/body/binding/ledger/selection, then first character binding. Any failure after a successful mutation is partial apply. One authoritative final capture must canonically equal full target; terminal retains exact acknowledgment identity.

Snapshot observation accepts bounded actual host values, including historical Regex IDs/substitution modes; nonfinite empty-depth sentinel becomes null at host boundary. Generated targets/managed inventory keep UUID/integer write constraints. Historical Worldbook v1 has no hidden fields; current v2 includes outlet/group/whole-word/case/automation/context/triggers/budget fields. Source v1 normalizes actual historical writer defaults; final target/readback uses full v2. Constant behavior has host priority; incompatible vectorized/filter combinations fail before publication. Current Regex v2 includes substituteRegex. Historical CardManifest v1 hash explicitly projects old observable v1; current PackageRelease compares full v2.

Component selection's known v1 broken/missing hash recovery does not loosen shipped schema: validate other identity/transaction fields, then use reserved `sha256:` plus 64 zeros only in memory for unknown baseline. It cannot authorize identity/selection/license. Reads do not rewrite; successful current proposal writes actual Manifest hash, uninstall-only retains placeholder. Invalid IDs/transactions/future versions never enter recovery. Update Scripts UUID execution/recovery before Workshop multi-target capability; old executor rejects new capability before writes. No storage expiry/cleanup proof exists.

Decision v2 and current detail v4 responses carry only reviewer role; display labels belong to UI I18N. Detail and section reads follow the first-party page refresh policy and retain no older HTTP readers. The decision mutation response keeps its v1 role-label normalization separately; stored decisions and immutable Submission content retain their own decoders. Database role codes and queue/section commands are unchanged; the decision request gained only an optional analysis view token in the same version.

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

`tooling/verification/tests/schema-frozen-fixtures.test.ts` registers production historical codecs and rejects stale ownership entries; actual owning tests prove each historical branch with fixed JSON/object/canonical literals. Arbitrary helper imports or variable names are not evidence. Local resource-measurement and browser-navigation harnesses have explicit same-build exceptions; current-only codecs test rejection and regeneration instead of a speculative history matrix. Generic codec declarations are included in scanning.

Graph/boundary gates reject unverified JSON/storage assertions and unencoded responses, constrain shared schema imports, and must track aliases/assignment with real schemas rather than parse/decode function names. Alias/assignment scanning remains unimplemented. Internal cross-storage routes use owning shared schema/Envelope and reject scheme-relative/backslash/control-character paths.

## 8. Diagnostic and consent lifecycles

Optional X-Workshop-Failure-Id correlates safe server event/local client report without changing status/Envelope/cache/HEAD semantics; historical responses may omit it. Expected input failures keep local evidence, never raw exception/body/credential response.

Safe `workshop.failure` v1 allows optional durationMs (nonnegative phase milliseconds), actionId and field; missing historical values remain absent. Safe logs never return into business state. Sentry groups by stage/field/reason, while random IDs only correlate. Worker diagnostic additions preserve missing historical evidence rather than inventing causes. Raw Error.cause stays local memory; internal cross-bundle errors use finite code/owner schema, not instanceof or exception-text inference. Reporting failure never replaces operation result or mutation authority.

Sentry business fingerprints apply to validated owner failure events; unclassified global browser errors retain SDK grouping. SDK environment comes from the deployment target and agrees with known failure context. Final Workflow step failures are owner-reported before SDK automatic capture can mark the thrown object as already captured. Expected Validation claim-wait errors remain local warnings while execution falls back to settlement; only exhausted settlement promotes them to an owner error. Other nonterminal retries retain their existing warning and recovery semantics.

Editor mutation diagnostics use explicit action labels for saves, structural edits, validation, submission, and failed validation-status reads. Automatic uncertainty checks retain the triggering action's diagnostics. Server phase diagnostics reuse the existing optional `error.phase`, `classification`, `code`, and `durationMs` fields; no new wire version or stored business value is introduced. The producer is the current server boundary, storage is retained operational telemetry, and readers continue accepting historical v1 events without those fields. Missing historical phase/classification facts remain absent rather than being reconstructed from current code.

Phase runners retain the original thrown object and keep its innermost failed phase in memory until the owning failure report. The final server reporter enriches the failure once; forwarding adapters do not repeat that work. Labels and error classifications come from fixed code-owned sets; bounded cause inspection may recognize driver/transport codes but never emits exception text, SQL, parameters, constraint names, schema issue values, URLs, or credentials. Unknown exceptions stay explicitly unclassified. Phase duration measures the owning failed operation, not the whole request: profile preparation includes transaction setup and preparation, while commit timing starts only after the callback succeeds. These diagnostics do not establish rollback, change retry policy, or turn a committed validation/submission into a failure when deferred dispatch fails. Concurrent failures with distinct error objects remain isolated; a reused error object retains its first phase annotation rather than being mutated by later catches.

User-consented browser reporting sends only Error name/text/stack/cause through the final gate, excluding arbitrary object/request/identity fields, attachments and breadcrumbs. Tavern errors are sent directly from their own realm only after current consent; otherwise remain local console. Exception text can contain private content, so localized product settings disclose this. See [consented reporting](../compose/spec/workshop-consented-error-reporting.md) and [actionable feedback](../compose/spec/actionable-error-feedback.md).
