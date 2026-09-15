import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  sql,
} from 'drizzle-orm';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import { trustedCatalogSnapshotCodec } from '@/modules/resolution/domain';
import {
  publicationObjectUrl,
  type PublicationObjectLedger,
} from '@/modules/publication/domain';
import {
  submissionContentCodec,
  type SubmissionContentDataV2,
  type ValidationAssetSourceV1,
} from '@/modules/validation/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import type { ServerOwnedBlobPathname } from '@/platform/blob';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleases,
  workshopPrivateImageObjects,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
  workshopSubmissionLineage,
} from '@/platform/database/schema';

import { publicationCanonicalIdentity } from '../canonical';
import type {
  PublicationAssetTask,
  PublicationAssetWorkInventory,
  PublicationFence,
  PublicationObjectVerificationRecord,
  PublicationObjectWriteRecord,
  PublicationPersistenceResult,
  PublicationPlanningRead,
  PublicationResolvedAssetSource,
} from '../persistence';
import {
  decodePlanEnvelope,
  exactFence,
  failure,
  hasLiveFence,
  lockPublication,
  lockPublicationState,
  mapObject,
  success,
  type ObjectRow,
  type PublicationStateRow,
} from './shared';

function metadataFromSource(source: ValidationAssetSourceV1) {
  return normalizedPrivateImageMetadataSchemaV1.parse({
    normalizerVersion: source.normalizerVersion,
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
    blurDataURL: source.blurDataURL,
  });
}
export function sameMetadata(
  expected: NormalizedPrivateImageMetadataV1,
  actual: NormalizedPrivateImageMetadataV1,
): boolean {
  return sameNormalizedPrivateImageMetadata(expected, actual);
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
): NormalizedPrivateImageMetadataV1 {
  return normalizedPrivateImageMetadataSchemaV1.parse({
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
  packageRecordId: string,
  assetId: string,
  frozen: ValidationAssetSourceV1,
): Promise<PublicationResolvedAssetSource | null> {
  return resolveFrozenAssetSource(
    transaction,
    packageRecordId,
    assetId,
    frozen,
  );
}

type FrozenSubmissionContent = Readonly<{
  data: SubmissionContentDataV2;
  envelope: unknown;
  hash: string;
  payloadBytes: number;
}>;

async function readFrozenSubmissionContent(
  transaction: WorkshopDatabaseTransaction,
  publication: PublicationStateRow,
): Promise<FrozenSubmissionContent | null> {
  const [submission] = await transaction.select().from(
    workshopSubmissionLineage,
  ).where(eq(
    workshopSubmissionLineage.submissionId,
    publication.submissionId,
  ));
  if (
    !submission
    || submission.contentEnvelope === null
    || submission.payloadBytes === null
    || submission.packageRecordId !== publication.packageRecordId
    || submission.workItemId !== publication.workItemId
    || submission.snapshotId !== publication.snapshotId
    || submission.snapshotHash !== publication.snapshotHash
    || submission.validationRunId !== publication.validationRunId
    || submission.rulesetVersion !== publication.rulesetVersion
    || submission.reportHash !== publication.reportHash
    || submission.contentHash !== publication.contentHash
    || submission.packageId !== publication.packageId
    || submission.version !== publication.version
  ) return null;

  const identity = publicationCanonicalIdentity(submission.contentEnvelope);
  if (
    submission.contentHash !== identity.sha256
    || submission.payloadBytes !== identity.payloadBytes
  ) return null;
  const data = submissionContentCodec.decode(submission.contentEnvelope).data;
  if (
    data.package.id !== publication.packageId
    || data.package.version !== publication.version
  ) return null;
  return Object.freeze({
    data,
    envelope: submission.contentEnvelope,
    hash: submission.contentHash,
    payloadBytes: submission.payloadBytes,
  });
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
      || !sameMetadata(metadata, currentMetadata(row))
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
  const current = currentMetadata({
    normalizerVersion: row.normalizerVersion,
    blobId: row.blobId,
    sha256: row.sha256,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    byteLength: row.byteLength,
    blurDataUrl: row.blurDataUrl,
  });
  if (!sameMetadata(metadata, current)) return null;
  return Object.freeze({
    assetId,
    sourceKind: 'inherited_release',
    environment: row.environment,
    access: 'public',
    pathname: row.pathname as ServerOwnedBlobPathname,
    etag: row.etag,
    metadata: current,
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
    const submissionContent = await readFrozenSubmissionContent(
      transaction,
      publication,
    );
    if (!submissionContent) return failure('data_integrity');
    const approvalCatalog = trustedCatalogSnapshotCodec.decode(
      buildPlan.data.approvalCatalog,
    ).data;

    const assetIds = Object.keys(submissionContent.data.assets).sort();
    const assets: PublicationResolvedAssetSource[] = [];
    for (const assetId of assetIds) {
      const asset = submissionContent.data.assets[assetId];
      if (!asset) return failure('data_integrity');
      const source = await resolveAssetSource(
        transaction,
        publication.packageRecordId,
        assetId,
        asset.source,
      );
      if (!source || source.metadata.blobId !== asset.blobId) {
        return failure('data_integrity');
      }
      assets.push(source);
    }
    return success(Object.freeze({
      buildPlan,
      submissionContent,
      trustedCatalog: approvalCatalog,
      assets: Object.freeze(assets),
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
  let submissionContent: FrozenSubmissionContent | null;
  try {
    submissionContent = await readFrozenSubmissionContent(
      transaction,
      publication.value,
    );
  } catch {
    return failure('data_integrity');
  }
  if (!submissionContent) return failure('data_integrity');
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
      const frozen = submissionContent.data.assets[ledger.object.assetId]?.source;
      if (!frozen) {
        throw new TypeError('Publication asset source is not frozen');
      }
      const source = await resolveFrozenAssetSource(
        transaction,
        publication.value.packageRecordId,
        ledger.object.assetId,
        frozen,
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
): Promise<PublicationPersistenceResult<PublicationStateRow>> {
  const publication = await lockPublicationState(transaction, fence.releasePublicationId);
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
): Promise<PublicationPersistenceResult<PublicationObjectLedger>> {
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
): Promise<PublicationPersistenceResult<PublicationObjectLedger>> {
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
