import 'server-only';

import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import { blobCleanupObjectUrlV1 } from '@daoyuan/publication/domain';
import {
  decodePersistedPublicationBuildPlan,
} from '@daoyuan/publication/server/canonical';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopPublicDownloadUrl } from '@daoyuan/domain/assets/object-url';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopBlobCleanupSources,
  workshopPackages,
  workshopReleasePublications,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';

const cleanupRecordIdSchema = z.uuidv7();

type RegistryReleaseDocumentCleanupObject = Readonly<{
  objectId: string;
  releasePublicationId: string;
  status: 'planned' | 'written' | 'verified';
  environment: 'preview' | 'production';
  storeIdentity: 'workshop-blob-public' | 'workshop-preview-blob-public';
  packageRecordId: string;
  packageId: string;
  version: string;
  publicOrigin: string;
  pathname: string;
  destination: Readonly<{
    url: string;
    downloadUrl: string;
    etag: string;
  }> | null;
  sha256: string;
  byteLength: number;
}>;

type LockedRegistryCleanupHandoff =
  | Readonly<{ disposition: 'none' | 'in_progress' | 'published' }>
  | Readonly<{
      disposition: 'cleanup';
      requestIds: readonly string[];
      snapshotIds: readonly string[];
      releaseDocumentObjectIds: readonly string[];
      objects: readonly RegistryReleaseDocumentCleanupObject[];
      environment: 'preview' | 'production';
      storeIdentity: 'workshop-blob-public' | 'workshop-preview-blob-public';
    }>;

function publicStoreIdentity(environment: 'preview' | 'production') {
  return environment === 'production'
    ? 'workshop-blob-public' as const
    : 'workshop-preview-blob-public' as const;
}

async function acquireRegistryWriterLock(
  transaction: WorkshopDatabaseTransaction,
  trustDomain: 'preview' | 'production',
): Promise<void> {
  await transaction.execute(sql`
    select pg_advisory_xact_lock(
      hashtextextended(${'daoyuan.workshop.registry:' + trustDomain}, 0)
    )
  `);
}

function releaseDocumentDestination(
  publicOrigin: string,
  url: string,
  pathname: string,
) {
  const expectedUrl = blobCleanupObjectUrlV1(publicOrigin, pathname);
  if (url !== expectedUrl) {
    throw new Error('Registry ReleaseDocument destination identity is invalid');
  }
  return Object.freeze({
    url,
    downloadUrl: workshopPublicDownloadUrl(url),
  });
}

/**
 * The package row is locked by the caller before this function starts. That
 * blocks any new package-backed Registry reservation. Registry writer locks
 * are then acquired before request/snapshot/object row locks, matching the
 * worker's global serialization order and avoiding a request/advisory inversion.
 */
export async function lockRegistryCleanupHandoff(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Promise<LockedRegistryCleanupHandoff> {
  const observedRequests = await transaction.select({
    trustDomain: workshopRegistryPublicationRequests.trustDomain,
  }).from(workshopRegistryPublicationRequests).where(eq(
    workshopRegistryPublicationRequests.packageRecordId,
    packageRecordId,
  ));
  const trustDomains = [...new Set(observedRequests.map(({ trustDomain }) => trustDomain))]
    .sort();
  for (const trustDomain of trustDomains) {
    if (trustDomain !== 'preview' && trustDomain !== 'production') {
      throw new Error('Registry request has an unknown trust domain');
    }
    await acquireRegistryWriterLock(transaction, trustDomain);
  }

  const requests = await transaction.select({
    requestId: workshopRegistryPublicationRequests.requestId,
    environment: workshopRegistryPublicationRequests.environment,
    trustDomain: workshopRegistryPublicationRequests.trustDomain,
    kind: workshopRegistryPublicationRequests.kind,
    status: workshopRegistryPublicationRequests.status,
    releasePublicationId: workshopRegistryPublicationRequests.releasePublicationId,
    plannedReleaseId: workshopRegistryPublicationRequests.plannedReleaseId,
  }).from(workshopRegistryPublicationRequests).where(eq(
    workshopRegistryPublicationRequests.packageRecordId,
    packageRecordId,
  )).orderBy(asc(workshopRegistryPublicationRequests.requestId)).for('update');
  if (requests.length === 0) return Object.freeze({ disposition: 'none' });
  if (requests.some((request) => request.kind !== 'release_published')) {
    return Object.freeze({ disposition: 'published' });
  }
  if (requests.some((request) => request.status === 'running')) {
    return Object.freeze({ disposition: 'in_progress' });
  }
  if (requests.some((request) => request.status === 'succeeded')) {
    return Object.freeze({ disposition: 'published' });
  }
  if (requests.some((request) => (
    request.releasePublicationId === null
    || request.plannedReleaseId === null
    || request.environment !== request.trustDomain
  ))) {
    throw new Error('Registry release reservation lineage is incomplete');
  }

  const requestIds = requests.map(({ requestId }) => requestId);
  const snapshots = await transaction.select({
    snapshotId: workshopRegistrySnapshots.snapshotId,
    requestId: workshopRegistrySnapshots.requestId,
    status: workshopRegistrySnapshots.status,
  }).from(workshopRegistrySnapshots).where(inArray(
    workshopRegistrySnapshots.requestId,
    requestIds,
  )).orderBy(asc(workshopRegistrySnapshots.snapshotId)).for('update');
  if (snapshots.some(({ status }) => status === 'published')) {
    return Object.freeze({ disposition: 'published' });
  }
  if (snapshots.some(({ status }) => status === 'ready')) {
    return Object.freeze({ disposition: 'in_progress' });
  }
  if (snapshots.some(({ status }) => status !== 'building' && status !== 'failed')) {
    throw new Error('Registry snapshot cleanup state is unsupported');
  }

  const releasePublicationIds = requests.map((request) => request.releasePublicationId!);
  const objects = await transaction.select({
    objectId: workshopRegistryObjects.objectId,
    releasePublicationId: workshopRegistryObjects.releasePublicationId,
    plannedReleaseId: workshopRegistryObjects.plannedReleaseId,
    environment: workshopRegistryObjects.environment,
    trustDomain: workshopRegistryObjects.trustDomain,
    storeIdentity: workshopRegistryObjects.storeIdentity,
    kind: workshopRegistryObjects.kind,
    pathname: workshopRegistryObjects.pathname,
    canonicalSha256: workshopRegistryObjects.canonicalSha256,
    canonicalByteLength: workshopRegistryObjects.canonicalByteLength,
    representationSha256: workshopRegistryObjects.representationSha256,
    representationByteLength: workshopRegistryObjects.representationByteLength,
    mediaType: workshopRegistryObjects.mediaType,
    contentEncoding: workshopRegistryObjects.contentEncoding,
    status: workshopRegistryObjects.status,
    url: workshopRegistryObjects.url,
    etag: workshopRegistryObjects.etag,
    packageRecordId: workshopReleasePublications.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopReleasePublications.version,
    publicationInputEnvelope: workshopReleasePublications.inputEnvelope,
    publicationInputHash: workshopReleasePublications.inputHash,
  }).from(workshopRegistryObjects).innerJoin(
    workshopReleasePublications,
    and(
      eq(
        workshopReleasePublications.releasePublicationId,
        workshopRegistryObjects.releasePublicationId,
      ),
      eq(
        workshopReleasePublications.plannedReleaseId,
        workshopRegistryObjects.plannedReleaseId,
      ),
    ),
  ).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopReleasePublications.packageRecordId,
    ),
  ).where(and(
    eq(workshopRegistryObjects.kind, 'release_document'),
    inArray(workshopRegistryObjects.releasePublicationId, releasePublicationIds),
  )).orderBy(asc(workshopRegistryObjects.objectId)).for('update');

  const requestLineages = new Set(requests.map((request) => (
    `${request.releasePublicationId}:${request.plannedReleaseId}`
  )));
  const objectLineages = new Set(objects.map((object) => (
    `${object.releasePublicationId}:${object.plannedReleaseId}`
  )));
  const environment = requests[0]!.environment;
  if (requests.some((request) => request.environment !== environment)) {
    throw new Error('Registry cleanup cannot cross environment Stores');
  }
  if (
    objectLineages.size !== requestLineages.size
    || [...requestLineages].some((lineage) => !objectLineages.has(lineage))
    || objects.some((object) => (
      object.packageRecordId !== packageRecordId
      || object.releasePublicationId === null
      || object.plannedReleaseId === null
      || object.kind !== 'release_document'
      || object.environment !== environment
      || object.environment !== object.trustDomain
      || object.storeIdentity !== publicStoreIdentity(object.environment)
      || object.canonicalSha256 !== object.representationSha256
      || object.canonicalByteLength !== object.representationByteLength
      || object.mediaType !== 'application/json'
      || object.contentEncoding !== null
    ))
  ) {
    throw new Error('Registry ReleaseDocument cleanup identity is inconsistent');
  }

  const storeIdentity = publicStoreIdentity(environment);
  const cleanupObjects = objects.map((object) => {
    const plan = decodePersistedPublicationBuildPlan(
      object.publicationInputEnvelope,
      object.publicationInputHash,
    ).data;
    if (
      plan.configuration !== 'configured'
      || plan.environment !== object.environment
      || plan.publicStoreIdentity !== object.storeIdentity
    ) {
      throw new Error('Registry ReleaseDocument cleanup Store identity is inconsistent');
    }
    const destination = object.status === 'planned'
      ? null
      : (() => {
          if (object.url === null || object.etag === null) {
            throw new Error('Written Registry ReleaseDocument destination is incomplete');
          }
          const resolved = releaseDocumentDestination(
            plan.publicOrigin,
            object.url,
            object.pathname,
          );
          return Object.freeze({ ...resolved, etag: object.etag });
        })();
    return Object.freeze({
      objectId: object.objectId,
      releasePublicationId: object.releasePublicationId!,
      status: object.status,
      environment: object.environment,
      storeIdentity,
      packageRecordId: object.packageRecordId,
      packageId: object.packageId,
      version: object.version,
      publicOrigin: plan.publicOrigin,
      pathname: object.pathname,
      destination,
      sha256: object.representationSha256,
      byteLength: object.representationByteLength,
    });
  });

  return Object.freeze({
    disposition: 'cleanup',
    requestIds: Object.freeze(requestIds),
    snapshotIds: Object.freeze(snapshots.map(({ snapshotId }) => snapshotId)),
    releaseDocumentObjectIds: Object.freeze(objects.map(({ objectId }) => objectId)),
    objects: Object.freeze(cleanupObjects),
    environment,
    storeIdentity,
  });
}

export async function persistRegistryCleanupHandoff(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    handoff: Extract<LockedRegistryCleanupHandoff, { disposition: 'cleanup' }>;
    cleanupBatchId: string;
    packageRecordId: string;
    requestedAt: Date;
    existingBatch: boolean;
    generateCleanupRecordId: () => string;
  }>,
): Promise<boolean> {
  if (input.handoff.objects.length === 0) return false;
  const sourcePublicationIds = [...new Set(input.handoff.objects.map(
    ({ releasePublicationId }) => releasePublicationId,
  ))].sort();
  if (!input.existingBatch) {
    await transaction.insert(workshopBlobCleanupBatches).values({
      cleanupBatchId: input.cleanupBatchId,
      sourcePackageRecordId: input.packageRecordId,
      environment: input.handoff.environment,
      store: 'public',
      storeIdentity: input.handoff.storeIdentity,
      status: 'pending',
      sourcePublicationCount: sourcePublicationIds.length,
      itemCount: input.handoff.objects.length,
      requestedAt: input.requestedAt,
      updatedAt: input.requestedAt,
    });
  }

  const insertedSources = await transaction.insert(workshopBlobCleanupSources).values(
    sourcePublicationIds.map((sourceReleasePublicationId) => ({
      cleanupBatchId: input.cleanupBatchId,
      sourceReleasePublicationId,
    })),
  ).onConflictDoNothing().returning({
    sourceReleasePublicationId: workshopBlobCleanupSources.sourceReleasePublicationId,
  });
  const items = input.handoff.objects.map((object) => ({
    cleanupItemId: cleanupRecordIdSchema.parse(input.generateCleanupRecordId()),
    cleanupBatchId: input.cleanupBatchId,
    sourceReleasePublicationId: object.releasePublicationId,
    sourceObjectId: object.objectId,
    sourceObjectStatus: object.status,
    ordinal: 101,
    buildPlanHash: null,
    objectInventoryHash: null,
    ownerPackageRecordId: object.packageRecordId,
    ownerPackageId: object.packageId,
    ownerVersion: object.version,
    kind: 'registry_release_document' as const,
    assetId: null,
    environment: object.environment,
    store: 'public',
    storeIdentity: object.storeIdentity,
    publicOrigin: object.publicOrigin,
    pathname: object.pathname,
    url: object.destination?.url ?? null,
    downloadUrl: object.destination?.downloadUrl ?? null,
    etag: object.destination?.etag ?? null,
    blobId: null,
    sha256: object.sha256,
    byteLength: object.byteLength,
    normalizerVersion: null,
    mimeType: 'application/json',
    contentType: object.destination === null ? null : 'application/json',
    width: null,
    height: null,
    createdAt: input.requestedAt,
    updatedAt: input.requestedAt,
  }));
  await transaction.insert(workshopBlobCleanupItems).values(items);
  if (input.existingBatch) {
    await transaction.update(workshopBlobCleanupBatches).set({
      sourcePublicationCount: sql`${workshopBlobCleanupBatches.sourcePublicationCount}
        + ${insertedSources.length}`,
      itemCount: sql`${workshopBlobCleanupBatches.itemCount} + ${items.length}`,
      updatedAt: input.requestedAt,
    }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, input.cleanupBatchId));
  }
  return true;
}

/**
 * Deletes only the pre-publication ledger rows locked and classified above.
 * A ReleaseDocument object may leave only after the requests of its release.
 */
export async function deleteRegistryCleanupLedger(
  transaction: WorkshopDatabaseTransaction,
  handoff: Extract<LockedRegistryCleanupHandoff, { disposition: 'cleanup' }>,
): Promise<void> {
  if (handoff.snapshotIds.length > 0) {
    await transaction.delete(workshopRegistrySnapshots).where(inArray(
      workshopRegistrySnapshots.snapshotId,
      handoff.snapshotIds,
    ));
  }
  await transaction.delete(workshopRegistryPublicationRequests).where(inArray(
    workshopRegistryPublicationRequests.requestId,
    handoff.requestIds,
  ));
  if (handoff.releaseDocumentObjectIds.length > 0) {
    await transaction.delete(workshopRegistryObjects).where(inArray(
      workshopRegistryObjects.objectId,
      handoff.releaseDocumentObjectIds,
    ));
  }
}
