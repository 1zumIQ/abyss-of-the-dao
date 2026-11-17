# Frozen Registry Wire v1

Source ownership follows the [capability-package specification](./capability-package-boundaries.md): Domain owns the wire contracts, historical decoders and canonicalization; Rules owns complete trust/closure verification; the target Registry package owns acquisition, session/cache, repositories, publication and presentation. Apps bind configured endpoints and providers. This target allocation does not modify the frozen examples or claim that all current App modules have moved.

This document fixes shipped historical descriptor/Index/ReleaseDocument v1 bytes. Later opening v2, public-avatar v3 and compact-Index v4 changes are registered in [schema evolution](./schema-evolution.md), [avatars](./workshop-registry-discord-avatars.md), and [Index v4](./workshop-registry-index-v4.md). These examples are historical schema facts, not claims that current writers still emit all v1 formats.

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
rather than maintaining numeric copies; limits and wire formats are unchanged.

Domain owns the shared lossless canonical Registry decoder, including strict JSON preflight/domain parse/member-loss/path issues/cap; Rules composes complete verification without per-document copies. Reject nested unknown/exotic/accessor/symbol/custom array/own __proto__/lone surrogate/duplicate key or dropped member. Verify descriptor fatal UTF-8/unique keys/JCS, original signature/freshness/build trust; Index raw cap/length/JCS/SHA then historical schema; RD raw cap/length/JCS/SHA then historical schema and complete Index crosscheck. Only verified original bytes normalize. Never migration-before-signature or rewriting immutable artifacts. Generation/schema/ETag/hash are distinct identities.

| Boundary | Cap |
| --- | ---: |
| Descriptor canonical bytes | 64 KiB |
| Index canonical bytes | 16 MiB |
| Packages/releases total | 10,000 each |
| Releases/package | 256 |
| Declared dependencies+conflicts | 100,000 |
| CardManifests | 64 |
| RD canonical bytes | 18 MiB |
| Proposed release closure | 768 |
| Verified closure RD bytes | 160 MiB |
| Closure Worldbook+Character+Regex entries | 10,240 |

Historical yanked/withdrawn count in budgets. Whole generation/check rejects overflow, no truncation. 75% watermark is owned alert/profile evidence. Old v1 design recorded a 4 MiB Brotli publication cap; v4 deliberately removed unused compression budget computation, while canonical/count/preview caps remain. Compression bytes never determine content identity.

## Frozen v1 type examples

These preserve exact historical fields for maintenance; owning source codecs remain the executable schema authority.
```ts
type RegistrySnapshotDescriptorWireV1 = {
  schemaVersion: 1;
  trustDomain: "production" | "preview";
  generation: PositiveDecimalString;
  createdAt: IsoUtcDateTime;
  expiresAt: IsoUtcDateTime;
  contentBaseUrl: CanonicalHttpsDirectoryUrl;
  indexPath: RelativePathname;
  indexSha256: Sha256Hex;
  indexByteLength: PositiveSafeInteger;
  signature: {
    algorithm: "Ed25519";
    keyId: WorkshopKeyId;
    value: CanonicalUnpaddedBase64UrlEd25519Signature;
  };
};
```

```ts
type RegistrySnapshotProtectedMessageV1 = {
  context: "daoyuan.workshop.registry-snapshot";
  schemaVersion: 1;
  algorithm: "Ed25519";
  keyId: WorkshopKeyId;
  payload: {
    trustDomain: "production" | "preview";
    generation: PositiveDecimalString;
    createdAt: IsoUtcDateTime;
    expiresAt: IsoUtcDateTime;
    contentBaseUrl: CanonicalHttpsDirectoryUrl;
    indexPath: RelativePathname;
    indexSha256: Sha256Hex;
    indexByteLength: PositiveSafeInteger;
  };
};
```

```ts
type RegistryIndexWireV1 = {
  schemaVersion: 1;
  cardManifests: RegistryCardManifestV1[];
  packages: RegistryPackageV1[];
};
```

```ts
type RegistryCardManifestV1 = {
  coreVersion: StableSemVer;
  source: {
    catalogVersion: RegisteredCatalogVersion;
    formalName: NormalizedCardName;
    aliases: NormalizedCardName[];
    contentHash: `sha256:${Sha256Hex}`;
  };
  components: CardComponentV1[];
  entries: ManagedEntryDefinitionV1[];
};
```

```ts
type AvailableRegistryPackageV1 = {
  packageId: DlcOrModPackageId;
  type: "dlc" | "mod";
  availability: "available";
  publisher: null | {
    publisherId: PublisherId;
    currentDisplayName: NormalizedDisplayName;
    currentAvatarUrl: null;
  };
  releases: AvailableOrYankedReleaseV1[];
};

type ReleasePresentationAndSolverFactsV1 = {
  version: StableSemVer;
  displayName: NormalizedPackageTitle;
  summary: NormalizedPackageSummary;
  publishedAt: IsoDateTime;
  counts: {
    dependencies: PositiveSafeInteger;
    conflicts: NonNegativeSafeInteger;
    worldbookEntries: NonNegativeSafeInteger;
    characterEntries: NonNegativeSafeInteger;
    regexEntries: NonNegativeSafeInteger;
    styles: NonNegativeSafeInteger;
    assets: NonNegativeSafeInteger;
  };
  dependencies: Record<ResolverNodeId, SemVerRange>;
  conflicts: Record<ResolverNodeId, SemVerRange>;
  releaseDocument: {
    pathname: RelativePathname;
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/json";
  };
  thumbnail: null | {
    pathname: RelativePathname;
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "image/webp";
  };
};

type AvailableReleaseV1 = ReleasePresentationAndSolverFactsV1 & {
  availability: "available";
  artifact: {
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/vnd.daoyuan.dymod+zip";
  };
};

type YankedReleaseV1 = ReleasePresentationAndSolverFactsV1 & {
  availability: "yanked";
  artifact: {
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/vnd.daoyuan.dymod+zip";
  };
};
```

```ts
type WithdrawnRegistryPackageV1 = {
  packageId: DlcOrModPackageId;
  availability: "withdrawn";
  releases: Array<{
    version: StableSemVer;
    artifact: { sha256: Sha256Hex };
    dependencies: Record<ResolverNodeId, SemVerRange>;
    conflicts: Record<ResolverNodeId, SemVerRange>;
  }>;
};
```

```ts
type ImageV2 = {
  url: CanonicalHttpsUrl;
  theme: ImageName;
  tags: ImageName[];
  comment?: ImageComment;
};

type WorldbookEntityV1 = {
  displayName: ImageEntityName;
  worldbook: WorldbookEntryV1;
  images: ImageV2[];
};

type ReleaseDocumentWireV1 = {
  schemaVersion: 1;
  package: PackageIdentityV1;
  summary: NormalizedPackageSummary;
  artifact: {
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "application/vnd.daoyuan.dymod+zip";
  };
  dependencies: Record<ResolverNodeId, SemVerRange>;
  conflicts: Record<ResolverNodeId, SemVerRange>;
  entries: Record<EntryId,
    | { type: "worldbook"; defaultEnabled: boolean; content: WorldbookEntityV1 }
    | { type: "character"; defaultEnabled: boolean; content: WorldbookEntityV1 }
    | { type: "regex"; defaultEnabled: boolean; content: RegexEntryV1 }
  >;
  ordering: {
    worldbookOrder: EntryId[];
    regexOrder: EntryId[];
    styleOrder: CssAssetPath[];
  };
  readme: NormalizedText | null;
  styles: Record<CssAssetPath, NormalizedCssText>;
  assets: Record<AssetId, {
    label: NormalizedDisplayName;
    path: AssetVirtualPath;
    pathname: RelativePathname;
    normalizerVersion: "static-lossless-webp-v3";
    blobId: `sha256:${Sha256Hex}`;
    sha256: Sha256Hex;
    byteLength: PositiveSafeInteger;
    mediaType: "image/webp";
    width: PositiveBoundedInteger;
    height: PositiveBoundedInteger;
    blurDataURL: CanonicalWebpDataUrl;
  }>;
};
```
