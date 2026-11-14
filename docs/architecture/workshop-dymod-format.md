# Workshop .dymod Format and Publication

Target source boundaries follow the [capability-package specification](./capability-package-boundaries.md): Domain owns format contracts, canonicalization, compilation and archive operations; Rules owns complete content/artifact verification. Editor owns authored content and freezing, Review owns human decisions, Publication owns release execution and its repositories, Registry owns signed Registry publication and repositories, and Assets owns normalization/upload/object lifecycle. The single Database owns schema/migrations and atomic transaction mechanisms. App entrypoints bind credentials/providers and package operations. These are target source owners, not changes to shipped bytes or a claim that all code has moved.

.dymod is one deterministic ZIP-compatible server-built immutable release. It contains exactly one signed manifest, structured Worldbook/Character/Regex JSON and optional README/CSS; image binary is external canonical public WebP. [Schema evolution](./schema-evolution.md) owns shipped root v1/v2, historical replay and independently versioned Draft/Submission/Build/RD/Index lineages.

## Identity and authoring

Public release is packageId+stable x.y.z version, with no prerelease/build metadata. MOD has one immutable pseudonymous publisher owner; DLC publisher is null/admin-managed. Server generates profile ownership, never-reused UUIDv7 packageRecordId namespace, public package/publisher identity, entryId/assetId, object/hash/signature facts. DisplayName/summary are release-versioned; manifest has no timestamps/internal releaseId/Discord nickname/private source/temporary URL.

EntryId is stable logical identity, separate from local UID/Regex ID and component. Author supplies complete structured forms/default switches/ordering/relations/README/CSS and uploaded images; official generated facts cannot be overridden. Worldbook/Character share displayName+worldbook+ordered images. Compile source assetId into exact `{url,theme,tags,comment?}` upstream shape; runtime/RD does not retain a second assetId transform dictionary. Only Character joins random pool.

AssetId matches across releases, with mutable Draft path/blobId changes representing rename/content replacement; every old release path/URL/hash remains immutable. New/changed images use draft_private; sequel unchanged images use exact baseReleaseId inherited_release binding without private copy/quota. Publication rereads verified source and copies canonical identical bytes into new release namespace. README/CSS AST parsers resolve virtual paths against frozen mapping. Deleting Draft asset under CAS atomically clears matching entity/Markdown/CSS references while retaining surrounding text/style; incomplete Draft may save but cannot submit. Frozen submissions/releases do not change.

The effective author ruleset `2026-09-05.v2` requires direct dependency `daoyuan.regex.workshop_character_injection` whenever any Character entry is enabled. Disabled-only Character/ordinary entries do not trigger it; core/legacy pool/transitive dependency/conflicts cannot substitute. Missing dependency yields one dependency-list error blocking submission. This applies to new full author validation; existing reports/submissions/install semantics keep their frozen ruleset lineage.

README may retain ordinary external hyperlinks, but never external images. CSS forbids @import and arbitrary third-party http/https/data:/javascript: resources. Resolve local images using POSIX file-relative semantics and owning Markdown/CSS AST parsers; reject absolute/backslash/query/fragment/package-root escape/dangling paths. Every asset must be referenced by an entity/README/CSS, and compiled image URLs must close over current declared release blobs. Each release permits at most 100 image references and at most 100 MiB canonical bytes deduplicated by blobId.

## Signed manifest and closure

Strict root is schemaVersion/payload/signature. Protected RFC8785 message contains context daoyuan.workshop.dymod, root version, algorithm Ed25519, keyId and full payload; value alone is excluded. Payload contains package/relations/entries/order/files/assets/blobs and v2 opening presets/order. Every nonmanifest ZIP file appears exactly once in files with exact path/hash/length; manifest cannot self-reference. Entries/order/type/path/kind/defaultEnabled are exact and consistent; asset virtual paths/blobId/URLs/full resource closure are unique/canonical and no arbitrary third-party formal image URL is accepted. Each Blob URL is exactly the trusted public origin plus the image's published pathname, whose layout the signed root version fixes: v4 names the package-shared `packages/<packageRecordId>/assets/<sha256>.webp`, v1–v3 the release-keyed `packages/<packageRecordId>/releases/<version>/assets/<sha256>.webp`. A v4 payload without images is also valid v3 (or v2 for entry-content 1) and is signed as that lowest version.

Relations are resolver-node→SemVer range; runtime package closure connects to core, except current preset-only release semantics permit empty runtime/dependencies. Such data-only versions are never runtime resolver/install candidates or valid runtime dependency targets; direct install rejects, while mixed releases install runtime alone. Worldbook+Character, Regex and styles each have exact duplicate-free independent order. No runtime byte/Registry locator/private pathname/Store identity leaks into manifest.

## ZIP profile and limits

`@daoyuan/domain/dymod/archive-profile` owns the browser-safe raw ZIP profile
parser and its error contract, shared by Domain archive operations and Rules
transport verification. The server-only archive entry retains container I/O;
Rules retains bounded extraction/CRC/content verification and maps profile failures
to its existing opaque artifacts-stage error. One parser and the versioned build
profile define the accepted metadata without changing shipped bytes or errors.

Use one deterministic STORE profile: canonical NFC POSIX paths, stable ordering, fixed metadata/platform/time flags, no duplicate/overlapping/symlink/directory/extra control file/exotic encoding/encryption/data-descriptor/profile alternative. The versioned owning archive profile is the single writer/reader authority rather than library defaults. Physical order is manifest.json first, then payload.files by unsigned UTF-8 byte order. Use local DOS 1980-01-01 00:00:00, constructed with new Date(1980,0,1,0,0,0,0); no UTC conversion/mtime/build time/extended or NTFS timestamp. Version-needed is 10, made-by 0x0314 (Unix 2.0), regular Unix mode 0100644, external attributes 0100644 << 16, internal attributes 0. Filename round-trips fatal UTF-8/NFC with UTF-8 flag; entry/archive comments empty. Reject ZIP64, extra fields, encryption/split disks/symlinks/nonregular files, prepended bytes and post-EOCD appended bytes. Local/central/data path/method/flags/CRC/sizes/offset must agree with no overlapping data. STORE compressed/uncompressed sizes equal; both metadata preflight and actual bounded byte counting enforce each/total cap independently. CRC32 never replaces signed SHA-256.

| Limit | Maximum |
| --- | ---: |
| Artifact immutable bytes | 20 MiB |
| ZIP records including manifest | 512 |
| Raw UTF-8 entry path | 240 bytes |
| Manifest | 2 MiB |
| Single Worldbook/Character/Regex/script JSON | 8 MiB |
| README | 2 MiB |
| Single CSS | 512 KiB |
| Actual payload.files bytes total | 16 MiB |
| All extracted bytes including manifest | 18 MiB |

These are archive profile v2, which every reader enforces. Profile v1 shipped 16 MiB / 1 MiB /
8 MiB / 10 MiB and stays frozen in persisted Publication plans and builds. The content compiler
enforces, and new plans freeze, the archive writer profile, which moves from v1 to v2 only after
the Scripts reader is released; see the
[capacity budgets](../compose/spec/workshop-content-capacities.md#script-package-and-installation-budgets).

Pin one immutable artifact, optionally verify expected hash first, and enumerate strict central/local metadata/count/path/profile before body. Manifest raw bytes must exactly equal historical strict JCS output (no BOM/whitespace/reordering). Choose original version, reconstruct original protected message, resolve exact embedded trustDomain/key and canonical Base64URL, verify signature, then bounded CRC/length/hash/body/order/asset/relation closure. Return no partial trusted result. Only then normalize historical data into current model; never verify migrated signature or overwrite artifact. Unknown future versions/exotic/accessor/symbol/custom array/own __proto__/duplicate keys/lone surrogates fail closed.

## Images, publication, and governance

Unified static-lossless-webp-v3 admits JPEG/PNG/static WebP at ≤10 MiB, ≤40 million pixels/8192 side, EXIF-orients full frame and scales≤4096 without upscale, strips metadata, output≤8 MiB with real LQIP. Cloudflare Images/Sharp adapters share contract, not necessarily bytes. No source original/crop/focus/edit parameters are retained.

`@daoyuan/domain/normalized-image` owns the normalized image fields every contract shares: the media type, the edge and byte caps, the placeholder (`blurDataURL`) schema and the rule that a Blob ID names the image's SHA-256. The signed Manifest and ReleaseDocument schemas in `@daoyuan/domain/dymod/contracts`, Registry's ReleaseDocument and thumbnail locators, the frozen validation snapshot and the Workshop Modal image take their fields from it; schemas that shipped without a cap or the Blob ID rule (Mod Content's Manifest v1 blob index, every Manifest version's blobs) keep their accepted sets, and Rules judges the Blob ID there. `@daoyuan/domain/assets` owns the source image limits, the normalization profile, the upload protocol and the normalized image metadata schema built from those fields; `@daoyuan/domain/mod-content/primitives` owns the SHA-256, Blob ID, asset ID and asset path schemas; `@daoyuan/domain/dymod/build-profile` owns the artifact byte bound (`dymodArtifactByteLengthSchema`). The Tavern and Registry artifact identities keep an uncapped byte length: the versioned contracts that embed them (ReleaseDocument, Index, Tavern snapshot, artifact-download capability) shipped without the cap. Workshop handlers, Registry, Publication, Review, Assets, Editor and Validation derive their descriptors from these owners and decode a stored image row once, where persistence reads it. Bytes are re-verified only where they arrive from a storage or image provider, a browser request or, in the Previewer, the Registry.

A partial unique database constraint permits at most one unfinished draft/awaiting_review/approved WorkItem per package. MOD self-review requires current moderator/admin, DLC self-review current admin; immutable submission/decision/audit and full gates remain mandatory. Editor freezes the validated immutable authoring snapshot/resources/relations. Publication plans exact object allocations, invokes Domain compilation/archive construction and Rules verification with the configured signer, rereads exact object bytes and coordinates Registry publication through its owning operation under ledger/fence/pointer CAS. Human approval is distinct from run/lease/retry failure. Sealed Build reuses original signature and hash/length output, without re-signing or parsing retired private seed; unsealed old profile selects version from verified SubmissionContent, not profile alone. [Sealed replay](../compose/spec/workshop-sealed-artifact-replay.md) owns evidence.

Public key registry is strict versioned trustDomain/keyId mapping with Ed25519/raw/base64url canonical 32-byte public values, at most 32 keys. Unknown/empty/cross-domain/duplicate public material fails closed; do not delete historical public keys to fit budget. One active private seed and at most seven retry-only retained seeds are independent from every actual session/lookup-active-or-retained/publisher-HMAC 32-byte material; server composition performs constant-time cross-category non-reuse before signer construction. Rotation freezes existing publication keyId; remove oldest private seed only after all its frozen publications succeed or explicitly terminate, while public key remains permanently. Automatic key revocation is not implemented; compromise is an authorized security incident. No ordinary build/deploy publishes CDN or runs migrations. Published package withdrawal/release yank is recoverable visibility/eligibility control preserving immutable artifact/history/relations, not cascade deletion. Never-released hard deletion hands objects to independent cleanup and competes with finalization.

Verify deterministic bytes/profile, canonical/signature/tamper/hash/full closure/budgets/unknown future, frozen historical fixtures/replay, exact image/AST reference mapping, duplicate IDs/order/relations, current download eligibility, private/public isolation, CAS/lease/retry/idempotency and append-only database lineage.
