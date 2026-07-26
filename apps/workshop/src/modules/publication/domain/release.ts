import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_RELEASE_MAX_IMAGE_BYTES,
  WORKSHOP_RELEASE_MAX_IMAGE_COUNT,
  normalizedPrivateImageMetadataSchemaV1,
  normalizedPrivateImageMetadataSchemaV2,
} from '@/modules/assets/domain';
import {
  assetIdSchema,
  assetPathSchemaV1,
  entryDocumentPathSchemaV1,
  entryIdSchema,
  labelSchema,
  semverRangeSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  DYMOD_MAX_ARTIFACT_BYTES,
  DYMOD_MAX_ARCHIVE_ENTRIES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
} from '@/modules/dymod/domain';
import { cardComponentIdSchemaV1 } from '@/modules/resolution/domain';
import { releasePublicationIdSchema } from '@/modules/review/domain';
import { submissionContentEnvelopeSchemaV1 } from '@/modules/validation/domain';

import { publicationSourceLineageSchemaV2 } from './build-plan';
import { publicationBuildEnvelopeSchemaV1 } from './build';
import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  PUBLICATION_ASSET_CONTENT_TYPE,
} from './object-ledger';
import {
  packageReleaseIdSchema,
  publicationEnvironmentSchema,
  publicationEtagSchema,
  publicationDownloadUrlMatchesObjectUrl,
  publicationObjectDownloadUrlSchema,
  publicationObjectIdSchema,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  publicationObjectUrlSchema,
  publicationPackageIdSchema,
  publicationPrivateStoreIdentitySchema,
  publicationPublicStoreIdentitySchema,
  privateStoreIdentityForEnvironment,
  releaseArtifactPathname,
  releaseAssetPathname,
} from './shared';

export const PackageReleaseAuthoringSnapshotSchemaVersion = 1 as const;
export const PackageReleaseSchemaVersionV2 = 2 as const;
export const PackageReleaseSchemaVersion = 3 as const;

/**
 * Versioned published authoring source. It keeps relative README/CSS paths and
 * stable IDs, while nested asset identities remain exact and every asset is
 * rebound to this immutable release for later Draft inheritance.
 */
export const packageReleaseAuthoringSnapshotDataSchemaV1 = z.object({
  releaseId: packageReleaseIdSchema,
  packageRecordId: z.uuidv7(),
  packageId: publicationPackageIdSchema,
  version: publicationSourceLineageSchemaV2.shape.version,
  sourceSubmissionId: publicationSourceLineageSchemaV2.shape.submissionId,
  sourceContentHash: publicationSourceLineageSchemaV2.shape.contentHash,
  environment: publicationEnvironmentSchema,
  content: submissionContentEnvelopeSchemaV1,
}).superRefine((snapshot, context) => {
  if (
    snapshot.content.data.package.id !== snapshot.packageId
    || snapshot.content.data.package.version !== snapshot.version
  ) {
    context.addIssue({
      code: 'custom',
      path: ['content', 'data', 'package'],
      message: 'Release authoring content must match its PackageRelease identity',
    });
  }
  for (const [assetId, asset] of Object.entries(snapshot.content.data.assets)) {
    if (
      asset.source.kind !== 'inherited_release'
      || asset.source.releaseId !== snapshot.releaseId
      || asset.source.assetId !== assetId
      || asset.source.blobId !== asset.blobId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['content', 'data', 'assets', assetId, 'source'],
        message: 'Published authoring assets must inherit from this exact PackageRelease',
      });
      continue;
    }
    if (asset.source.environment !== snapshot.environment) {
      context.addIssue({
        code: 'custom',
        path: ['content', 'data', 'assets', assetId, 'source', 'environment'],
        message: 'Published authoring asset environment must match its PackageRelease',
      });
    }
  }
});

export const packageReleaseAuthoringSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  PackageReleaseAuthoringSnapshotSchemaVersion,
  packageReleaseAuthoringSnapshotDataSchemaV1,
);

export const packageReleaseAuthoringSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageReleaseAuthoringSnapshotSchemaVersion,
  dataSchema: packageReleaseAuthoringSnapshotDataSchemaV1,
  persistedSchema: packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const packageReleaseRelationIdentityShapeV1 = {
  relationKind: z.enum(['dependency', 'conflict']),
  versionRange: semverRangeSchema,
} as const;

export const packageReleaseRelationSchemaV1 = z.discriminatedUnion('targetKind', [
  z.strictObject({
    ...packageReleaseRelationIdentityShapeV1,
    targetKind: z.literal('component'),
    targetId: cardComponentIdSchemaV1,
    targetPackageRecordId: z.null(),
  }),
  z.strictObject({
    ...packageReleaseRelationIdentityShapeV1,
    targetKind: z.literal('package'),
    targetId: publicationPackageIdSchema,
    targetPackageRecordId: z.uuidv7(),
  }),
]);

export const packageReleaseEntrySchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  kind: z.enum(['worldbook', 'character', 'regex']),
  orderGroup: z.enum(['worldbook', 'regex']),
  ordinal: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  archivePath: entryDocumentPathSchemaV1,
  defaultEnabled: z.boolean(),
  contentHash: sha256Schema,
  byteLength: z.number()
    .int()
    .nonnegative()
    .max(DYMOD_MAX_ENTRY_DOCUMENT_BYTES)
    .safe(),
}).superRefine((entry, context) => {
  const expectedOrderGroup = entry.kind === 'regex' ? 'regex' : 'worldbook';
  const expectedPathPrefix = entry.kind === 'regex'
    ? 'regex/'
    : entry.kind === 'character'
      ? 'characters/'
      : 'worldbooks/';
  if (entry.orderGroup !== expectedOrderGroup) {
    context.addIssue({
      code: 'custom',
      path: ['orderGroup'],
      message: 'Release entry order group must match its entry kind',
    });
  }
  if (!entry.archivePath.startsWith(expectedPathPrefix)) {
    context.addIssue({
      code: 'custom',
      path: ['archivePath'],
      message: 'Release entry archive path must match its entry kind',
    });
  }
});

const packageReleaseObjectIdentityShapeV1 = {
  objectId: publicationObjectIdSchema,
  publicStoreIdentity: publicationPublicStoreIdentitySchema,
  pathname: publicationObjectPathnameSchema,
  url: publicationObjectUrlSchema,
  downloadUrl: publicationObjectDownloadUrlSchema,
  etag: publicationEtagSchema,
} as const;

export const packageReleaseArtifactMetadataSchemaV1 = z.strictObject({
  ...packageReleaseObjectIdentityShapeV1,
  contentType: z.literal(PUBLICATION_ARTIFACT_CONTENT_TYPE),
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_ARTIFACT_BYTES).safe(),
}).superRefine((artifact, context) => {
  if (!publicationDownloadUrlMatchesObjectUrl(artifact.url, artifact.downloadUrl)) {
    context.addIssue({
      code: 'custom',
      path: ['downloadUrl'],
      message: 'Artifact download URL must identify the same immutable public object',
    });
  }
});

export const packageReleasePrivateArtifactMetadataSchemaV2 = z.strictObject({
  access: z.literal('private'),
  objectId: publicationObjectIdSchema,
  storeIdentity: publicationPrivateStoreIdentitySchema,
  pathname: publicationObjectPathnameSchema,
  etag: publicationEtagSchema,
  contentType: z.literal(PUBLICATION_ARTIFACT_CONTENT_TYPE),
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_ARTIFACT_BYTES).safe(),
});

export const packageReleaseLegacyPublicArtifactMetadataSchemaV2 = z.strictObject({
  access: z.literal('legacy_public'),
  ...packageReleaseArtifactMetadataSchemaV1.shape,
});

export const packageReleaseReadArtifactMetadataSchemaV2 = z.union([
  packageReleasePrivateArtifactMetadataSchemaV2,
  packageReleaseLegacyPublicArtifactMetadataSchemaV2,
]);

export const packageReleaseAssetMetadataSchemaV1 = z.strictObject({
  ...packageReleaseObjectIdentityShapeV1,
  assetId: assetIdSchema,
  label: labelSchema,
  virtualPath: assetPathSchemaV1,
  contentType: z.literal(PUBLICATION_ASSET_CONTENT_TYPE),
  ...normalizedPrivateImageMetadataSchemaV1.shape,
}).superRefine((asset, context) => {
  if (!publicationDownloadUrlMatchesObjectUrl(asset.url, asset.downloadUrl)) {
    context.addIssue({
      code: 'custom',
      path: ['downloadUrl'],
      message: 'Asset download URL must identify the same immutable public object',
    });
  }
});

export const packageReleaseAssetMetadataSchemaV2 = z.strictObject({
  ...packageReleaseObjectIdentityShapeV1,
  assetId: assetIdSchema,
  label: labelSchema,
  virtualPath: assetPathSchemaV1,
  contentType: z.literal(PUBLICATION_ASSET_CONTENT_TYPE),
  ...normalizedPrivateImageMetadataSchemaV2.shape,
}).superRefine((asset, context) => {
  if (!publicationDownloadUrlMatchesObjectUrl(asset.url, asset.downloadUrl)) {
    context.addIssue({
      code: 'custom',
      path: ['downloadUrl'],
      message: 'Asset download URL must identify the same immutable public object',
    });
  }
});

function relationSortKey(
  relation: z.infer<typeof packageReleaseRelationSchemaV1>,
): string {
  const kind = relation.relationKind === 'dependency' ? '0' : '1';
  return `${kind}\u0000${relation.targetId}`;
}

function isStrictlySorted<Value>(
  values: readonly Value[],
  keyOf: (value: Value) => string,
): boolean {
  return values.every((value, index) => index === 0 || keyOf(values[index - 1]) < keyOf(value));
}

function expectedEntryOrdinal(
  entryId: string,
  kind: 'worldbook' | 'character' | 'regex',
  ordering: Readonly<{
    worldbookOrder: readonly string[];
    regexOrder: readonly string[];
  }>,
): number {
  return kind === 'regex'
    ? ordering.regexOrder.indexOf(entryId)
    : ordering.worldbookOrder.indexOf(entryId);
}

export const packageReleaseDataSchemaV1 = z.object({
  releaseId: packageReleaseIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  sourceLineage: publicationSourceLineageSchemaV2,
  environment: publicationEnvironmentSchema,
  build: publicationBuildEnvelopeSchemaV1,
  authoringSnapshot: packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
  authoringSnapshotHash: sha256Schema,
  relations: z.array(packageReleaseRelationSchemaV1),
  entries: z.array(packageReleaseEntrySchemaV1).max(DYMOD_MAX_ARCHIVE_ENTRIES - 1),
  artifact: packageReleaseArtifactMetadataSchemaV1,
  assets: z.array(packageReleaseAssetMetadataSchemaV1)
    .max(WORKSHOP_RELEASE_MAX_IMAGE_COUNT),
  publishedAt: z.iso.datetime({ offset: true }),
}).superRefine((release, context) => {
  const lineage = release.sourceLineage;
  const build = release.build.data;
  const plan = build.buildPlan.data;
  const manifest = build.signedManifest.manifest;
  const snapshot = release.authoringSnapshot.data;

  if (
    release.releasePublicationId !== lineage.releasePublicationId
    || release.releaseId !== plan.plannedReleaseId
    || build.releasePublicationId !== release.releasePublicationId
    || requireCanonicalJson(plan.sourceLineage) !== requireCanonicalJson(lineage)
    || plan.environment !== release.environment
  ) {
    context.addIssue({
      code: 'custom',
      path: ['build'],
      message: 'PackageRelease must retain the exact configured publication plan and build',
    });
  }
  if (
    snapshot.releaseId !== release.releaseId
    || snapshot.packageRecordId !== lineage.packageRecordId
    || snapshot.packageId !== lineage.packageId
    || snapshot.version !== lineage.version
    || snapshot.sourceSubmissionId !== lineage.submissionId
    || snapshot.sourceContentHash !== lineage.contentHash
    || snapshot.environment !== release.environment
  ) {
    context.addIssue({
      code: 'custom',
      path: ['authoringSnapshot'],
      message: 'PackageRelease authoring snapshot must preserve immutable publication lineage',
    });
  }
  if (
    requireCanonicalJson(manifest.payload.package)
      !== requireCanonicalJson(snapshot.content.data.package)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['build', 'data', 'signedManifest', 'manifest', 'payload', 'package'],
      message: 'Signed manifest package must match the frozen authoring snapshot',
    });
  }
  if (
    requireCanonicalJson(manifest.payload.dependencies)
      !== requireCanonicalJson(snapshot.content.data.dependencies)
    || requireCanonicalJson(manifest.payload.conflicts)
      !== requireCanonicalJson(snapshot.content.data.conflicts)
    || requireCanonicalJson(manifest.payload.ordering)
      !== requireCanonicalJson(snapshot.content.data.ordering)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['authoringSnapshot', 'data', 'content'],
      message: 'Signed relations and ordering must match the authoring snapshot',
    });
  }

  const expectedArtifactPathname = releaseArtifactPathname(
    lineage.packageRecordId,
    lineage.version,
  );
  const expectedArtifactUrl = publicationObjectUrl(plan.publicOrigin, expectedArtifactPathname);
  if (
    release.artifact.objectId !== build.artifactObjectId
    || release.artifact.pathname !== expectedArtifactPathname
    || release.artifact.url !== expectedArtifactUrl
    || !publicationDownloadUrlMatchesObjectUrl(
      expectedArtifactUrl,
      release.artifact.downloadUrl,
    )
    || release.artifact.publicStoreIdentity !== plan.publicStoreIdentity
    || release.artifact.sha256 !== build.artifact.sha256
    || release.artifact.byteLength !== build.artifact.byteLength
  ) {
    context.addIssue({
      code: 'custom',
      path: ['artifact'],
      message: 'PackageRelease artifact must match its verified build and frozen destination',
    });
  }

  if (!isStrictlySorted(release.relations, relationSortKey)) {
    context.addIssue({
      code: 'custom',
      path: ['relations'],
      message: 'PackageRelease relations must use canonical dependency/conflict target order',
    });
  }
  const expectedRelations = new Map<string, string>();
  for (const [targetId, versionRange] of Object.entries(manifest.payload.dependencies)) {
    expectedRelations.set(`dependency\u0000${targetId}`, versionRange);
  }
  for (const [targetId, versionRange] of Object.entries(manifest.payload.conflicts)) {
    expectedRelations.set(`conflict\u0000${targetId}`, versionRange);
  }
  if (
    expectedRelations.size !== release.relations.length
    || release.relations.some((relation) => (
      expectedRelations.get(`${relation.relationKind}\u0000${relation.targetId}`)
        !== relation.versionRange
    ))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['relations'],
      message: 'PackageRelease relations must exactly project the signed manifest',
    });
  }

  const manifestFiles = new Map(manifest.payload.files.map((file) => [file.path, file]));
  if (!isStrictlySorted(release.entries, (entry) => (
    `${entry.orderGroup === 'worldbook' ? '0' : '1'}\u0000${String(entry.ordinal).padStart(10, '0')}`
  ))) {
    context.addIssue({
      code: 'custom',
      path: ['entries'],
      message: 'PackageRelease entries must use canonical group and ordinal order',
    });
  }
  if (
    release.entries.length !== Object.keys(manifest.payload.entries).length
    || release.entries.length !== Object.keys(snapshot.content.data.entries).length
  ) {
    context.addIssue({
      code: 'custom',
      path: ['entries'],
      message: 'PackageRelease entries must exactly cover the signed manifest',
    });
  }
  for (const [index, entry] of release.entries.entries()) {
    const manifestEntry = manifest.payload.entries[entry.entryId];
    const manifestFile = manifestFiles.get(entry.archivePath);
    const authoringEntry = snapshot.content.data.entries[entry.entryId];
    if (
      manifestEntry === undefined
      || authoringEntry === undefined
      || manifestEntry.type !== entry.kind
      || authoringEntry.type !== entry.kind
      || manifestEntry.path !== entry.archivePath
      || manifestEntry.defaultEnabled !== entry.defaultEnabled
      || manifestFile?.sha256 !== entry.contentHash
      || manifestFile?.byteLength !== entry.byteLength
      || expectedEntryOrdinal(entry.entryId, entry.kind, manifest.payload.ordering) !== entry.ordinal
    ) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index],
        message: 'PackageRelease entry must match manifest, file, ordering, and authoring identity',
      });
    }
  }

  if (!isStrictlySorted(release.assets, (asset) => asset.assetId)) {
    context.addIssue({
      code: 'custom',
      path: ['assets'],
      message: 'PackageRelease assets must use canonical assetId order',
    });
  }
  const authoringAssets = snapshot.content.data.assets;
  const manifestAssets = manifest.payload.assets;
  const manifestBlobs = new Map(manifest.payload.blobs.map((blob) => [blob.blobId, blob]));
  const assetObjectIds = release.assets.map((asset) => asset.objectId).sort();
  if (
    release.assets.length !== Object.keys(authoringAssets).length
    || release.assets.length !== Object.keys(manifestAssets).length
    || release.assets.length !== manifestBlobs.size
    || release.assets.reduce((total, asset) => total + asset.byteLength, 0)
      > WORKSHOP_RELEASE_MAX_IMAGE_BYTES
    || requireCanonicalJson(assetObjectIds) !== requireCanonicalJson(build.assetObjectIds)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['assets'],
      message: 'PackageRelease assets must exactly cover its build and signed inventories',
    });
  }
  const seenBlobIds = new Set<string>();
  const seenHashes = new Set<string>();
  const seenPaths = new Set<string>();
  const seenUrls = new Set<string>();
  for (const [index, asset] of release.assets.entries()) {
    const authoringAsset = authoringAssets[asset.assetId];
    const manifestAsset = manifestAssets[asset.assetId];
    const manifestBlob = manifestBlobs.get(asset.blobId);
    const authoringSource = authoringAsset?.source;
    const expectedPathname = releaseAssetPathname(
      lineage.packageRecordId,
      lineage.version,
      asset.sha256,
    );
    const expectedUrl = publicationObjectUrl(plan.publicOrigin, expectedPathname);
    if (
      authoringAsset === undefined
      || manifestAsset === undefined
      || manifestBlob === undefined
      || authoringSource === undefined
      || asset.label !== authoringAsset.label
      || asset.virtualPath !== authoringAsset.path
      || asset.blobId !== authoringAsset.blobId
      || authoringSource.normalizerVersion !== asset.normalizerVersion
      || authoringSource.sha256 !== asset.sha256
      || authoringSource.mimeType !== asset.mimeType
      || authoringSource.width !== asset.width
      || authoringSource.height !== asset.height
      || authoringSource.byteLength !== asset.byteLength
      || asset.label !== manifestAsset.label
      || asset.virtualPath !== manifestAsset.path
      || asset.blobId !== manifestAsset.blobId
      || asset.sha256 !== manifestBlob.sha256
      || asset.url !== manifestBlob.url
      || asset.mimeType !== manifestBlob.mimeType
      || asset.width !== manifestBlob.width
      || asset.height !== manifestBlob.height
      || asset.byteLength !== manifestBlob.byteLength
      || asset.pathname !== expectedPathname
      || asset.url !== expectedUrl
      || !publicationDownloadUrlMatchesObjectUrl(expectedUrl, asset.downloadUrl)
      || asset.publicStoreIdentity !== plan.publicStoreIdentity
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assets', index],
        message: 'PackageRelease asset must close over authoring, manifest, blob, and destination',
      });
    }
    if (
      seenBlobIds.has(asset.blobId)
      || seenHashes.has(asset.sha256)
      || seenPaths.has(asset.virtualPath)
      || seenUrls.has(asset.url)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assets', index],
        message: 'V1 release assets must map one-to-one to unique blobs and public objects',
      });
    }
    seenBlobIds.add(asset.blobId);
    seenHashes.add(asset.sha256);
    seenPaths.add(asset.virtualPath);
    seenUrls.add(asset.url);
  }

  if (Date.parse(release.publishedAt) < Date.parse(build.builtAt)) {
    context.addIssue({
      code: 'custom',
      path: ['publishedAt'],
      message: 'PackageRelease cannot be published before its verified build',
    });
  }
});

function addForwardedIssues(
  result: z.ZodSafeParseResult<unknown>,
  context: z.RefinementCtx,
  omitArtifactIssues = false,
): void {
  if (result.success) return;
  for (const issue of result.error.issues) {
    if (omitArtifactIssues && issue.path[0] === 'artifact') continue;
    context.addIssue({
      code: 'custom',
      path: issue.path,
      message: issue.message,
    });
  }
}

export const packageReleasePrivateDataSchemaV2 = z.object({
  ...packageReleaseDataSchemaV1.shape,
  artifact: packageReleasePrivateArtifactMetadataSchemaV2,
}).superRefine((release, context) => {
  const plan = release.build.data.buildPlan.data;
  const expectedPathname = releaseArtifactPathname(
    release.sourceLineage.packageRecordId,
    release.sourceLineage.version,
  );
  if (
    release.artifact.objectId !== release.build.data.artifactObjectId
    || release.artifact.storeIdentity !== privateStoreIdentityForEnvironment(
      release.environment,
    )
    || release.artifact.pathname !== expectedPathname
    || release.artifact.sha256 !== release.build.data.artifact.sha256
    || release.artifact.byteLength !== release.build.data.artifact.byteLength
  ) {
    context.addIssue({
      code: 'custom',
      path: ['artifact'],
      message: 'Private PackageRelease artifact must match its verified build and environment',
    });
  }

  // Reuse the established release closure checks while replacing only the V1
  // public artifact locator that those historical checks expect.
  const legacyUrl = publicationObjectUrl(plan.publicOrigin, expectedPathname);
  addForwardedIssues(packageReleaseDataSchemaV1.safeParse({
    ...release,
    artifact: {
      objectId: release.artifact.objectId,
      publicStoreIdentity: plan.publicStoreIdentity,
      pathname: expectedPathname,
      url: legacyUrl,
      downloadUrl: `${legacyUrl}?download=1`,
      etag: release.artifact.etag,
      contentType: release.artifact.contentType,
      sha256: release.artifact.sha256,
      byteLength: release.artifact.byteLength,
    },
  }), context, true);
});

const packageReleaseLegacyPublicDataSchemaV2 = z.object({
  ...packageReleaseDataSchemaV1.shape,
  artifact: packageReleaseLegacyPublicArtifactMetadataSchemaV2,
}).superRefine((release, context) => {
  const { access, ...artifact } = release.artifact;
  void access;
  addForwardedIssues(packageReleaseDataSchemaV1.safeParse({
    ...release,
    artifact,
  }), context);
});

export const packageReleaseReadDataSchemaV2 = z.union([
  packageReleasePrivateDataSchemaV2,
  packageReleaseLegacyPublicDataSchemaV2,
]);

export const packageReleasePrivateDataSchemaV3 = z.object({
  ...packageReleasePrivateDataSchemaV2.shape,
  assets: z.array(packageReleaseAssetMetadataSchemaV2)
    .max(WORKSHOP_RELEASE_MAX_IMAGE_COUNT),
}).superRefine((release, context) => {
  addForwardedIssues(packageReleasePrivateDataSchemaV2.safeParse({
    ...release,
    assets: release.assets.map(({ blurDataURL: _blurDataURL, ...asset }) => asset),
  }), context);
});

export const packageReleaseReadDataSchemaV3 = z.union([
  packageReleasePrivateDataSchemaV3,
  packageReleaseReadDataSchemaV2,
]);

export const packageReleaseEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  packageReleaseDataSchemaV1,
);

export const packageReleaseEnvelopeSchemaV2 = createEnvelopeSchema(
  PackageReleaseSchemaVersionV2,
  packageReleasePrivateDataSchemaV2,
);

export const packageReleaseEnvelopeSchemaV3 = createEnvelopeSchema(
  PackageReleaseSchemaVersion,
  packageReleasePrivateDataSchemaV3,
);

const packageReleaseReadCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageReleaseSchemaVersion,
  dataSchema: packageReleaseReadDataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    packageReleaseEnvelopeSchemaV1,
    packageReleaseEnvelopeSchemaV2,
    packageReleaseEnvelopeSchemaV3,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        ...persisted.data,
        artifact: {
          access: 'legacy_public' as const,
          ...persisted.data.artifact,
        },
      }
    : persisted.data,
});

const packageReleaseWriterCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageReleaseSchemaVersion,
  dataSchema: packageReleasePrivateDataSchemaV3,
  persistedSchema: packageReleaseEnvelopeSchemaV3,
  migrate: (persisted) => persisted.data,
});

export const packageReleaseCodec = Object.freeze({
  ...packageReleaseReadCodec,
  currentSchema: packageReleaseWriterCodec.currentSchema,
  encode: packageReleaseWriterCodec.encode,
  encodeJson: packageReleaseWriterCodec.encodeJson,
});

export type PackageReleaseAuthoringSnapshotDataV1 = z.infer<
  typeof packageReleaseAuthoringSnapshotDataSchemaV1
>;
export type PackageReleaseRelationV1 = z.infer<
  typeof packageReleaseRelationSchemaV1
>;
export type PackageReleaseEntryV1 = z.infer<typeof packageReleaseEntrySchemaV1>;
export type PackageReleaseArtifactMetadataV1 = z.infer<
  typeof packageReleaseArtifactMetadataSchemaV1
>;
export type PackageReleaseAssetMetadataV1 = z.infer<
  typeof packageReleaseAssetMetadataSchemaV1
>;
export type PackageReleaseAssetMetadataV2 = z.infer<
  typeof packageReleaseAssetMetadataSchemaV2
>;
export type PackageReleaseDataV1 = z.infer<typeof packageReleaseDataSchemaV1>;
export type PackageReleasePrivateDataV2 = z.infer<
  typeof packageReleasePrivateDataSchemaV2
>;
export type PackageReleaseDataV2 = z.infer<typeof packageReleaseReadDataSchemaV2>;
export type PackageReleasePrivateDataV3 = z.infer<
  typeof packageReleasePrivateDataSchemaV3
>;
export type PackageReleaseDataV3 = z.infer<typeof packageReleaseReadDataSchemaV3>;
