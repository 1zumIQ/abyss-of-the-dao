import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';

import {
  normalizedPrivateImageMetadataSchemaV2,
  type NormalizedPrivateImageMetadata,
} from '@/modules/assets/domain';
import { trustedCatalogSnapshotCodec } from '@/modules/resolution/domain';
import {
  privateStoreIdentityForEnvironment,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  type PublicationObjectLedgerDataV2,
} from '@/modules/publication/domain';
import {
  submissionContentCodec,
  validationAssetSourceSchemaV1,
  type ValidationAssetSourceV1,
  type ValidationSnapshotDataV1,
} from '@/modules/validation/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { decodeValidationSnapshot } from '@/modules/validation/server';
import type { ServerOwnedBlobPathname } from '@/platform/blob';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleases,
  workshopPrivateImageObjects,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
  workshopSubmissionLineage,
  workshopValidationSnapshots,
} from '@/platform/database/schema';

import { publicationCanonicalIdentity } from '../canonical';
import type {
  PublicationAssetTask,
  PublicationAssetWorkInventory,
  PublicationFence,
  PublicationObjectPlanResult,
  PublicationObjectVerificationRecord,
  PublicationObjectWriteRecord,
  PublicationPersistenceResult,
  PublicationPlanningRead,
  PublicationResolvedAssetSource,
} from '../persistence';
import {
  canonicalEqual,
  decodePlan,
  decodePlanEnvelope,
  exactFence,
  failure,
  hasLiveFence,
  lockPublication,
  mapObject,
  success,
  type ObjectRow,
  type PublicationRow,
} from './shared';

function metadataFromSource(source: ValidationSnapshotDataV1['assetSources'][string]) {
  return {
    normalizerVersion: source.normalizerVersion,
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
  } satisfies Omit<NormalizedPrivateImageMetadata, 'blurDataURL'>;
}
export function sameMetadata(
  expected: Omit<NormalizedPrivateImageMetadata, 'blurDataURL'>,
  actual: Readonly<{
    normalizerVersion: string;
    blobId: string;
    sha256: string;
    mimeType: string;
    width: number;
    height: number;
    byteLength: number;
  }>,
): boolean {
  return expected.normalizerVersion === actual.normalizerVersion
    && expected.blobId === actual.blobId
    && expected.sha256 === actual.sha256
    && expected.mimeType === actual.mimeType
    && expected.width === actual.width
    && expected.height === actual.height
    && expected.byteLength === actual.byteLength;
}

function currentMetadata(
  actual: Readonly<{
    normalizerVersion: string;
    blobId: string;
    sha256: string;
    mimeType: string;
    width: number;
    height: number;
    byteLength: number;
    blurDataUrl: string;
  }>,
): NormalizedPrivateImageMetadata {
  return normalizedPrivateImageMetadataSchemaV2.parse({
    normalizerVersion: actual.normalizerVersion,
    blobId: actual.blobId,
    sha256: actual.sha256,
    mimeType: actual.mimeType,
    width: actual.width,
    height: actual.height,
    byteLength: actual.byteLength,
    blurDataURL: actual.blurDataUrl,
  });
}

async function resolveAssetSource(
  transaction: WorkshopDatabaseTransaction,
  snapshot: ValidationSnapshotDataV1,
  assetId: string,
): Promise<PublicationResolvedAssetSource | null> {
  const frozen = snapshot.assetSources[assetId];
  if (!frozen) return null;
  return resolveFrozenAssetSource(
    transaction,
    snapshot.packageRecordId,
    assetId,
    frozen,
  );
}

async function resolveFrozenAssetSource(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  assetId: string,
  frozen: ValidationAssetSourceV1,
): Promise<PublicationResolvedAssetSource | null> {
  const metadata = metadataFromSource(frozen);
  if (frozen.kind === 'draft_private') {
    const [row] = await transaction.select({
      packageRecordId: workshopPrivateImageObjects.packageRecordId,
      privateObjectId: workshopPrivateImageObjects.privateObjectId,
      environment: workshopPrivateImageObjects.environment,
      state: workshopPrivateImageObjects.state,
      pathname: workshopPrivateImageObjects.pathname,
      etag: workshopPrivateImageObjects.etag,
      normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
      blobId: workshopPrivateImageObjects.blobId,
      sha256: workshopPrivateImageObjects.sha256,
      mimeType: workshopPrivateImageObjects.mimeType,
      width: workshopPrivateImageObjects.width,
      height: workshopPrivateImageObjects.height,
      byteLength: workshopPrivateImageObjects.byteLength,
      blurDataUrl: workshopPrivateImageObjects.blurDataUrl,
    }).from(workshopPrivateImageObjects).where(and(
      eq(workshopPrivateImageObjects.privateObjectId, frozen.privateObjectId),
      eq(workshopPrivateImageObjects.packageRecordId, packageRecordId),
    ));
    if (
      !row
      || row.state !== 'active'
      || row.etag === null
      || row.environment !== frozen.environment
      || !sameMetadata(metadata, row)
    ) return null;
    return Object.freeze({
      assetId,
      sourceKind: 'draft_private',
      environment: row.environment,
      access: 'private',
      pathname: row.pathname as ServerOwnedBlobPathname,
      etag: row.etag,
      metadata: currentMetadata(row),
    });
  }

  const [row] = await transaction.select({
    releaseId: workshopPackageReleaseAssetLineage.releaseId,
    packageRecordId: workshopPackageReleaseAssetLineage.packageRecordId,
    assetRecordId: workshopPackageReleaseAssetLineage.assetId,
    pathname: workshopPackageReleaseAssetLineage.pathname,
    etag: workshopPackageReleaseAssetLineage.etag,
    normalizerVersion: workshopPackageReleaseAssetLineage.normalizerVersion,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    sha256: workshopPackageReleaseAssetLineage.sha256,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
    blurDataUrl: workshopPackageReleaseAssetLineage.blurDataUrl,
    environment: workshopPackageReleases.environment,
  }).from(workshopPackageReleaseAssetLineage).innerJoin(
    workshopPackageReleases,
    and(
      eq(workshopPackageReleases.releaseId, workshopPackageReleaseAssetLineage.releaseId),
      eq(
        workshopPackageReleases.packageRecordId,
        workshopPackageReleaseAssetLineage.packageRecordId,
      ),
    ),
  ).where(and(
    eq(workshopPackageReleaseAssetLineage.releaseId, frozen.releaseId),
    eq(workshopPackageReleaseAssetLineage.packageRecordId, packageRecordId),
    eq(workshopPackageReleaseAssetLineage.assetId, assetId.slice('asset_'.length)),
  ));
  if (
    !row
    || row.releaseId !== frozen.releaseId
    || `asset_${row.assetRecordId}` !== frozen.assetId
    || row.environment !== frozen.environment
    || row.etag === null
    || row.normalizerVersion === null
    || row.blobId === null
    || row.sha256 === null
    || row.width === null
    || row.height === null
    || row.byteLength === null
    || row.blurDataUrl === null
  ) return null;
  const current = {
    normalizerVersion: row.normalizerVersion,
    blobId: row.blobId,
    sha256: row.sha256,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    byteLength: row.byteLength,
    blurDataUrl: row.blurDataUrl,
  };
  if (!sameMetadata(metadata, current)) return null;
  return Object.freeze({
    assetId,
    sourceKind: 'inherited_release',
    environment: row.environment,
    access: 'public',
    pathname: row.pathname as ServerOwnedBlobPathname,
    etag: row.etag,
    metadata: currentMetadata(current),
  });
}

export async function readPlanning(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationPlanningRead>> {
  const publication = await lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (!exactFence(publication, fence) || !await hasLiveFence(transaction, fence)) {
    return failure('fence_lost');
  }
  try {
    const buildPlan = decodePlanEnvelope(publication);
    const [[submission], [snapshot]] = await Promise.all([
      transaction.select().from(workshopSubmissionLineage).where(eq(
        workshopSubmissionLineage.submissionId,
        publication.submissionId,
      )),
      transaction.select().from(workshopValidationSnapshots).where(eq(
        workshopValidationSnapshots.snapshotId,
        publication.snapshotId,
      )),
    ]);
    if (
      !submission
      || !snapshot
      || submission.contentEnvelope === null
      || submission.payloadBytes === null
      || submission.contentHash !== publication.contentHash
      || snapshot.snapshotHash !== publication.snapshotHash
    ) return failure('data_integrity');
    const submissionIdentity = publicationCanonicalIdentity(submission.contentEnvelope);
    if (
      submission.contentHash !== submissionIdentity.sha256
      || submission.payloadBytes !== submissionIdentity.payloadBytes
    ) return failure('data_integrity');
    const submissionContent = submissionContentCodec.decode(
      submission.contentEnvelope,
    ).data;
    const validationSnapshot = decodeValidationSnapshot(
      snapshot.contentEnvelope,
      {
        snapshotHash: snapshot.snapshotHash,
        payloadBytes: snapshot.payloadBytes,
      },
    ).envelope.data;
    const approvalCatalog = trustedCatalogSnapshotCodec.decode(
      buildPlan.data.approvalCatalog,
    ).data;
    if (
      submissionContent.package.id !== publication.packageId
      || submissionContent.package.version !== publication.version
      || validationSnapshot.packageRecordId !== publication.packageRecordId
      || validationSnapshot.packageId !== publication.packageId
      || validationSnapshot.workItemId !== publication.workItemId
    ) return failure('data_integrity');

    const assetIds = Object.keys(submissionContent.assets).sort();
    const assets: PublicationResolvedAssetSource[] = [];
    for (const assetId of assetIds) {
      const source = await resolveAssetSource(transaction, validationSnapshot, assetId);
      if (!source || source.metadata.blobId !== submissionContent.assets[assetId]?.blobId) {
        return failure('data_integrity');
      }
      assets.push(source);
    }
    return success(Object.freeze({
      buildPlan,
      submissionContent: Object.freeze({
        data: submissionContent,
        envelope: submission.contentEnvelope,
        hash: submission.contentHash,
        payloadBytes: submission.payloadBytes,
      }),
      trustedCatalog: approvalCatalog,
      assets: Object.freeze(assets),
    }));
  } catch {
    return failure('data_integrity');
  }
}

function samePlannedObject(
  existing: PublicationObjectLedgerDataV2,
  planned: Readonly<{
    ordinal: number;
    pathname: string;
    object: PublicationObjectLedgerDataV2['object'];
  }>,
): boolean {
  if (
    existing.ordinal !== planned.ordinal
    || existing.pathname !== planned.pathname
    || existing.object.kind !== planned.object.kind
  ) return false;

  if (planned.object.kind === 'asset') {
    return existing.object.kind === 'asset'
      && canonicalEqual(existing.object, planned.object);
  }

  // Artifact bytes are intentionally unknown when the inventory is sealed.
  // A later build refines this same ledger row with its hash and byte length;
  // that refinement is not a new object plan. Only the planner's placeholder
  // is valid as a replay candidate, while the decoded persisted ledger already
  // guarantees that its artifact identity is either absent or fully frozen.
  return existing.object.kind === 'artifact'
    && planned.object.sha256 === null
    && planned.object.byteLength === null;
}

export async function planObjects(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    fence: PublicationFence;
    objectInventoryHash: string;
    objects: readonly Readonly<{
      objectId: string;
      ordinal: number;
      pathname: ServerOwnedBlobPathname;
      object: PublicationObjectLedgerDataV2['object'];
    }>[];
    plannedAt: string;
  }>,
): Promise<PublicationPersistenceResult<PublicationObjectPlanResult>> {
  const publication = await lockPublication(
    transaction,
    record.fence.releasePublicationId,
  );
  if (!publication) return failure('not_found');
  if (
    !exactFence(publication, record.fence)
    || !await hasLiveFence(transaction, record.fence)
  ) return failure('fence_lost');
  let plan;
  try {
    plan = decodePlan(publication);
  } catch {
    return failure('data_integrity');
  }

  await transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(
    workshopReleasePublicationObjects,
  ).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)).for('update');
  const existingRows = await transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal));
  if (publication.objectPlanSealedAt !== null) {
    try {
      const objects = Object.freeze(existingRows.map(mapObject));
      if (
        publication.objectPlanHash !== record.objectInventoryHash
        || publication.objectPlanCount !== record.objects.length
        || objects.length !== record.objects.length
        || objects.some((object, index) => !samePlannedObject(object, record.objects[index]!))
      ) return failure('object_conflict');
      return success(Object.freeze({
        objectInventoryHash: record.objectInventoryHash,
        objects,
      }));
    } catch {
      return failure('data_integrity');
    }
  }
  if (existingRows.length !== 0 || record.objects.length === 0) {
    return failure('state_conflict');
  }

  for (const object of record.objects) {
    const descriptor = object.object;
    await transaction.insert(workshopReleasePublicationObjects).values({
      objectId: object.objectId,
      releasePublicationId: publication.releasePublicationId,
      ordinal: object.ordinal,
      buildPlanHash: publication.inputHash,
      objectInventoryHash: record.objectInventoryHash,
      packageRecordId: publication.packageRecordId,
      version: publication.version,
      kind: descriptor.kind,
      assetId: descriptor.kind === 'asset'
        ? descriptor.assetId.slice('asset_'.length)
        : null,
      environment: plan.environment,
      store: descriptor.kind === 'artifact' ? 'private' : 'public',
      storeIdentity: descriptor.kind === 'artifact'
        ? privateStoreIdentityForEnvironment(plan.environment)
        : plan.publicStoreIdentity,
      publicOrigin: plan.publicOrigin,
      pathname: publicationObjectPathnameSchema.parse(object.pathname),
      blobId: descriptor.kind === 'asset' ? descriptor.blobId : null,
      sha256: descriptor.sha256,
      byteLength: descriptor.byteLength,
      normalizerVersion: descriptor.kind === 'asset'
        ? descriptor.normalizerVersion
        : null,
      mimeType: descriptor.kind === 'asset'
        ? descriptor.mimeType
        : 'application/octet-stream',
      width: descriptor.kind === 'asset' ? descriptor.width : null,
      height: descriptor.kind === 'asset' ? descriptor.height : null,
      blurDataUrl: descriptor.kind === 'asset'
        ? descriptor.blurDataURL
        : null,
      status: 'planned',
      updatedByAttemptId: record.fence.attemptId,
      updatedByGeneration: record.fence.generation,
      updatedByWorkflowRunId: record.fence.workflowRunId,
      createdAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    });
  }
  const [sealed] = await transaction.update(workshopReleasePublications).set({
    objectPlanCount: record.objects.length,
    objectPlanHash: record.objectInventoryHash,
    objectPlanSealedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, publication.releasePublicationId),
    isNull(workshopReleasePublications.objectPlanSealedAt),
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
  if (!sealed) return failure('fence_lost');
  const rows = await transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal));
  try {
    return success(Object.freeze({
      objectInventoryHash: record.objectInventoryHash,
      objects: Object.freeze(rows.map(mapObject)),
    }));
  } catch {
    return failure('data_integrity');
  }
}

export async function listAssetTasks(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  objectIds?: readonly string[],
): Promise<PublicationPersistenceResult<readonly PublicationAssetTask[]>> {
  const publication = await requireSealedLivePublication(transaction, fence);
  if (!publication.ok) return publication;
  if (objectIds?.length === 0) return success(Object.freeze([]));
  const rows = await transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(and(
    eq(workshopReleasePublicationObjectLineage.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjectLineage.kind, 'asset'),
    inArray(workshopReleasePublicationObjectLineage.status, ['planned', 'written']),
    ...(objectIds === undefined
      ? []
      : [inArray(workshopReleasePublicationObjectLineage.objectId, objectIds)]),
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal));
  try {
    const tasks: PublicationAssetTask[] = [];
    for (const row of rows) {
      const ledger = mapObject(row);
      if (ledger.object.kind !== 'asset') throw new TypeError('Expected asset ledger');
      const [snapshot] = await transaction.select({
        source: sql<unknown>`jsonb_extract_path(
          ${workshopValidationSnapshots.contentEnvelope},
          'data',
          'assetSources',
          ${ledger.object.assetId}
        )`,
      }).from(workshopValidationSnapshots).where(and(
        eq(workshopValidationSnapshots.snapshotId, publication.value.snapshotId),
        eq(workshopValidationSnapshots.snapshotHash, publication.value.snapshotHash),
      ));
      const frozen = validationAssetSourceSchemaV1.safeParse(snapshot?.source);
      if (!frozen.success) {
        throw new TypeError('Publication asset source is not frozen');
      }
      const source = await resolveFrozenAssetSource(
        transaction,
        publication.value.packageRecordId,
        ledger.object.assetId,
        frozen.data,
      );
      if (!source || !sameMetadata(source.metadata, ledger.object)) {
        throw new TypeError('Publication asset source drifted from its sealed ledger');
      }
      tasks.push(Object.freeze({ ledger, source }) as PublicationAssetTask);
    }
    return success(Object.freeze(tasks));
  } catch {
    return failure('data_integrity');
  }
}

export async function listUnverifiedAssetObjectIds(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationAssetWorkInventory>> {
  const publication = await requireSealedLivePublication(transaction, fence);
  if (!publication.ok) return publication;
  const assetObjectCount = (publication.value.objectPlanCount ?? 0) - 1;
  if (
    !Number.isSafeInteger(assetObjectCount)
    || assetObjectCount < 0
    || assetObjectCount > 100
  ) return failure('data_integrity');
  const rows = await transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(workshopReleasePublicationObjects).where(and(
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.kind, 'asset'),
    inArray(workshopReleasePublicationObjects.status, ['planned', 'written']),
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal));
  if (rows.length > assetObjectCount) return failure('data_integrity');
  return success(Object.freeze({
    assetObjectCount,
    objectIds: Object.freeze(rows.map(({ objectId }) => objectId)),
  }));
}

export async function lockObject(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  objectId: string,
): Promise<ObjectRow | null> {
  const [locked] = await transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(
    workshopReleasePublicationObjects,
  ).where(and(
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.objectId, objectId),
  )).for('update');
  if (!locked) return null;
  const [row] = await transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(workshopReleasePublicationObjectLineage.objectId, objectId));
  return row ?? null;
}

export async function requireSealedLivePublication(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationRow>> {
  const publication = await lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (
    !exactFence(publication, fence)
    || publication.objectPlanSealedAt === null
    || publication.objectPlanHash === null
    || !await hasLiveFence(transaction, fence)
  ) return failure('fence_lost');
  return success(publication);
}

function sameDestination(
  row: ObjectRow,
  destination: PublicationObjectWriteRecord['destination'],
): boolean {
  return row.url === destination.url
    && row.downloadUrl === (
      destination.store === 'public' ? destination.downloadUrl : null
    )
    && row.etag === destination.etag
    && row.contentType === destination.contentType;
}

function expectedDestinationMatches(
  row: ObjectRow,
  destination: PublicationObjectWriteRecord['destination'],
): boolean {
  try {
    const ledger = mapObject({
      ...row,
      status: 'written',
      store: destination.store,
      url: destination.url,
      downloadUrl: destination.store === 'public' ? destination.downloadUrl : null,
      etag: destination.etag,
      contentType: destination.contentType,
      writtenAt: row.writtenAt ?? row.updatedAt,
      verifiedAt: null,
    });
    return ledger.destination !== null
      && ledger.destination.store === row.store
      && (
        row.store === 'private'
        || ledger.destination.url === publicationObjectUrl(row.publicOrigin, row.pathname)
      );
  } catch {
    return false;
  }
}

export async function recordObjectWritten(
  transaction: WorkshopDatabaseTransaction,
  record: PublicationObjectWriteRecord,
): Promise<PublicationPersistenceResult<PublicationObjectLedgerDataV2>> {
  const publication = await requireSealedLivePublication(transaction, record.fence);
  if (!publication.ok) return publication;
  const row = await lockObject(transaction, record.fence, record.objectId);
  if (!row) return failure('not_found');
  if (
    row.objectInventoryHash !== publication.value.objectPlanHash
    || row.buildPlanHash !== publication.value.inputHash
    || !expectedDestinationMatches(row, record.destination)
  ) return failure('object_conflict');
  if (row.status !== 'planned') {
    if (!sameDestination(row, record.destination)) return failure('object_conflict');
    try {
      return success(mapObject(row));
    } catch {
      return failure('data_integrity');
    }
  }
  if (row.sha256 === null || row.byteLength === null) return failure('data_integrity');
  const [updated] = await transaction.update(workshopReleasePublicationObjects).set({
    status: 'written',
    url: record.destination.url,
    downloadUrl: record.destination.store === 'public'
      ? record.destination.downloadUrl
      : null,
    etag: record.destination.etag,
    contentType: record.destination.contentType,
    writtenAt: sql`statement_timestamp()`,
    updatedByAttemptId: record.fence.attemptId,
    updatedByGeneration: record.fence.generation,
    updatedByWorkflowRunId: record.fence.workflowRunId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublicationObjects.objectId, record.objectId),
    eq(workshopReleasePublicationObjects.status, 'planned'),
    eq(
      workshopReleasePublicationObjects.objectInventoryHash,
      publication.value.objectPlanHash!,
    ),
  )).returning();
  if (!updated) return failure('fence_lost');
  try {
    return success(mapObject({ ...updated, packageId: row.packageId }));
  } catch {
    return failure('data_integrity');
  }
}

export async function recordObjectVerified(
  transaction: WorkshopDatabaseTransaction,
  record: PublicationObjectVerificationRecord,
): Promise<PublicationPersistenceResult<PublicationObjectLedgerDataV2>> {
  const publication = await requireSealedLivePublication(transaction, record.fence);
  if (!publication.ok) return publication;
  const row = await lockObject(transaction, record.fence, record.objectId);
  if (!row) return failure('not_found');
  if (
    row.objectInventoryHash !== publication.value.objectPlanHash
    || row.buildPlanHash !== publication.value.inputHash
    || !sameDestination(row, record.destination)
  ) return failure('object_conflict');
  if (row.status === 'verified') {
    try {
      return success(mapObject(row));
    } catch {
      return failure('data_integrity');
    }
  }
  if (row.status !== 'written') return failure('state_conflict');
  const [updated] = await transaction.update(workshopReleasePublicationObjects).set({
    status: 'verified',
    verifiedAt: sql`statement_timestamp()`,
    updatedByAttemptId: record.fence.attemptId,
    updatedByGeneration: record.fence.generation,
    updatedByWorkflowRunId: record.fence.workflowRunId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublicationObjects.objectId, record.objectId),
    eq(workshopReleasePublicationObjects.status, 'written'),
    eq(workshopReleasePublicationObjects.etag, record.destination.etag),
  )).returning();
  if (!updated) return failure('fence_lost');
  try {
    return success(mapObject({ ...updated, packageId: row.packageId }));
  } catch {
    return failure('data_integrity');
  }
}
