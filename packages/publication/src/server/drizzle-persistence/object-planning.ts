import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  or,
  sql,
} from 'drizzle-orm';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution';
import {
  publicationObjectUrl,
  type PublicationObjectLedger,
} from '@daoyuan/publication/domain';
import {
  submissionContentCodec,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  validationAssetSourceSchemaV1,
  type ValidationAssetSourceV1,
} from '@daoyuan/domain/submission/validation-snapshot';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleases,
  workshopPrivateImageObjects,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
  workshopSubmissionLineage,
} from '@daoyuan/database/workshop/schema';

import { publicationCanonicalIdentity } from '../canonical';
import type {
  PublicationAssetTask,
  PublicationAssetWorkInventory,
  PublicationFence,
  PublicationObjectPublicationRecord,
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
import { renewLockedPublicationLease } from './attempt-lifecycle';

function metadataFromSource(source: ValidationAssetSourceV1) {
  const metadata = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: source.normalizerVersion,
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
    blurDataURL: source.blurDataURL,
  });
  return metadata.success ? metadata.data : null;
}
function sameMetadata(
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
    width: number | null;
    height: number | null;
    byteLength: number;
    blurDataUrl: string | null;
  }>,
): NormalizedPrivateImageMetadataV1 | null {
  const metadata = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: actual.normalizerVersion,
    blobId: actual.blobId,
    sha256: actual.sha256,
    mimeType: actual.mimeType,
    width: actual.width,
    height: actual.height,
    byteLength: actual.byteLength,
    blurDataURL: actual.blurDataUrl,
  });
  return metadata.success ? metadata.data : null;
}

type FrozenSubmissionContent = Readonly<{
  data: StoredSubmissionContentData;
  envelope: unknown;
  hash: string;
  payloadBytes: number;
}>;

async function readFrozenSubmissionContent(
  transaction: WorkshopDatabaseTransaction,
  publication: PublicationStateRow,
): Promise<PublicationPersistenceResult<FrozenSubmissionContent>> {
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
  ) return failure('data_integrity');

  try {
    if (!frozenRecordIdentityMatches(
      submission.contentEnvelope,
      publicationCanonicalIdentity(submission.contentEnvelope),
      { sha256: submission.contentHash, payloadBytes: submission.payloadBytes },
    )) return failure('data_integrity');
    const data = submissionContentCodec.decode(submission.contentEnvelope).data;
    if (
      data.package.id !== publication.packageId
      || data.package.version !== publication.version
    ) return failure('data_integrity');
    return success(Object.freeze({
      data,
      envelope: submission.contentEnvelope,
      hash: submission.contentHash,
      payloadBytes: submission.payloadBytes,
    }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
}

async function resolveFrozenAssetSources(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  sources: readonly Readonly<{ assetId: string; source: ValidationAssetSourceV1 }>[],
): Promise<readonly PublicationResolvedAssetSource[] | null> {
  const privateObjectIds = sources.flatMap(({ source }) => (
    source.kind === 'draft_private' ? [source.privateObjectId] : []
  ));
  const inheritedSources = sources.flatMap(({ assetId, source }) => (
    source.kind === 'inherited_release' ? [{ assetId, releaseId: source.releaseId }] : []
  ));
  const privateRows = privateObjectIds.length === 0 ? [] : await transaction.select({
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
    inArray(workshopPrivateImageObjects.privateObjectId, privateObjectIds),
    eq(workshopPrivateImageObjects.packageRecordId, packageRecordId),
  ));
  const inheritedRows = inheritedSources.length === 0 ? [] : await transaction.select({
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
    eq(workshopPackageReleaseAssetLineage.packageRecordId, packageRecordId),
    or(...inheritedSources.map(({ assetId, releaseId }) => and(
      eq(workshopPackageReleaseAssetLineage.releaseId, releaseId),
      eq(workshopPackageReleaseAssetLineage.assetId, assetId.slice('asset_'.length)),
    ))),
  ));
  const privateById = new Map(privateRows.map(row => [row.privateObjectId, row]));
  const inheritedById = new Map(inheritedRows.map(row => [
    `${row.releaseId}:asset_${row.assetRecordId}`, row,
  ]));
  const resolved: PublicationResolvedAssetSource[] = [];
  for (const { assetId, source: frozen } of sources) {
    const metadata = metadataFromSource(frozen);
    if (metadata === null) return null;
    if (frozen.kind === 'draft_private') {
      const row = privateById.get(frozen.privateObjectId);
      if (
        !row
        || row.state !== 'active'
        || row.etag === null
        || row.environment !== frozen.environment
      ) return null;
      const current = currentMetadata(row);
      if (current === null || !sameMetadata(metadata, current)) return null;
      resolved.push(Object.freeze({
        assetId,
        sourceKind: 'draft_private',
        environment: row.environment,
        access: 'private',
        pathname: row.pathname as ServerOwnedBlobPathname,
        etag: row.etag,
        metadata: current,
      }));
      continue;
    }

    const row = inheritedById.get(`${frozen.releaseId}:${assetId}`);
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
    if (current === null || !sameMetadata(metadata, current)) return null;
    resolved.push(Object.freeze({
      assetId,
      sourceKind: 'inherited_release',
      environment: row.environment,
      access: 'public',
      pathname: row.pathname as ServerOwnedBlobPathname,
      etag: row.etag,
      metadata: current,
    }));
  }
  return Object.freeze(resolved);
}

async function readFrozenAssetSource(
  transaction: WorkshopDatabaseTransaction,
  publication: PublicationStateRow,
  assetId: string,
): Promise<ValidationAssetSourceV1 | null> {
  if (publication.reportHash === null) return null;
  // Planning validates the complete immutable submission before sealing the
  // inventory. Asset steps only need that source binding; fetching and hashing
  // unrelated README, styles and entries once per image repeats the whole build.
  const [row] = await transaction.select({
    schemaVersion: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} -> 'schemaVersion'`,
    source: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} #> array['data', 'assets', ${assetId}, 'source']`,
  }).from(workshopSubmissionLineage).where(and(
    eq(workshopSubmissionLineage.submissionId, publication.submissionId),
    eq(workshopSubmissionLineage.packageRecordId, publication.packageRecordId),
    eq(workshopSubmissionLineage.workItemId, publication.workItemId),
    eq(workshopSubmissionLineage.snapshotId, publication.snapshotId),
    eq(workshopSubmissionLineage.snapshotHash, publication.snapshotHash),
    eq(workshopSubmissionLineage.validationRunId, publication.validationRunId),
    eq(workshopSubmissionLineage.rulesetVersion, publication.rulesetVersion),
    eq(workshopSubmissionLineage.reportHash, publication.reportHash),
    eq(workshopSubmissionLineage.contentHash, publication.contentHash),
    eq(workshopSubmissionLineage.packageId, publication.packageId),
    eq(workshopSubmissionLineage.version, publication.version),
  ));
  // Every submission version freezes the same V1 asset source shape.
  if (!row || ![1, 2, 3, 4].includes(row.schemaVersion as number)) return null;
  const source = validationAssetSourceSchemaV1.safeParse(row.source);
  return source.success ? source.data : null;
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
  let buildPlan: PublicationPlanningRead['buildPlan'];
  let approvalCatalog: PublicationPlanningRead['trustedCatalog'];
  try {
    buildPlan = decodePlanEnvelope(publication);
    approvalCatalog = trustedCatalogSnapshotCodec.decode(
      buildPlan.data.approvalCatalog,
    ).data;
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const frozenContent = await readFrozenSubmissionContent(
    transaction,
    publication,
  );
  if (!frozenContent.ok) return frozenContent;
  const submissionContent = frozenContent.value;

  const assetIds = Object.keys(submissionContent.data.assets).sort();
  const assets = await resolveFrozenAssetSources(
    transaction,
    publication.packageRecordId,
    assetIds.map(assetId => ({ assetId, source: submissionContent.data.assets[assetId]!.source })),
  );
  if (assets === null || assets.some(asset => (
    asset.metadata.blobId !== submissionContent.data.assets[asset.assetId]!.blobId
  ))) return failure('data_integrity');
  return success(Object.freeze({
    buildPlan,
    submissionContent,
    trustedCatalog: approvalCatalog,
    assets: Object.freeze(assets),
  }));
}

export async function listAssetTasks(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  objectIds?: readonly string[],
): Promise<PublicationPersistenceResult<readonly PublicationAssetTask[]>> {
  const publication = await renewSealedPublication(transaction, fence);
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
  let ledgers: readonly PublicationObjectLedger[];
  try {
    ledgers = rows.map(mapObject);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const tasks: PublicationAssetTask[] = [];
  for (const ledger of ledgers) {
    if (ledger.object.kind !== 'asset') return failure('data_integrity');
    const frozen = await readFrozenAssetSource(transaction, publication.value, ledger.object.assetId);
    if (!frozen) return failure('data_integrity');
    const sources = await resolveFrozenAssetSources(
      transaction,
      publication.value.packageRecordId,
      [{ assetId: ledger.object.assetId, source: frozen }],
    );
    const source = sources?.[0];
    if (!source || !sameMetadata(source.metadata, ledger.object)) {
      return failure('data_integrity');
    }
    tasks.push(Object.freeze({ ledger, source }) as PublicationAssetTask);
  }
  return success(Object.freeze(tasks));
}

export async function listUnverifiedAssetObjectIds(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationAssetWorkInventory>> {
  const publication = await renewSealedPublication(transaction, fence);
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

async function lockObject(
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

async function renewSealedPublication(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationStateRow>> {
  const publication = await lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (
    !exactFence(publication, fence)
    || publication.objectPlanSealedAt === null
    || publication.objectPlanHash === null
  ) return failure('fence_lost');
  const renewed = await renewLockedPublicationLease(transaction, fence, publication);
  if (!renewed.ok) return renewed;
  return success(publication);
}

function sameDestination(
  row: ObjectRow,
  destination: PublicationObjectPublicationRecord['destination'],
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
  destination: PublicationObjectPublicationRecord['destination'],
): PublicationPersistenceResult<boolean> {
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
    return success(ledger.destination !== null
      && ledger.destination.store === row.store
      && (
        row.store === 'private'
        || ledger.destination.url === publicationObjectUrl(row.publicOrigin, row.pathname)
      ));
  } catch (cause) {
    return failure('object_conflict', cause);
  }
}

export async function recordPublishedObject(
  transaction: WorkshopDatabaseTransaction,
  record: PublicationObjectPublicationRecord,
): Promise<PublicationPersistenceResult<PublicationObjectLedger>> {
  const publication = await renewSealedPublication(transaction, record.fence);
  if (!publication.ok) return publication;
  let row = await lockObject(transaction, record.fence, record.objectId);
  if (!row) return failure('not_found');
  if (
    row.objectInventoryHash !== publication.value.objectPlanHash
    || row.buildPlanHash !== publication.value.inputHash
  ) return failure('object_conflict');
  const destination = expectedDestinationMatches(row, record.destination);
  if (!destination.ok) return destination;
  if (!destination.value) return failure('object_conflict');
  if (row.status !== 'planned' && !sameDestination(row, record.destination)) {
    return failure('object_conflict');
  }
  // Keep the shipped planned -> written -> verified transitions and triggers,
  // but share the fence and object locks after Blob readback has succeeded.
  if (row.status === 'planned') {
    const [written] = await transaction.update(workshopReleasePublicationObjects).set({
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
      eq(workshopReleasePublicationObjects.objectInventoryHash, publication.value.objectPlanHash!),
    )).returning();
    if (!written) return failure('fence_lost');
    row = { ...written, packageId: row.packageId };
  }
  if (row.status === 'verified') {
    try {
      return success(mapObject(row));
    } catch (cause) {
      return failure('data_integrity', cause);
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
  } catch (cause) {
    return failure('data_integrity', cause);
  }
}
