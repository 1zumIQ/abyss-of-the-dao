import 'server-only';

import { publicationWorkflowRunId } from '@daoyuan/publication/domain/attempt';
import { privateStoreIdentityForEnvironment } from '@daoyuan/publication/domain/shared';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopBlobCleanupSources,
  workshopPublicationAttempts,
  workshopPackages,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { decodePersistedPublicationBuildPlan } from './canonical';

const cleanupRecordIdSchema = z.uuidv7();

type LockedPublicationCleanupHandoff = Readonly<{
  sourcePublicationIds: readonly string[];
  environment: 'preview' | 'production';
  objects: readonly Readonly<{ objectId: string }>[];
  workflowRunIds: readonly string[];
}>;

/**
 * Locks cleanup sources in the same order as publication finalization:
 * package (owned by the caller) -> publication -> attempt -> object.
 *
 * A FK-backed attempt or object insert must acquire a conflicting lock on the
 * publication, so the returned inventory stays stable until the caller's
 * transaction either deletes the package or rolls back.
 */
export const lockPublicationCleanupHandoff = Effect.fn('publication.lock-publication-cleanup-handoff')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Effect.fn.Return<LockedPublicationCleanupHandoff | null, unknown> {
  const lockedPublications = yield* awaitPort(transaction
    .select({
      releasePublicationId: workshopReleasePublications.releasePublicationId,
      inputEnvelope: workshopReleasePublications.inputEnvelope,
      inputHash: workshopReleasePublications.inputHash,
    })
    .from(workshopReleasePublications)
    .where(eq(workshopReleasePublications.packageRecordId, packageRecordId))
    .orderBy(asc(workshopReleasePublications.releasePublicationId))
    .for('update'));
  const publicationIds = lockedPublications.map(({ releasePublicationId }) => (
    releasePublicationId
  ));
  if (publicationIds.length === 0) return null;

  const lockedAttempts = yield* awaitPort(transaction
    .select({
      releasePublicationId: workshopPublicationAttempts.releasePublicationId,
      attemptId: workshopPublicationAttempts.attemptId,
    })
    .from(workshopPublicationAttempts)
    .where(and(
      inArray(workshopPublicationAttempts.releasePublicationId, publicationIds),
      eq(workshopPublicationAttempts.status, 'running'),
    ))
    .orderBy(
      asc(workshopPublicationAttempts.releasePublicationId),
      asc(workshopPublicationAttempts.attemptId),
    )
    .for('update'));
  const lockedObjects = yield* awaitPort(transaction
    .select({
      objectId: workshopReleasePublicationObjects.objectId,
      releasePublicationId: workshopReleasePublicationObjects.releasePublicationId,
      packageRecordId: workshopReleasePublicationObjects.packageRecordId,
      environment: workshopReleasePublicationObjects.environment,
      kind: workshopReleasePublicationObjects.kind,
      store: workshopReleasePublicationObjects.store,
      storeIdentity: workshopReleasePublicationObjects.storeIdentity,
      publicOrigin: workshopReleasePublicationObjects.publicOrigin,
      buildPlanHash: workshopReleasePublicationObjects.buildPlanHash,
      normalizerVersion: workshopReleasePublicationObjects.normalizerVersion,
      ordinal: workshopReleasePublicationObjects.ordinal,
    })
    .from(workshopReleasePublicationObjects)
    .where(inArray(workshopReleasePublicationObjects.releasePublicationId, publicationIds))
    .orderBy(
      asc(workshopReleasePublicationObjects.releasePublicationId),
      asc(workshopReleasePublicationObjects.ordinal),
    )
    .for('update'));

  const sourcePublicationIds = [...new Set(lockedObjects.map(({ releasePublicationId }) => releasePublicationId))].sort();
  if (sourcePublicationIds.length === 0) return null;
  // An attempt without a planned object has not been allowed to issue a put.
  const sources = new Set(sourcePublicationIds);
  const workflowRunIds = lockedAttempts
    .filter((attempt) => sources.has(attempt.releasePublicationId))
    .map(({ attemptId }) => publicationWorkflowRunId(attemptId))
    .sort();

  const publicationById = new Map(lockedPublications.map((publication) => [
    publication.releasePublicationId,
    publication,
  ]));
  const cleanupPlans = sourcePublicationIds.map((releasePublicationId) => {
    const publication = publicationById.get(releasePublicationId);
    if (!publication) throw new Error('Publication cleanup source disappeared while locked');
    if (canonicalJsonSha256(publication.inputEnvelope) !== publication.inputHash) {
      throw new Error('Publication cleanup source failed its frozen build-plan hash');
    }
    const plan = decodePersistedPublicationBuildPlan(
      publication.inputEnvelope,
      publication.inputHash,
    ).data;
    if (plan.configuration !== 'configured') {
      throw new Error('Publication cleanup source has no configured environment');
    }
    return { releasePublicationId, publication, plan };
  });
  const firstPlan = cleanupPlans[0]?.plan;
  if (!firstPlan) return null;
  const cleanupPlanById = new Map(cleanupPlans.map((source) => [
    source.releasePublicationId,
    source,
  ]));
  if (
    cleanupPlans.some(({ plan }) => (
      plan.environment !== firstPlan.environment
    ))
    || lockedObjects.some((object) => (
      object.packageRecordId !== packageRecordId
      || object.environment !== firstPlan.environment
      || (object.kind === 'asset' && object.store !== 'public')
      || (
        object.storeIdentity !== (
          object.store === 'public'
            ? firstPlan.publicStoreIdentity
            : privateStoreIdentityForEnvironment(firstPlan.environment)
        )
      )
      || object.publicOrigin !== cleanupPlanById.get(object.releasePublicationId)?.plan.publicOrigin
      || object.buildPlanHash
        !== cleanupPlanById.get(object.releasePublicationId)?.publication.inputHash
    ))
  ) {
    throw new Error('Publication cleanup sources cross an aggregate or Store boundary');
  }

  return Object.freeze({
    sourcePublicationIds: Object.freeze(sourcePublicationIds),
    environment: firstPlan.environment,
    objects: Object.freeze(lockedObjects.map(({ objectId }) => Object.freeze({ objectId }))),
    workflowRunIds: Object.freeze(workflowRunIds),
  });
});

/**
 * Copies the locked ledgers into records that deliberately have no FK back to
 * the package aggregate. Source columns are read again by INSERT ... SELECT so
 * the handoff cannot accidentally omit a newly added identity field.
 */
export const persistPublicationCleanupHandoff = Effect.fn('publication.persist-publication-cleanup-handoff')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    handoff: LockedPublicationCleanupHandoff;
    cleanupBatchId: string;
    packageRecordId: string;
    requestedAt: Date;
    generateCleanupRecordId: () => string;
  }>,
): Effect.fn.Return<void, unknown> {
  const {
    handoff,
    cleanupBatchId,
    packageRecordId,
    requestedAt,
    generateCleanupRecordId,
  } = input;
  const cleanupItems = handoff.objects.map(({ objectId }) => ({
    objectId,
    cleanupItemId: cleanupRecordIdSchema.parse(generateCleanupRecordId()),
  }));
  yield* awaitPort(transaction.insert(workshopBlobCleanupBatches).values({
    cleanupBatchId,
    sourcePackageRecordId: packageRecordId,
    environment: handoff.environment,
    store: 'mixed',
    storeIdentity: 'workshop-publication-mixed-v1',
    status: handoff.workflowRunIds.length === 0 ? 'pending' : 'waiting_for_workflows',
    sourcePublicationCount: handoff.sourcePublicationIds.length,
    itemCount: cleanupItems.length,
    pendingWorkflowRunIds: [...handoff.workflowRunIds],
    requestedAt,
    updatedAt: requestedAt,
  }));
  yield* awaitPort(transaction.insert(workshopBlobCleanupSources).values(
    handoff.sourcePublicationIds.map((sourceReleasePublicationId) => ({
      cleanupBatchId,
      sourceReleasePublicationId,
    })),
  ));

  if (cleanupItems.length > 0) {
    const itemIdMappings = sql.join(cleanupItems.map(({ objectId, cleanupItemId }) => (
      sql`(${objectId}::uuid, ${cleanupItemId}::uuid)`
    )), sql.raw(', '));
    yield* awaitPort(transaction.execute(sql`
      insert into ${workshopBlobCleanupItems} (
        "cleanup_item_id", "cleanup_batch_id", "source_release_publication_id",
        "source_object_id", "source_object_status", "ordinal", "build_plan_hash",
        "object_inventory_hash", "owner_package_record_id", "owner_package_id",
        "owner_version", "kind", "asset_id", "environment", "store",
        "store_identity", "public_origin", "pathname", "url", "download_url",
        "etag", "blob_id", "sha256", "byte_length", "normalizer_version", "mime_type",
        "content_type", "width", "height", "created_at", "updated_at"
      )
      select mapping.cleanup_item_id, ${cleanupBatchId}::uuid,
        ${workshopReleasePublicationObjects.releasePublicationId},
        ${workshopReleasePublicationObjects.objectId},
        ${workshopReleasePublicationObjects.status},
        ${workshopReleasePublicationObjects.ordinal},
        ${workshopReleasePublicationObjects.buildPlanHash},
        ${workshopReleasePublicationObjects.objectInventoryHash},
        ${workshopReleasePublicationObjects.packageRecordId},
        ${workshopPackages.packageId},
        ${workshopReleasePublicationObjects.version},
        ${workshopReleasePublicationObjects.kind}::text
          ::workshop_blob_cleanup_object_kind,
        ${workshopReleasePublicationObjects.assetId},
        ${workshopReleasePublicationObjects.environment},
        ${workshopReleasePublicationObjects.store},
        ${workshopReleasePublicationObjects.storeIdentity},
        ${workshopReleasePublicationObjects.publicOrigin},
        ${workshopReleasePublicationObjects.pathname},
        ${workshopReleasePublicationObjects.url},
        ${workshopReleasePublicationObjects.downloadUrl},
        ${workshopReleasePublicationObjects.etag},
        ${workshopReleasePublicationObjects.blobId},
        ${workshopReleasePublicationObjects.sha256},
        ${workshopReleasePublicationObjects.byteLength},
        ${workshopReleasePublicationObjects.normalizerVersion},
        ${workshopReleasePublicationObjects.mimeType},
        ${workshopReleasePublicationObjects.contentType},
        ${workshopReleasePublicationObjects.width},
        ${workshopReleasePublicationObjects.height},
        ${requestedAt}, ${requestedAt}
      from ${workshopReleasePublicationObjects}
      inner join ${workshopPackages}
        on ${workshopPackages.packageRecordId}
          = ${workshopReleasePublicationObjects.packageRecordId}
      inner join (values ${itemIdMappings})
        as mapping(source_object_id, cleanup_item_id)
        on mapping.source_object_id = ${workshopReleasePublicationObjects.objectId}
      order by ${workshopReleasePublicationObjects.releasePublicationId},
        ${workshopReleasePublicationObjects.ordinal}
    `));
  }
});

/** A Registry ReleaseDocument object, locked by Registry, that cleanup takes over. */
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

/**
 * Adds Registry's ReleaseDocument objects to the package's cleanup batch,
 * creating the batch unless the publication handoff already did
 * (`existingBatch`). Returns whether it recorded any object.
 */
export const persistRegistryReleaseDocumentCleanup = Effect.fn('publication.persist-registry-release-document-cleanup')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    handoff: Readonly<{
      objects: readonly RegistryReleaseDocumentCleanupObject[];
      environment: 'preview' | 'production';
      storeIdentity: 'workshop-blob-public' | 'workshop-preview-blob-public';
    }>;
    cleanupBatchId: string;
    packageRecordId: string;
    requestedAt: Date;
    existingBatch: boolean;
    generateCleanupRecordId: () => string;
  }>,
): Effect.fn.Return<boolean, unknown> {
  if (input.handoff.objects.length === 0) return false;
  const sourcePublicationIds = [...new Set(input.handoff.objects.map(
    ({ releasePublicationId }) => releasePublicationId,
  ))].sort();
  if (!input.existingBatch) {
    yield* awaitPort(transaction.insert(workshopBlobCleanupBatches).values({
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
    }));
  }

  const insertedSources = yield* awaitPort(transaction.insert(workshopBlobCleanupSources).values(
    sourcePublicationIds.map((sourceReleasePublicationId) => ({
      cleanupBatchId: input.cleanupBatchId,
      sourceReleasePublicationId,
    })),
  ).onConflictDoNothing().returning({
    sourceReleasePublicationId: workshopBlobCleanupSources.sourceReleasePublicationId,
  }));
  const items = input.handoff.objects.map((object) => ({
    cleanupItemId: cleanupRecordIdSchema.parse(input.generateCleanupRecordId()),
    cleanupBatchId: input.cleanupBatchId,
    sourceReleasePublicationId: object.releasePublicationId,
    sourceObjectId: object.objectId,
    sourceObjectStatus: object.status,
    // The deletion trigger pins this Registry sort key. Cleanup breaks ties by item ID.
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
  yield* awaitPort(transaction.insert(workshopBlobCleanupItems).values(items));
  if (input.existingBatch) {
    yield* awaitPort(transaction.update(workshopBlobCleanupBatches).set({
      sourcePublicationCount: sql`${workshopBlobCleanupBatches.sourcePublicationCount}
        + ${insertedSources.length}`,
      itemCount: sql`${workshopBlobCleanupBatches.itemCount} + ${items.length}`,
      updatedAt: input.requestedAt,
    }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, input.cleanupBatchId)));
  }
  return true;
});
