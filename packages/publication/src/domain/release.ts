import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import {
  createVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  packageIdSchemaV1,
  assetIdSchema,
  assetPathSchemaV1,
  entryIdSchema,
  sha256Schema,
  workshopRelationKindSchema,
} from '@daoyuan/domain/mod-content/primitives';
import {
  byWorkshopEntryContentVersion,
  byWorkshopEntryContentVersionAsCurrent,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  normalizeWorkshopEntryOrdering,
  workshopEntryContentVersionHasOperations,
  workshopEntryKindSchemaAt,
  workshopEntryOrderGroupSchemaAt,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKind,
} from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_ORDER_GROUPS,
  isWorkshopReplacementEntry,
  workshopEntryArchiveDirectory,
  workshopEntryOrderGroup,
  workshopEntryOrderingKey,
  type WorkshopEntryOrderGroup,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  workshopDymodEntryDocumentPathSchemaAt,
  workshopDymodEntryDocumentPathSchemaV1,
  WORKSHOP_DYMOD_LIMITS,
} from '@daoyuan/domain/dymod/contracts';
import {
  DYMOD_MAX_ARCHIVE_ENTRIES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
  dymodArtifactByteLengthSchema,
} from '@daoyuan/domain/dymod/build-profile';
import { isCardOwner } from '@daoyuan/content/workshop-identity';
import { cardComponentIdSchema } from '@daoyuan/domain/card-manifest';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';
import {
  packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
  packageReleaseAuthoringSnapshotEnvelopeSchemaV2,
  packageReleaseAuthoringSnapshotEnvelopeSchemaV3,
  packageReleaseAuthoringSnapshotEnvelopeSchemaV4,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import {
  packageReleaseIdSchema,
} from '@daoyuan/domain/mod-content/release-identity';

import { publicationImagePathnameVersion, publicationSourceLineageSchemaV1 } from './build-plan';
import {
  publicationBuildEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  publicationBuildWireSchema,
  publicationBuildWireSchemaV1V3,
  publicationBuildWireSchemaV1V4,
  publicationBuildWireSchemaV1V5,
} from './build';
import { releasePublicationIdSchema } from './release-publication';
import {
  publicationEnvironmentSchema,
  publicationEtagSchema,
  publicationDownloadUrlMatchesObjectUrl,
  publicationObjectDownloadUrlSchema,
  publicationObjectIdSchema,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  publicationObjectUrlSchema,
  publicationPrivateStoreIdentitySchema,
  publicationPublicStoreIdentitySchema,
  privateStoreIdentityForEnvironment,
  releaseArtifactPathname,
  releaseAssetPathname,
} from './shared';

const PackageReleaseSchemaVersion = 7 as const;

const packageReleaseRelationIdentityShapeV1 = {
  relationKind: workshopRelationKindSchema,
  versionRange: semverRangeSchema,
} as const;

const cardRelation = z.strictObject({
  ...packageReleaseRelationIdentityShapeV1,
  targetKind: z.literal('component'),
  targetId: cardComponentIdSchema,
  targetPackageRecordId: z.null(),
});
const packageRelation = z.strictObject({
  ...packageReleaseRelationIdentityShapeV1,
  targetKind: z.literal('package'),
  targetId: packageIdSchemaV1,
  targetPackageRecordId: z.uuidv7(),
});
const packageReleaseRelationSchemaV1 = z.discriminatedUnion('targetKind', [cardRelation, packageRelation]);
// Card-owned targets share the existing relation with no database package row.
const packageReleaseRelationSchema = z.discriminatedUnion('targetKind', [
  cardRelation.extend({ targetId: z.union([cardComponentIdSchema, packageIdSchemaV1.refine(isCardOwner)]) }),
  packageRelation,
]);

function refinePackageReleaseEntry(
  entry: Readonly<{ kind: WorkshopEntryKind; orderGroup?: string; archivePath: string }>,
  context: z.RefinementCtx,
): void {
  if (entry.orderGroup !== undefined && entry.orderGroup !== workshopEntryOrderGroup(entry.kind)) {
    context.addIssue({
      code: 'custom',
      path: ['orderGroup'],
      message: 'Release entry order group must match its entry kind',
    });
  }
  if (!entry.archivePath.startsWith(`${workshopEntryArchiveDirectory(entry.kind)}/`)) {
    context.addIssue({
      code: 'custom',
      path: ['archivePath'],
      message: 'Release entry archive path must match its entry kind',
    });
  }
}

const packageReleaseEntryShapeV1 = {
  entryId: entryIdSchema,
  kind: workshopEntryKindSchemaAt(1),
  orderGroup: workshopEntryOrderGroupSchemaAt(1),
  ordinal: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  archivePath: workshopDymodEntryDocumentPathSchemaV1,
  defaultEnabled: z.boolean(),
  contentHash: sha256Schema,
  byteLength: z.number()
    .int()
    .nonnegative()
    .max(DYMOD_MAX_ENTRY_DOCUMENT_BYTES)
    .safe(),
} as const;

/** Shipped PackageRelease v1-v3 entries; scripts first appear in v4. */
const packageReleaseEntrySchemaV1 = z.strictObject(packageReleaseEntryShapeV1)
  .superRefine(refinePackageReleaseEntry);

/** PackageRelease v4 entries: kinds, order groups and archive paths of one entry-content version. */
function packageReleaseEntrySchemaAt(version: WorkshopEntryContentVersion) {
  return z.strictObject({
    ...packageReleaseEntryShapeV1,
    kind: workshopEntryKindSchemaAt(version),
    orderGroup: workshopEntryOrderGroupSchemaAt(version),
    archivePath: workshopDymodEntryDocumentPathSchemaAt(version),
  }).superRefine(refinePackageReleaseEntry);
}

/**
 * PackageRelease v7 entries state their operation. An addition keeps the v4
 * entry; a replacement records the entry it patches instead of a switch and
 * an ordering slot, which belong to that target. Only entry-content versions
 * with operations can hold a replacement.
 */
function packageReleaseEntrySchemaV7At(version: WorkshopEntryContentVersion) {
  const addition = z.strictObject({
    ...packageReleaseEntryShapeV1,
    kind: workshopEntryKindSchemaAt(version),
    operation: z.literal('add'),
    orderGroup: workshopEntryOrderGroupSchemaAt(version),
    archivePath: workshopDymodEntryDocumentPathSchemaAt(version),
  });
  const replacement = z.strictObject({
    entryId: entryIdSchema,
    kind: workshopEntryKindSchemaAt(version),
    operation: z.literal('replace'),
    target: workshopEntryPatchTargetSchema,
    archivePath: workshopDymodEntryDocumentPathSchemaAt(version),
    contentHash: packageReleaseEntryShapeV1.contentHash,
    byteLength: packageReleaseEntryShapeV1.byteLength,
  });
  return (workshopEntryContentVersionHasOperations(version)
    ? z.discriminatedUnion('operation', [addition, replacement])
    : addition
  ).superRefine(refinePackageReleaseEntry);
}

const packageReleasePublicObjectIdentityShapeV1 = {
  objectId: publicationObjectIdSchema,
  publicStoreIdentity: publicationPublicStoreIdentitySchema,
  pathname: publicationObjectPathnameSchema,
  url: publicationObjectUrlSchema,
  downloadUrl: publicationObjectDownloadUrlSchema,
  etag: publicationEtagSchema,
} as const;

const packageReleasePrivateArtifactMetadataSchemaV1 = z.strictObject({
  access: z.literal('private'),
  objectId: publicationObjectIdSchema,
  storeIdentity: publicationPrivateStoreIdentitySchema,
  pathname: publicationObjectPathnameSchema,
  etag: publicationEtagSchema,
  contentType: z.literal(DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
  sha256: sha256Schema,
  byteLength: dymodArtifactByteLengthSchema,
});

const packageReleaseAssetMetadataSchemaV1 = z.strictObject({
  ...packageReleasePublicObjectIdentityShapeV1,
  assetId: assetIdSchema,
  label: workshopNormalizedLabelSchema,
  virtualPath: assetPathSchemaV1,
  contentType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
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

/** The canonical order of a release's relations: dependencies first, then by target. */
export function packageReleaseRelationSortKey(
  relation: Pick<z.infer<typeof packageReleaseRelationSchemaV1>, 'relationKind' | 'targetId'>,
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

/** Historical orderings lack the entry orderings of later kinds. */
type PackageReleaseOrdering = Readonly<Partial<Record<WorkshopEntryOrderingKey, readonly string[]>> & {
  styleOrder: readonly string[];
  openingPresetOrder?: readonly string[];
}>;

/** The entry's position in its signed order group, or -1 when absent. */
export function packageReleaseEntryOrdinal(
  entryId: string,
  kind: WorkshopEntryKind,
  ordering: PackageReleaseOrdering,
): number {
  return (ordering[workshopEntryOrderingKey(kind)] ?? []).indexOf(entryId);
}

/** Historical manifests and snapshots omit collections they cannot contain. */
function completeOrdering(ordering: PackageReleaseOrdering) {
  return normalizeWorkshopEntryOrdering({
    ...ordering,
    openingPresetOrder: ordering.openingPresetOrder ?? [],
  });
}

/**
 * Canonical release entry order: Worldbook, then Regex, then script groups by
 * ordinal, then replacements, which have no ordering slot, by binary entry ID.
 */
export function packageReleaseEntrySortKey(
  entry: Readonly<{ entryId: string } & (
    | { operation?: 'add'; orderGroup: WorkshopEntryOrderGroup; ordinal: number }
    | { operation: 'replace' }
  )>,
): string {
  if (entry.operation === 'replace') return `${WORKSHOP_ENTRY_ORDER_GROUPS.length}\u0000${entry.entryId}`;
  return `${WORKSHOP_ENTRY_ORDER_GROUPS.indexOf(entry.orderGroup)}\u0000${String(entry.ordinal).padStart(10, '0')}`;
}

const packageReleasePrivateDataSchemaV1Base = z.object({
  releaseId: packageReleaseIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  sourceLineage: publicationSourceLineageSchemaV1,
  environment: publicationEnvironmentSchema,
  build: publicationBuildEnvelopeSchemaV1,
  authoringSnapshot: packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
  authoringSnapshotHash: sha256Schema,
  relations: z.array(packageReleaseRelationSchemaV1),
  entries: z.array(packageReleaseEntrySchemaV1).max(DYMOD_MAX_ARCHIVE_ENTRIES - 1),
  artifact: packageReleasePrivateArtifactMetadataSchemaV1,
  assets: z.array(packageReleaseAssetMetadataSchemaV1)
    .max(WORKSHOP_DYMOD_LIMITS.imageCount),
  publishedAt: z.iso.datetime({ offset: true }),
});
const packageReleasePrivateDataSchemaV2Base = z.object({ ...packageReleasePrivateDataSchemaV1Base.shape, build: z.discriminatedUnion('schemaVersion', [publicationBuildEnvelopeSchemaV1, publicationBuildEnvelopeSchemaV2]), authoringSnapshot: z.discriminatedUnion('schemaVersion', [packageReleaseAuthoringSnapshotEnvelopeSchemaV1, packageReleaseAuthoringSnapshotEnvelopeSchemaV2]) });
const packageReleasePrivateDataSchemaV3Base = packageReleasePrivateDataSchemaV2Base.extend({
  build: publicationBuildWireSchemaV1V3,
});
/**
 * PackageRelease v4 records Build v4 and authoring snapshot v3 and tags the
 * entry-content version of its entry index.
 */
function packageReleasePrivateDataSchemaV4BaseAt<V extends WorkshopEntryContentVersion>(version: V) {
  return packageReleasePrivateDataSchemaV3Base.extend({
    build: publicationBuildWireSchemaV1V4,
    authoringSnapshot: z.discriminatedUnion('schemaVersion', [
      packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
      packageReleaseAuthoringSnapshotEnvelopeSchemaV2,
      packageReleaseAuthoringSnapshotEnvelopeSchemaV3,
    ]),
    contentVersion: z.literal(version),
    entries: z.array(packageReleaseEntrySchemaAt(version)).max(DYMOD_MAX_ARCHIVE_ENTRIES - 1),
  });
}
/**
 * PackageRelease v5 records authoring snapshot v4, whose Regex/script entries
 * are resource references retained by the release; every other field keeps
 * its v4 meaning.
 */
function packageReleasePrivateDataSchemaV5BaseAt<V extends WorkshopEntryContentVersion>(version: V) {
  return packageReleasePrivateDataSchemaV4BaseAt(version).extend({
    authoringSnapshot: z.discriminatedUnion('schemaVersion', [
      packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
      packageReleaseAuthoringSnapshotEnvelopeSchemaV2,
      packageReleaseAuthoringSnapshotEnvelopeSchemaV3,
      packageReleaseAuthoringSnapshotEnvelopeSchemaV4,
    ]),
  });
}
/**
 * PackageRelease v6 records Build v5, whose plan may publish each image at
 * its package-shared pathname; every other field keeps its v5 meaning.
 */
function packageReleasePrivateDataSchemaV6BaseAt<V extends WorkshopEntryContentVersion>(version: V) {
  return packageReleasePrivateDataSchemaV5BaseAt(version).extend({
    build: publicationBuildWireSchemaV1V5,
  });
}
/**
 * PackageRelease v7 records entries that state their operation, so a release
 * may hold replacements. Card relations can also name built-in DLCs. It also
 * records Build v6, whose plan may name its CardManifests by stored hash.
 */
function packageReleasePrivateDataSchemaV7BaseAt<V extends WorkshopEntryContentVersion>(version: V) {
  return packageReleasePrivateDataSchemaV6BaseAt(version).extend({
    build: publicationBuildWireSchema,
    relations: z.array(packageReleaseRelationSchema),
    entries: z.array(packageReleaseEntrySchemaV7At(version)).max(DYMOD_MAX_ARCHIVE_ENTRIES - 1),
  });
}

/** One release entry of any version; entries before v7 are additions without the field. */
type AnyPackageReleaseEntry = Readonly<{
  entryId: string;
  kind: WorkshopEntryKind;
  archivePath: string;
  contentHash: string;
  byteLength: number;
} & (
  | { operation?: 'add'; orderGroup: WorkshopEntryOrderGroup; ordinal: number; defaultEnabled: boolean }
  | { operation: 'replace'; target: Readonly<{ packageId: string; entryId: string }> }
)>;

function refinePackageReleasePrivateDataSchemaV1(release: (
  | z.infer<typeof packageReleasePrivateDataSchemaV1Base>
  | z.infer<typeof packageReleasePrivateDataSchemaV2Base>
  | z.infer<typeof packageReleasePrivateDataSchemaV3Base>
  | z.infer<ReturnType<typeof packageReleasePrivateDataSchemaV5BaseAt>>
  | z.infer<ReturnType<typeof packageReleasePrivateDataSchemaV6BaseAt>>
  | z.infer<ReturnType<typeof packageReleasePrivateDataSchemaV7BaseAt>>
), context: z.RefinementCtx): void {
  const lineage = release.sourceLineage;
  const build = release.build.data;
  const plan = build.buildPlan.data;
  const manifest = build.signedManifest.manifest;
  const snapshot = release.authoringSnapshot.data;

  if (
    release.releasePublicationId !== lineage.releasePublicationId
    || release.releaseId !== plan.plannedReleaseId
    || build.releasePublicationId !== release.releasePublicationId
    || !canonicalJsonEquals(plan.sourceLineage, lineage)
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
    !canonicalJsonEquals(manifest.payload.package, snapshot.content.data.package)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['build', 'data', 'signedManifest', 'manifest', 'payload', 'package'],
      message: 'Signed manifest package must match the frozen authoring snapshot',
    });
  }
  if (
    !canonicalJsonEquals(manifest.payload.dependencies, snapshot.content.data.dependencies)
    || !canonicalJsonEquals(manifest.payload.conflicts, snapshot.content.data.conflicts)
    || !canonicalJsonEquals(completeOrdering(manifest.payload.ordering), completeOrdering(snapshot.content.data.ordering))
    || !canonicalJsonEquals(manifest.schemaVersion === 1 ? {} : manifest.payload.openingPresets, snapshot.content.schemaVersion === 1 ? {} : snapshot.content.data.openingPresets)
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
  if (
    release.artifact.objectId !== build.artifactObjectId
    || release.artifact.storeIdentity !== privateStoreIdentityForEnvironment(
      release.environment,
    )
    || release.artifact.pathname !== expectedArtifactPathname
    || release.artifact.sha256 !== build.artifact.sha256
    || release.artifact.byteLength !== build.artifact.byteLength
  ) {
    context.addIssue({
      code: 'custom',
      path: ['artifact'],
      message: 'Private PackageRelease artifact must match its verified build and environment',
    });
  }

  if (!isStrictlySorted(release.relations, packageReleaseRelationSortKey)) {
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
  if (!isStrictlySorted(release.entries, packageReleaseEntrySortKey)) {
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
  const ordinals = new Map<string, number>();
  for (const [group, ids] of Object.entries(manifest.payload.ordering)) {
    for (const [ordinal, id] of ids.entries()) {
      const key = `${group}:${id}`;
      if (!ordinals.has(key)) ordinals.set(key, ordinal);
    }
  }
  for (const [index, entry] of (release.entries as readonly AnyPackageReleaseEntry[]).entries()) {
    const manifestEntry = manifest.payload.entries[entry.entryId];
    const manifestFile = manifestFiles.get(entry.archivePath);
    const authoringEntry = snapshot.content.data.entries[entry.entryId];
    const ordinal = ordinals.get(`${workshopEntryOrderingKey(entry.kind)}:${entry.entryId}`) ?? -1;
    // A replacement matches a signed and authored replacement of the same
    // target and holds no ordering slot; an addition matches an addition.
    const sameOperation = entry.operation === 'replace'
      ? manifestEntry !== undefined
        && authoringEntry !== undefined
        && isWorkshopReplacementEntry(manifestEntry)
        && isWorkshopReplacementEntry(authoringEntry)
        && canonicalJsonEquals(authoringEntry.target, entry.target)
        && ordinal === -1
      : manifestEntry !== undefined
        && authoringEntry !== undefined
        && !isWorkshopReplacementEntry(manifestEntry)
        && !isWorkshopReplacementEntry(authoringEntry)
        && manifestEntry.defaultEnabled === entry.defaultEnabled
        && ordinal === entry.ordinal;
    if (
      manifestEntry === undefined
      || authoringEntry === undefined
      || manifestEntry.type !== entry.kind
      || authoringEntry.type !== entry.kind
      || manifestEntry.path !== entry.archivePath
      || !sameOperation
      || manifestFile?.sha256 !== entry.contentHash
      || manifestFile?.byteLength !== entry.byteLength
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
      > WORKSHOP_DYMOD_LIMITS.releaseImageBytes
    || !canonicalJsonEquals(assetObjectIds, build.assetObjectIds)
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
      publicationImagePathnameVersion(plan.buildProfile),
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
      || !sameNormalizedPrivateImageMetadata(authoringSource, asset)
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
        message: 'PackageRelease assets must map one-to-one to unique blobs and public objects',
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
}
const packageReleasePrivateDataSchemaV1 = packageReleasePrivateDataSchemaV1Base.superRefine(refinePackageReleasePrivateDataSchemaV1);
const packageReleasePrivateDataSchemaV2 = packageReleasePrivateDataSchemaV2Base.superRefine(refinePackageReleasePrivateDataSchemaV1);

const packageReleaseEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  packageReleasePrivateDataSchemaV1,
);

export const packageReleaseEnvelopeSchemaV2 = createEnvelopeSchema(2, packageReleasePrivateDataSchemaV2);

const packageReleasePrivateDataSchemaV3 = packageReleasePrivateDataSchemaV3Base.superRefine(refinePackageReleasePrivateDataSchemaV1);
const packageReleaseEnvelopeSchemaV3 = createEnvelopeSchema(3, packageReleasePrivateDataSchemaV3);
const packageReleaseEnvelopeSchemaV4 = createEnvelopeSchema(4, byWorkshopEntryContentVersion((version) => (
  packageReleasePrivateDataSchemaV4BaseAt(version).superRefine(refinePackageReleasePrivateDataSchemaV1)
)));
const packageReleaseEnvelopeSchemaV5 = createEnvelopeSchema(5, byWorkshopEntryContentVersion((version) => (
  packageReleasePrivateDataSchemaV5BaseAt(version).superRefine(refinePackageReleasePrivateDataSchemaV1)
)));
const packageReleaseEnvelopeSchemaV6 = createEnvelopeSchema(6, byWorkshopEntryContentVersion((version) => (
  packageReleasePrivateDataSchemaV6BaseAt(version).superRefine(refinePackageReleasePrivateDataSchemaV1)
)));
/** The current PackageRelease: v7 at the current entry-content version. */
export const packageReleasePrivateDataSchema = packageReleasePrivateDataSchemaV7BaseAt(
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
).superRefine(refinePackageReleasePrivateDataSchemaV1);
export type PackageReleasePrivateData = z.infer<typeof packageReleasePrivateDataSchema>;

/** Release content of an older entry-content version keeps its meaning at the current one. */
function atCurrentEntryContentVersion<Data extends object>(data: Data) {
  return { ...data, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION };
}

/** Every entry recorded before v7 is an addition under its own package identity. */
function withEntryOperations<Data extends Readonly<{ entries: readonly object[] }>>(
  data: Data,
): Omit<Data, 'entries'> & { entries: (Data['entries'][number] & { operation: 'add' })[] } {
  return { ...data, entries: data.entries.map((entry) => ({ ...entry, operation: 'add' as const })) };
}

const packageReleaseEnvelopeSchemaV7 = createEnvelopeSchema(7, byWorkshopEntryContentVersionAsCurrent(
  (version) => packageReleasePrivateDataSchemaV7BaseAt(version).superRefine(refinePackageReleasePrivateDataSchemaV1),
  packageReleasePrivateDataSchema,
  atCurrentEntryContentVersion,
));

/**
 * Every version reads at the current entry-content version; v1-v3 are
 * entry-content 1 and v1-v6 hold additions only.
 */
export const packageReleaseCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageReleaseSchemaVersion,
  dataSchema: packageReleasePrivateDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    packageReleaseEnvelopeSchemaV7,
    packageReleaseEnvelopeSchemaV1,
    packageReleaseEnvelopeSchemaV2,
    packageReleaseEnvelopeSchemaV3,
    packageReleaseEnvelopeSchemaV4,
    packageReleaseEnvelopeSchemaV5,
    packageReleaseEnvelopeSchemaV6,
  ]),
  migrate: (persisted) => atCurrentEntryContentVersion(withEntryOperations(persisted.data)),
});

export type PackageReleaseRelationV1 = z.infer<
  typeof packageReleaseRelationSchemaV1
>;
export type PackageReleaseEntry = PackageReleasePrivateData['entries'][number];
