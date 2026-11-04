import 'server-only';

import { insertFrozenEntryContentReferences } from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';

import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
} from '@daoyuan/domain/assets';
import {
  transitionDisposablePrivateImageToPendingDelete,
} from '@daoyuan/assets/server/private-image-gc-transition';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import { workshopPackageTagsSchema } from '@daoyuan/domain/dymod/package-tags';
import { compareBinaryText } from '@daoyuan/domain/resolution';
import {
  packageReleasePrivateDataSchema,
  type PackageReleasePrivateData,
  type PublicationBuildData,
} from '@daoyuan/publication/domain';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  workshopPackageReleaseAssets,
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseEntries,
  workshopPackageReleaseLineage,
  workshopPackageReleaseRelations,
  workshopPackageReleases,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPublicationAttempts,
  workshopPublicationBuilds,
  workshopPrivateImageObjects,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissionLineage,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';

import {
  publicationCanonicalHash,
  publicationCanonicalIdentity,
} from '../canonical';
import type {
  CompletePublicationFinalizationRecord,
  CompletePublicationFinalizationResult,
  MaterializeReleaseRecord,
  MaterializeReleaseResult,
  PublicationPersistenceResult,
  VerifiedPublicationEnvelope,
} from '../persistence';

import { decodeBuildEnvelope } from './artifact-build';
import {
  canonicalEqual,
  decodePlanEnvelope,
  exactFence,
  failure,
  hasLiveFence,
  iso,
  lockAttempt,
  lockPublication,
  mapObject,
  success,
  type AttemptRow,
  type ObjectRow,
  type PublicationRow,
} from './shared';

function sameReleaseReplay(
  row: typeof workshopPackageReleaseLineage.$inferSelect,
  release: PackageReleasePrivateData,
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
  publication: PublicationRow,
): boolean {
  const content = release.authoringSnapshot.data.content.data;
  const lineage = release.sourceLineage;
  const manifest = build.data.signedManifest;
  const buildWire = z.object({
    data: z.object({
      buildPlan: z.unknown(),
      signedManifest: z.object({ manifest: z.unknown() }),
    }),
  }).safeParse(build.envelope);
  if (!buildWire.success) return false;
  const persistedTags = workshopPackageTagsSchema.safeParse(row.tags);
  if (!persistedTags.success) return false;
  return row.releaseId === release.releaseId
    && row.releasePublicationId === release.releasePublicationId
    && row.buildId === build.data.buildId
    && row.approvalDecisionId === lineage.approvalDecisionId
    && row.submissionId === lineage.submissionId
    && row.packageRecordId === lineage.packageRecordId
    && row.workItemId === lineage.workItemId
    && row.snapshotId === lineage.snapshotId
    && row.snapshotHash === lineage.snapshotHash
    && row.validationRunId === lineage.validationRunId
    && row.rulesetVersion === lineage.rulesetVersion
    && row.reportHash === lineage.reportHash
    && row.contentHash === lineage.contentHash
    && row.packageId === lineage.packageId
    && row.version === lineage.version
    && row.displayName === content.package.displayName
    && row.summary === content.summary
    && canonicalEqual(persistedTags.data, content.tags)
    && row.baseReleaseId === lineage.baseReleaseId
    && row.environment === release.environment
    && canonicalEqual(row.buildPlanEnvelope, buildWire.data.data.buildPlan)
    && row.buildPlanHash === publication.inputHash
    && canonicalEqual(row.buildEnvelope, build.envelope)
    && row.buildHash === build.hash
    && row.buildProfileHash === build.data.buildProfileHash
    && row.authoringSnapshotHash === release.authoringSnapshotHash
    && canonicalEqual(
      row.manifestEnvelope,
      buildWire.data.data.signedManifest.manifest,
    )
    && row.manifestHash === manifest.sha256
    && row.manifestByteLength === manifest.byteLength
    && row.signatureAlgorithm === manifest.signature.algorithm
    && row.signingKeyId === manifest.signature.keyId
    && row.trustDomain === manifest.signature.trustDomain
    && row.artifactObjectId === release.artifact.objectId
    && row.artifactStore === 'private'
    && row.artifactStoreIdentity === release.artifact.storeIdentity
    && row.artifactPathname === release.artifact.pathname
    && row.artifactDownloadUrl === null
    && row.artifactEtag === release.artifact.etag
    && row.artifactSha256 === release.artifact.sha256
    && row.artifactByteLength === release.artifact.byteLength
    && row.artifactContentType === release.artifact.contentType
    && iso(row.publishedAt) === release.publishedAt;
}

async function sameReleaseProjectionReplay(
  transaction: WorkshopDatabaseTransaction,
  row: typeof workshopPackageReleaseLineage.$inferSelect,
  release: PackageReleasePrivateData,
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
  publication: PublicationRow,
): Promise<boolean> {
  if (!sameReleaseReplay(row, release, build, publication)) return false;

  const [authoringSnapshot] = await transaction.select().from(
    workshopPackageReleaseAuthoringSnapshots,
  ).where(and(
    eq(workshopPackageReleaseAuthoringSnapshots.releaseId, release.releaseId),
  )).for('update');
  if (
    !authoringSnapshot
    || authoringSnapshot.sourceSubmissionId !== release.sourceLineage.submissionId
    || authoringSnapshot.sourceContentHash !== release.sourceLineage.contentHash
    || !canonicalEqual(authoringSnapshot.snapshotEnvelope, release.authoringSnapshot)
    || authoringSnapshot.snapshotHash !== release.authoringSnapshotHash
    || iso(authoringSnapshot.createdAt) !== release.publishedAt
  ) return false;

  const relationRows = await transaction.select().from(
    workshopPackageReleaseRelations,
  ).where(eq(
    workshopPackageReleaseRelations.releaseId,
    release.releaseId,
  )).orderBy(
    asc(workshopPackageReleaseRelations.relationKind),
    asc(workshopPackageReleaseRelations.targetId),
  ).for('update');
  if (relationRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedRelations = relationRows.map((relation) => ({
    relationKind: relation.relationKind,
    targetKind: relation.targetKind,
    targetId: relation.targetId,
    targetPackageRecordId: relation.targetPackageRecordId,
    versionRange: relation.versionRange,
  })).sort((left, right) => {
    const leftKey = `${left.relationKind}\0${left.targetId}`;
    const rightKey = `${right.relationKind}\0${right.targetId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  const expectedRelations = [...release.relations].sort((left, right) => {
    const leftKey = `${left.relationKind}\0${left.targetId}`;
    const rightKey = `${right.relationKind}\0${right.targetId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  if (!canonicalEqual(persistedRelations, expectedRelations)) return false;

  const entryRows = await transaction.select().from(
    workshopPackageReleaseEntries,
  ).where(eq(
    workshopPackageReleaseEntries.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseEntries.entryId)).for('update');
  if (entryRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedEntries = entryRows.map((entry) => ({
    entryId: `entry_${entry.entryId}`,
    kind: entry.kind,
    orderGroup: entry.orderGroup,
    ordinal: entry.ordinal,
    archivePath: entry.archivePath,
    defaultEnabled: entry.defaultEnabled,
    contentHash: entry.contentHash,
    byteLength: entry.byteLength,
  }));
  const expectedEntries = [...release.entries].sort((left, right) => (
    left.entryId < right.entryId ? -1 : left.entryId > right.entryId ? 1 : 0
  ));
  if (!canonicalEqual(persistedEntries, expectedEntries)) return false;

  await transaction.select({
    assetId: workshopPackageReleaseAssets.assetId,
  }).from(
    workshopPackageReleaseAssets,
  ).where(eq(
    workshopPackageReleaseAssets.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseAssets.assetId)).for('update');
  const assetRows = await transaction.select().from(
    workshopPackageReleaseAssetLineage,
  ).where(eq(
    workshopPackageReleaseAssetLineage.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseAssetLineage.assetId));
  if (assetRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedAssets = assetRows.map((asset) => ({
    objectId: asset.objectId,
    publicStoreIdentity: asset.storeIdentity,
    pathname: asset.pathname,
    url: asset.url,
    downloadUrl: asset.downloadUrl,
    etag: asset.etag,
    assetId: `asset_${asset.assetId}`,
    label: asset.label,
    virtualPath: asset.virtualPath,
    normalizerVersion: asset.normalizerVersion,
    blobId: asset.blobId,
    sha256: asset.sha256,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    byteLength: asset.byteLength,
    blurDataURL: asset.blurDataUrl,
  }));
  const expectedAssets = [...release.assets].sort((left, right) => (
    left.assetId < right.assetId ? -1 : left.assetId > right.assetId ? 1 : 0
  )).map(({ contentType: _contentType, ...asset }) => asset);
  return canonicalEqual(persistedAssets, expectedAssets);
}

function sameVerifiedReleaseObjectInventory(
  release: PackageReleasePrivateData,
  rows: readonly ObjectRow[],
): PublicationPersistenceResult<boolean> {
  try {
    const ledgers = rows.map(mapObject);
    if (
      ledgers.length !== release.assets.length + 1
      || ledgers.some(({ status, destination, owner, environment }) => (
        status !== 'verified'
        || destination === null
        || owner.packageRecordId !== release.sourceLineage.packageRecordId
        || owner.packageId !== release.sourceLineage.packageId
        || owner.version !== release.sourceLineage.version
        || environment !== release.environment
      ))
      || ledgers.some((ledger) => (
        ledger.buildPlanHash !== release.build.data.buildPlanHash
        || ledger.objectInventoryHash !== release.build.data.objectInventoryHash
        || ledger.publicOrigin !== release.build.data.buildPlan.data.publicOrigin
      ))
    ) return success(false);

    const artifact = ledgers.find(({ object }) => object.kind === 'artifact');
    if (
      artifact === undefined
      || artifact.object.kind !== 'artifact'
      || artifact.destination?.store !== 'private'
      || artifact.objectId !== release.artifact.objectId
      || artifact.storeIdentity !== release.artifact.storeIdentity
      || artifact.pathname !== release.artifact.pathname
      || artifact.destination.etag !== release.artifact.etag
      || artifact.destination.contentType !== release.artifact.contentType
      || artifact.object.sha256 !== release.artifact.sha256
      || artifact.object.byteLength !== release.artifact.byteLength
    ) return success(false);

    const assetLedgers = new Map(ledgers.flatMap((ledger) => (
      ledger.object.kind === 'asset' ? [[ledger.objectId, ledger] as const] : []
    )));
    return success(assetLedgers.size === release.assets.length
      && release.assets.every((asset) => {
        const ledger = assetLedgers.get(asset.objectId);
        return ledger !== undefined
          && ledger.object.kind === 'asset'
          && ledger.destination?.store === 'public'
          && ledger.storeIdentity === asset.publicStoreIdentity
          && ledger.pathname === asset.pathname
          && ledger.destination.url === asset.url
          && ledger.destination.downloadUrl === asset.downloadUrl
          && ledger.destination.etag === asset.etag
          && ledger.destination.contentType === asset.contentType
          && ledger.object.assetId === asset.assetId
          && ledger.object.normalizerVersion === asset.normalizerVersion
          && ledger.object.blobId === asset.blobId
          && ledger.object.sha256 === asset.sha256
          && ledger.object.mimeType === asset.mimeType
          && ledger.object.width === asset.width
          && ledger.object.height === asset.height
          && ledger.object.byteLength === asset.byteLength
          && ledger.object.blurDataURL === asset.blurDataURL;
      }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
}

type ReleaseFinalizationContext = Readonly<{
  release: PackageReleasePrivateData;
  packages: readonly (typeof workshopPackages.$inferSelect)[];
  publication: PublicationRow;
  attempt: AttemptRow;
  objects: readonly ObjectRow[];
  existingRelease: typeof workshopPackageReleaseLineage.$inferSelect | null;
  build: VerifiedPublicationEnvelope<PublicationBuildData>;
}>;

type SubmissionPrivateImageReleasePlan = readonly Readonly<{
  privateObjectId: string;
}>[];

async function lockSubmissionPrivateImageReleasePlan(
  transaction: WorkshopDatabaseTransaction,
  release: PackageReleasePrivateData,
): Promise<PublicationPersistenceResult<SubmissionPrivateImageReleasePlan | null>> {
  const [submission] = await transaction.select({
    contentEnvelope: workshopSubmissionLineage.contentEnvelope,
    contentHash: workshopSubmissionLineage.contentHash,
    payloadBytes: workshopSubmissionLineage.payloadBytes,
  }).from(workshopSubmissionLineage).where(eq(
    workshopSubmissionLineage.submissionId,
    release.sourceLineage.submissionId,
  ));
  if (
    !submission?.contentEnvelope
    || submission.payloadBytes === null
    || submission.contentHash !== release.sourceLineage.contentHash
  ) return success(null);
  let submissionAssets: ReturnType<typeof submissionContentCodec.decode>['data']['assets'];
  try {
    if (!frozenRecordIdentityMatches(
      submission.contentEnvelope,
      publicationCanonicalIdentity(submission.contentEnvelope),
      { sha256: submission.contentHash, payloadBytes: submission.payloadBytes },
    )) return success(null);
    submissionAssets = submissionContentCodec.decode(submission.contentEnvelope).data.assets;
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const frozenPrivateAssets = Object.entries(submissionAssets).filter((entry): entry is [
    string,
    typeof entry[1] & Readonly<{
      source: Extract<typeof entry[1]['source'], { kind: 'draft_private' }>;
    }>,
  ] => entry[1].source.kind === 'draft_private');
  const references = await transaction.select({
    assetId: workshopSubmissionPrivateImageReferences.assetId,
    privateObjectId: workshopSubmissionPrivateImageReferences.privateObjectId,
    referenceBlobId: workshopSubmissionPrivateImageReferences.blobId,
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    environment: workshopPrivateImageObjects.environment,
    state: workshopPrivateImageObjects.state,
    objectBlobId: workshopPrivateImageObjects.blobId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    blurDataURL: workshopPrivateImageObjects.blurDataUrl,
    referenceCount: workshopPrivateImageObjects.referenceCount,
    mutableReferenceCount: workshopPrivateImageObjects.mutableReferenceCount,
    quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
  }).from(workshopSubmissionPrivateImageReferences).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopSubmissionPrivateImageReferences.privateObjectId,
    ),
  ).where(eq(
    workshopSubmissionPrivateImageReferences.submissionId,
    release.sourceLineage.submissionId,
  )).orderBy(
    asc(workshopPrivateImageObjects.privateObjectId),
    asc(workshopSubmissionPrivateImageReferences.assetId),
  ).for('update', { of: workshopPrivateImageObjects });
  if (references.length !== frozenPrivateAssets.length) return success(null);

  const referenceByAssetId = new Map(references.map((reference) => (
    [`asset_${reference.assetId}`, reference]
  )));
  const publicAssetById = new Map(release.assets.map((asset) => (
    [asset.assetId, asset]
  )));
  for (const [assetId, frozenAsset] of frozenPrivateAssets) {
    const reference = referenceByAssetId.get(assetId);
    const publicAsset = publicAssetById.get(assetId);
    const objectMetadata = reference
      ? normalizedPrivateImageMetadataSchemaV1.safeParse({
          normalizerVersion: reference.normalizerVersion,
          blobId: reference.objectBlobId,
          sha256: reference.sha256,
          mimeType: reference.mimeType,
          width: reference.width,
          height: reference.height,
          byteLength: reference.byteLength,
          blurDataURL: reference.blurDataURL,
        })
      : null;
    if (
      !reference
      || !publicAsset
      || frozenAsset.blobId !== frozenAsset.source.blobId
      || reference.privateObjectId !== frozenAsset.source.privateObjectId
      || reference.referenceBlobId !== frozenAsset.source.blobId
      || reference.packageRecordId !== release.sourceLineage.packageRecordId
      || reference.environment !== release.environment
      || reference.environment !== frozenAsset.source.environment
      || reference.state !== 'active'
      || reference.objectBlobId !== frozenAsset.source.blobId
      || reference.referenceCount <= reference.mutableReferenceCount
      || reference.quotaReleasedAt !== null
      || objectMetadata === null
      || !objectMetadata.success
      || !sameNormalizedPrivateImageMetadata(
        frozenAsset.source,
        objectMetadata.data,
      )
      || !sameNormalizedPrivateImageMetadata(frozenAsset.source, publicAsset)
    ) return success(null);
  }
  return success(Object.freeze(references.map(({ privateObjectId }) => (
    Object.freeze({ privateObjectId })
  ))));
}

async function releaseSubmissionPrivateImageOwners(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  plan: SubmissionPrivateImageReleasePlan,
): Promise<readonly string[]> {
  if (plan.length === 0) return Object.freeze([]);
  const deleted = await transaction.delete(
    workshopSubmissionPrivateImageReferences,
  ).where(eq(
    workshopSubmissionPrivateImageReferences.submissionId,
    submissionId,
  )).returning({
    privateObjectId: workshopSubmissionPrivateImageReferences.privateObjectId,
  });
  if (deleted.length !== plan.length) {
    throw new Error('Workshop successful Submission private owners changed');
  }

  const privateObjectIds = plan.map(({ privateObjectId }) => privateObjectId);
  const objects = await transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    state: workshopPrivateImageObjects.state,
    referenceCount: workshopPrivateImageObjects.referenceCount,
    unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
  }).from(workshopPrivateImageObjects).where(inArray(
    workshopPrivateImageObjects.privateObjectId,
    privateObjectIds,
  )).orderBy(asc(workshopPrivateImageObjects.privateObjectId)).for('update');
  if (objects.length !== privateObjectIds.length) {
    throw new Error('Workshop successful Submission private objects changed');
  }

  const cleanupOutboxIds: string[] = [];
  for (const object of objects) {
    if (object.state !== 'active') {
      throw new Error('Workshop successful Submission private object is not active');
    }
    if (object.referenceCount > 0) {
      if (object.unreferencedAt !== null) {
        throw new Error('Workshop retained private object has an invalid tombstone');
      }
      continue;
    }
    if (object.unreferencedAt === null) {
      throw new Error('Workshop released private object has no unreferenced time');
    }
    const pendingDelete = await transitionDisposablePrivateImageToPendingDelete(
      transaction,
      object.privateObjectId,
      object.unreferencedAt,
    );
    if (!pendingDelete) {
      throw new Error('Workshop successful Submission private object could not enter GC');
    }
    const scheduled = await scheduleAssetGcCleanup(transaction, {
      outboxId: uuidV7(),
      privateObjectId: pendingDelete.privateObjectId,
      availableAt: pendingDelete.pendingDeleteAt,
    });
    cleanupOutboxIds.push(scheduled.outboxId);
  }
  return Object.freeze(cleanupOutboxIds);
}

/** Acquires the shared package -> publication -> attempt -> object -> release -> build lock order. */
async function lockReleaseFinalizationContext(
  transaction: WorkshopDatabaseTransaction,
  record: MaterializeReleaseRecord,
): Promise<PublicationPersistenceResult<ReleaseFinalizationContext>> {
  let release: PackageReleasePrivateData;
  try {
    release = packageReleasePrivateDataSchema.parse(record.release);
    if (publicationCanonicalHash(release.authoringSnapshot) !== release.authoringSnapshotHash) {
      return failure('data_integrity');
    }
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const targetPackageRecordIds = release.relations.flatMap((relation) => (
    relation.targetKind === 'package' ? [relation.targetPackageRecordId] : []
  ));
  const packageRecordIds = [...new Set([
    release.sourceLineage.packageRecordId,
    ...targetPackageRecordIds,
  ])].sort(compareBinaryText);
  const packages = await transaction.select().from(workshopPackages).where(inArray(
    workshopPackages.packageRecordId,
    packageRecordIds,
  )).orderBy(asc(workshopPackages.packageRecordId)).for('update');
  if (packages.length !== packageRecordIds.length) return failure('not_found');
  const packageByRecord = new Map(packages.map((row) => [row.packageRecordId, row]));
  if (
    packageByRecord.get(release.sourceLineage.packageRecordId)?.packageId
      !== release.sourceLineage.packageId
    || release.relations.some((relation) => relation.targetKind === 'package' && (
      packageByRecord.get(relation.targetPackageRecordId)?.packageId !== relation.targetId
    ))
  ) return failure('state_conflict');

  const publication = await lockPublication(transaction, record.fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(
    transaction,
    record.fence.releasePublicationId,
    record.fence.attemptId,
  );
  if (!attempt) return failure('not_found');
  await transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(
    workshopReleasePublicationObjects,
  ).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    record.fence.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)).for('update');
  const objects = await transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    record.fence.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal));
  const [lockedExistingRelease] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(
    workshopPackageReleases,
  ).where(eq(
    workshopPackageReleases.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update');
  const [existingRelease] = lockedExistingRelease
    ? await transaction.select().from(workshopPackageReleaseLineage).where(eq(
        workshopPackageReleaseLineage.releaseId,
        lockedExistingRelease.releaseId,
      ))
    : [];
  if (lockedExistingRelease && !existingRelease) return failure('data_integrity');
  const [persistedBuildRow] = await transaction.select().from(
    workshopPublicationBuilds,
  ).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update');
  let build: VerifiedPublicationEnvelope<PublicationBuildData>;
  try {
    if (!persistedBuildRow) return failure('data_integrity');
    build = decodeBuildEnvelope(persistedBuildRow);
    const plan = decodePlanEnvelope(publication);
    const buildWire = z.object({
      data: z.object({ buildPlan: z.unknown() }),
    }).parse(build.envelope);
    if (
      !canonicalEqual(build.data, release.build.data)
      || !canonicalEqual(plan.envelope, buildWire.data.buildPlan)
      || build.data.buildPlanHash !== publication.inputHash
      || publication.plannedReleaseId !== release.releaseId
      || attempt.generation !== record.fence.generation
      || attempt.workflowRunId !== record.fence.workflowRunId
    ) return failure('data_integrity');
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  return success(Object.freeze({
    release,
    packages,
    publication,
    attempt,
    objects,
    existingRelease: existingRelease ?? null,
    build,
  }));
}

export async function materializeRelease(
  transaction: WorkshopDatabaseTransaction,
  record: MaterializeReleaseRecord,
): Promise<PublicationPersistenceResult<MaterializeReleaseResult>> {
  const context = await lockReleaseFinalizationContext(transaction, record);
  if (!context.ok) return context;
  return materializeVerifiedRelease(transaction, context.value);
}

async function materializeVerifiedRelease(
  transaction: WorkshopDatabaseTransaction,
  context: ReleaseFinalizationContext,
): Promise<PublicationPersistenceResult<MaterializeReleaseResult>> {
  const {
    release,
    packages,
    publication,
    objects,
    existingRelease,
    build: persistedBuild,
  } = context;
  const inventory = sameVerifiedReleaseObjectInventory(release, objects);
  if (!inventory.ok) return inventory;
  if (!inventory.value) return failure('data_integrity');
  if (existingRelease) {
    return await sameReleaseProjectionReplay(
      transaction,
      existingRelease,
      release,
      persistedBuild,
      publication,
    )
      ? success(Object.freeze({ releaseId: existingRelease.releaseId, changed: false }))
      : failure('data_integrity');
  }
  const sourcePackage = packages.find(({ packageRecordId }) => (
    packageRecordId === release.sourceLineage.packageRecordId
  ));
  if (sourcePackage === undefined) return failure('data_integrity');
  if (sourcePackage.deletedAt !== null) return failure('state_conflict');

  const build = release.build.data;
  const lineage = release.sourceLineage;
  const content = release.authoringSnapshot.data.content.data;
  const manifest = build.signedManifest;
  const artifactObjectRow = objects.find(({ kind }) => kind === 'artifact');
  if (
    artifactObjectRow?.store !== 'private'
    || artifactObjectRow.url === null
    || artifactObjectRow.downloadUrl !== null
  ) return failure('data_integrity');
  await transaction.insert(workshopPackageReleases).values({
    releaseId: release.releaseId,
    releasePublicationId: release.releasePublicationId,
    buildId: build.buildId,
    packageRecordId: lineage.packageRecordId,
    contentHash: lineage.contentHash,
    version: lineage.version,
    displayName: content.package.displayName,
    summary: content.summary,
    tags: content.tags,
    baseReleaseId: lineage.baseReleaseId,
    environment: release.environment,
    manifestEnvelope: manifest.manifest,
    manifestHash: manifest.sha256,
    manifestByteLength: manifest.byteLength,
    signatureAlgorithm: manifest.signature.algorithm,
    signingKeyId: manifest.signature.keyId,
    trustDomain: manifest.signature.trustDomain,
    artifactObjectId: release.artifact.objectId,
    publishedAt: new Date(release.publishedAt),
  });
  await transaction.insert(workshopPackageReleaseAuthoringSnapshots).values({
    releaseId: release.releaseId,
    sourceSubmissionId: lineage.submissionId,
    sourceContentHash: lineage.contentHash,
    snapshotEnvelope: release.authoringSnapshot,
    snapshotHash: release.authoringSnapshotHash,
    createdAt: new Date(release.publishedAt),
  });
  // The release retains its authoring resources, so later versions inherit
  // the same private objects without copying them.
  await insertFrozenEntryContentReferences(
    transaction,
    { kind: 'release', releaseId: release.releaseId },
    lineage.packageRecordId,
    collectDraftEntryContentSources(content),
  );
  if (release.relations.length > 0) {
    await transaction.insert(workshopPackageReleaseRelations).values(
      release.relations.map((relation) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        relationKind: relation.relationKind,
        targetKind: relation.targetKind,
        targetId: relation.targetId,
        targetPackageRecordId: relation.targetPackageRecordId,
        versionRange: relation.versionRange,
      })),
    );
  }
  if (release.entries.length > 0) {
    await transaction.insert(workshopPackageReleaseEntries).values(
      release.entries.map((entry) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        entryId: entry.entryId.slice('entry_'.length),
        kind: entry.kind,
        orderGroup: entry.orderGroup,
        ordinal: entry.ordinal,
        archivePath: entry.archivePath,
        defaultEnabled: entry.defaultEnabled,
        contentHash: entry.contentHash,
        byteLength: entry.byteLength,
      })),
    );
  }
  if (release.assets.length > 0) {
    await transaction.insert(workshopPackageReleaseAssets).values(
      release.assets.map((asset) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        assetId: asset.assetId.slice('asset_'.length),
        objectId: asset.objectId,
        label: asset.label,
        virtualPath: asset.virtualPath,
      })),
    );
  }
  return success(Object.freeze({ releaseId: release.releaseId, changed: true }));
}

export async function completeFinalization(
  transaction: WorkshopDatabaseTransaction,
  record: CompletePublicationFinalizationRecord,
): Promise<PublicationPersistenceResult<CompletePublicationFinalizationResult>> {
  const context = await lockReleaseFinalizationContext(transaction, record);
  if (!context.ok) return context;
  const {
    release,
    publication,
    objects,
    existingRelease,
    build,
  } = context.value;
  if (!existingRelease) return failure('state_conflict');
  const inventory = sameVerifiedReleaseObjectInventory(release, objects);
  if (!inventory.ok) return inventory;
  if (!inventory.value) return failure('data_integrity');
  if (!await sameReleaseProjectionReplay(
    transaction,
    existingRelease,
    release,
    build,
    publication,
  )) return failure('data_integrity');

  return completeVerifiedFinalization(transaction, record, context.value);
}

/** Used only while the exact release and its publication rows remain locked. */
async function completeVerifiedFinalization(
  transaction: WorkshopDatabaseTransaction,
  record: CompletePublicationFinalizationRecord,
  context: ReleaseFinalizationContext,
): Promise<PublicationPersistenceResult<CompletePublicationFinalizationResult>> {
  const { release, packages, publication, attempt } = context;
  const sourcePackage = packages.find(({ packageRecordId }) => (
    packageRecordId === release.sourceLineage.packageRecordId
  ));
  if (sourcePackage === undefined) return failure('data_integrity');

  const [workflow] = await transaction.select().from(
    workshopPackageVersionWorkflows,
  ).where(and(
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      release.sourceLineage.packageRecordId,
    ),
    eq(workshopPackageVersionWorkflows.workItemId, release.sourceLineage.workItemId),
  )).for('update');
  if (!workflow) return failure('not_found');

  const [quotaAllocation] = await transaction.select({
    workItemId: workshopUnpublishedQuotaAllocations.workItemId,
  }).from(workshopUnpublishedQuotaAllocations).where(eq(
    workshopUnpublishedQuotaAllocations.packageRecordId,
    release.sourceLineage.packageRecordId,
  )).for('update');

  if (publication.status === 'succeeded') {
    const [retainedPrivateOwner] = await transaction.select({
      assetId: workshopSubmissionPrivateImageReferences.assetId,
    }).from(workshopSubmissionPrivateImageReferences).where(eq(
      workshopSubmissionPrivateImageReferences.submissionId,
      release.sourceLineage.submissionId,
    )).limit(1);
    return attempt.status === 'succeeded'
      && workflow.status === 'published'
      && sourcePackage.firstPublishedAt !== null
      && quotaAllocation === undefined
      && retainedPrivateOwner === undefined
      ? success(Object.freeze({
          releaseId: release.releaseId,
          changed: false,
          cleanupOutboxIds: Object.freeze([]),
        }))
      : failure('data_integrity');
  }
  if (
    sourcePackage.deletedAt !== null
    || workflow.status !== 'approved'
    || quotaAllocation?.workItemId !== workflow.workItemId
  ) return failure('state_conflict');
  if (
    !exactFence(publication, record.fence)
    || !await hasLiveFence(transaction, record.fence)
    || attempt.status !== 'running'
    || attempt.generation !== record.fence.generation
    || attempt.workflowRunId !== record.fence.workflowRunId
    || publication.plannedReleaseId !== release.releaseId
  ) return failure('fence_lost');

  const privateImageReleasePlan = await lockSubmissionPrivateImageReleasePlan(
    transaction,
    release,
  );
  if (!privateImageReleasePlan.ok) return privateImageReleasePlan;
  if (privateImageReleasePlan.value === null) return failure('data_integrity');

  const lineage = release.sourceLineage;
  const publishedAt = new Date(release.publishedAt);
  const [packageUpdated] = await transaction.update(workshopPackages).set({
    firstPublishedAt: sql`coalesce(${workshopPackages.firstPublishedAt}, ${publishedAt})`,
    // Availability may have changed while this publication was running. Never
    // move the aggregate clock behind that later authority transition.
    updatedAt: sql`greatest(${workshopPackages.updatedAt}, ${publishedAt})`,
  }).where(and(
    eq(workshopPackages.packageRecordId, lineage.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).returning({ packageRecordId: workshopPackages.packageRecordId });
  const [workflowUpdated] = await transaction.update(workshopPackageVersionWorkflows).set({
    status: 'published',
    completedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPackageVersionWorkflows.packageRecordId, lineage.packageRecordId),
    eq(workshopPackageVersionWorkflows.workItemId, lineage.workItemId),
    eq(workshopPackageVersionWorkflows.status, 'approved'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
  const [publicationUpdated] = await transaction.update(workshopReleasePublications).set({
    status: 'succeeded',
    activeAttemptId: null,
    activeWorkflowRunId: null,
    leaseAcquiredAt: null,
    leaseRenewedAt: null,
    leaseExpiresAt: null,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, record.fence.releasePublicationId),
    eq(workshopReleasePublications.status, 'running'),
    eq(workshopReleasePublications.activeAttemptId, record.fence.attemptId),
    eq(workshopReleasePublications.activeWorkflowRunId, record.fence.workflowRunId),
    eq(workshopReleasePublications.leaseGeneration, record.fence.generation),
    sql`${workshopReleasePublications.leaseExpiresAt} > statement_timestamp()`,
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
  const [attemptUpdated] = await transaction.update(workshopPublicationAttempts).set({
    status: 'succeeded',
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.fence.attemptId),
    eq(workshopPublicationAttempts.status, 'running'),
    eq(workshopPublicationAttempts.workflowRunId, record.fence.workflowRunId),
    eq(workshopPublicationAttempts.generation, record.fence.generation),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  if (
    !packageUpdated
    || !workflowUpdated
    || !publicationUpdated
    || !attemptUpdated
  ) {
    throw new Error('Workshop publication finalization lost a locked invariant');
  }
  const cleanupOutboxIds = await releaseSubmissionPrivateImageOwners(
    transaction,
    lineage.submissionId,
    privateImageReleasePlan.value,
  );
  const [quotaReleased] = await transaction.delete(
    workshopUnpublishedQuotaAllocations,
  ).where(and(
    eq(workshopUnpublishedQuotaAllocations.packageRecordId, lineage.packageRecordId),
    eq(workshopUnpublishedQuotaAllocations.workItemId, lineage.workItemId),
  )).returning({ packageRecordId: workshopUnpublishedQuotaAllocations.packageRecordId });
  if (
    !quotaReleased
  ) {
    throw new Error('Workshop publication finalization lost a locked invariant');
  }
  return success(Object.freeze({
    releaseId: release.releaseId,
    changed: true,
    cleanupOutboxIds,
  }));
}

/**
 * Keeps the verified context inside this transaction/call. The callback may
 * finalize Registry ledgers only; it must not mutate core publication rows.
 * The caller must unwrap a failed result so the enclosing transaction rolls back.
 */
export async function finalizeReleasePostCas<RegistryResult>(
  transaction: WorkshopDatabaseTransaction,
  record: MaterializeReleaseRecord,
  finalizeRegistry: () => Promise<RegistryResult>,
): Promise<PublicationPersistenceResult<Readonly<{
  materialized: MaterializeReleaseResult;
  registry: RegistryResult;
  completed: CompletePublicationFinalizationResult;
}>>> {
  const context = await lockReleaseFinalizationContext(transaction, record);
  if (!context.ok) return context;
  const materialized = await materializeVerifiedRelease(transaction, context.value);
  if (!materialized.ok) return materialized;
  const registry = await finalizeRegistry();
  // materializeVerifiedRelease either inserted these exact locked facts or
  // verified an existing release in full. Neither path needs a second decode.
  const completed = await completeVerifiedFinalization(transaction, record, context.value);
  if (!completed.ok) return completed;
  return success({ materialized: materialized.value, registry, completed: completed.value });
}
