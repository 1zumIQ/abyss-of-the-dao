# Frozen Registry Wire v1

Source ownership follows the [capability-package specification](./capability-package-boundaries.md): Domain owns the wire contracts, historical decoders and canonicalization; Rules owns complete trust/closure verification; the target Registry package owns acquisition, session/cache, repositories, publication and presentation. Apps bind configured endpoints and providers. This target allocation does not claim that all current App modules have moved.

This document fixes shipped historical descriptor/Index/ReleaseDocument v1 bytes. Later opening v2, public-avatar v3 and compact-Index v4 changes are registered in [schema evolution](./schema-evolution.md), [avatars](./workshop-registry-discord-avatars.md), and [Index v4](./workshop-registry-index-v4.md). These v1 facts are historical, not claims that current writers still emit all v1 formats; the owning Domain codecs (`packages/domain/src/registry`) remain the executable schema authority.

## Primitives and trust

Trust domain is production|preview. Generation is positive decimal without leading zero, never converted to Number. SHA-256 is 64 lowercase hex without prefix; byteLength is positive safe integer of canonical uncompressed UTF-8. Key/signature is canonical unpadded Base64URL Ed25519; artifacts use application/vnd.daoyuan.dymod+zip, documents application/json, images image/webp.

Locator is lowercase canonical ASCII relative path ≤512 characters: Index `workshop-static/registry/v1/indexes/{sha256}.json`, document `packages/{lowercaseUUIDv7}/releases/{stableSemVer}/release-document.json`, image `packages/{lowercaseUUIDv7}/assets/{sha256}.webp` shared by the package's releases (ReleaseDocument v4, Index v6), or same release `/assets/{sha256}.webp` in earlier versions; a version admits only its own image layout. Reject absolute/scheme/credentials/query/fragment/backslash/empty/dot segments/case/path variants. contentBaseUrl is canonical HTTPS directory ≤2048 chars, trailing slash, no credentials/query/fragment. Private path/Store/URL is never public wire. Historical v1 avatar is strictly null.

Descriptor current.json uses signed strict root v1, createdAt/expiresAt exactly seven days, canonical≤64 KiB, Index≤16 MiB/path hash binding. Protected message context is daoyuan.workshop.registry-snapshot, version/algorithm/keyId and all descriptor payload fields. No public key/JWK/remote registry URL can extend trust. Low-level selected-key/freshness primitive is not acceptance; browser resolves exact domain/key against build-embedded 32-byte public key, then signature, exact `createdAt <= now < expiresAt`, generation and content chain.

## Index and ReleaseDocument

V1 Index contains exact CardManifest data and available/withdrawn package union. Formal+aliases globally unique; aliases use owning unsigned UTF-16 binary comparator, manifests SemVer ascending, packages full-ID binary ascending, releases SemVer descending/unique, reviewed component/entry arrays preserved. Historical dependency must still have satisfiable target; retired/nonmatching conflict naturally ceases without invalidating history.

Available/yanked release retains display/summary/time/count/relation/document/thumbnail/artifact identity, never artifact pathname. MOD publisher matches package identity; DLC null; same publisher summary identical across packages. Withdrawn tombstone contains only packageId/releases/version/hash/relations, no display/publisher/count/document locator/artifact length/MIME.

RD package/version/display/summary/artifact/relations/counts/asset locator must match Index. Worldbook/Character share full worldbook+ordered upstream images, Character alone random-pool. defaultEnabled equals inner worldbook.enabled or inverse Regex.disabled. Each order array is exact no-duplicate permutation of its relevant entries/styles. Asset virtual/physical path unique, blobId derives hash, image URL closes over its own immutable release assets. RD does not self-report its own hash/length; Index binds them.

## Verification and budgets

`@daoyuan/domain/registry/snapshot-limits` is the narrow shared budget owner for
Registry decoding and transport verification. It also owns the ReleaseDocument
byte cap used by `.dymod` transport limits. Consumers import these values
rather than maintaining numeric copies. The Index has one size limit, its 16 MiB
of canonical bytes, which every reader checks before parsing. The earlier counts
of packages, releases, releases per package and CardManifests described the same
growth and are removed; the
[measurements and rollout](../compose/spec/workshop-content-capacities.md#release-and-registry-limits)
say when to split the document.

Domain owns the shared lossless canonical Registry decoder, including strict JSON preflight/domain parse/member-loss/path issues/cap; Rules composes complete verification without per-document copies. Reject nested unknown/exotic/accessor/symbol/custom array/own __proto__/lone surrogate/duplicate key or dropped member. Verify descriptor fatal UTF-8/unique keys/JCS, original signature/freshness/build trust; Index raw cap/length/JCS/SHA then historical schema; RD raw cap/length/JCS/SHA then historical schema and complete Index crosscheck. Only verified original bytes normalize. Never migration-before-signature or rewriting immutable artifacts. Generation/schema/ETag/hash are distinct identities.

Historical yanked/withdrawn count in budgets. Whole generation/check rejects overflow, no truncation, and keeps the current snapshot. 75% watermark is owned alert/profile evidence. Old v1 design recorded a 4 MiB Brotli publication cap; v4 deliberately removed unused compression budget computation, while canonical, relation and preview caps remain. Compression bytes never determine content identity.
