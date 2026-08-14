import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { privateStoreIdentityForEnvironment } from '@/modules/publication/domain';
import {
  decodePersistedPublicationBuildPlan,
} from '@/modules/publication/server/canonical';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopBlobCleanupRuns,
  workshopBlobCleanupSources,
  workshopPublicationAttempts,
  workshopPackages,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
} from '@/platform/database/schema';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

const cleanupRecordIdSchema = z.uuidv7();

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

export type LockedPublicationCleanupHandoff = Readonly<{
  sourcePublicationIds: readonly string[];
  environment: 'preview' | 'production';
  objects: readonly Readonly<{ objectId: string }>[];
  runs: readonly Readonly<{
    attemptId: string;
    releasePublicationId: string;
    workflowRunId: string;
  }>[];
}>;

/**
 * Locks cleanup sources in the same order as publication finalization:
 * package (owned by the caller) -> publication -> attempt -> object.
 *
 * A FK-backed attempt or object insert must acquire a conflicting lock on the
 * publication, so the returned inventory stays stable until the caller's
 * transaction either deletes the package or rolls back.
 */
export async function lockPublicationCleanupHandoff(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Promise<LockedPublicationCleanupHandoff | null> {
  const lockedPublications = await transaction
    .select({
      releasePublicationId: workshopReleasePublications.releasePublicationId,
      inputEnvelope: workshopReleasePublications.inputEnvelope,
      inputHash: workshopReleasePublications.inputHash,
    })
    .from(workshopReleasePublications)
    .where(eq(workshopReleasePublications.packageRecordId, packageRecordId))
    .orderBy(asc(workshopReleasePublications.releasePublicationId))
    .for('update');
  const publicationIds = lockedPublications.map(({ releasePublicationId }) => (
    releasePublicationId
  ));
  if (publicationIds.length === 0) return null;

  const lockedAttempts = await transaction
    .select({
      attemptId: workshopPublicationAttempts.attemptId,
      releasePublicationId: workshopPublicationAttempts.releasePublicationId,
      workflowRunId: workshopPublicationAttempts.workflowRunId,
    })
    .from(workshopPublicationAttempts)
    .where(inArray(workshopPublicationAttempts.releasePublicationId, publicationIds))
    .orderBy(
      asc(workshopPublicationAttempts.releasePublicationId),
      asc(workshopPublicationAttempts.attemptId),
    )
    .for('update');
  const lockedObjects = await transaction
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
    .for('update');

  const runs = lockedAttempts.filter((attempt): attempt is typeof attempt & {
    workflowRunId: string;
  } => attempt.workflowRunId !== null);
  const sourcePublicationIds = [...new Set([
    ...lockedObjects.map(({ releasePublicationId }) => releasePublicationId),
    ...runs.map(({ releasePublicationId }) => releasePublicationId),
  ])].sort();
  if (sourcePublicationIds.length === 0) return null;

  const publicationById = new Map(lockedPublications.map((publication) => [
    publication.releasePublicationId,
    publication,
  ]));
  const cleanupPlans = sourcePublicationIds.map((releasePublicationId) => {
    const publication = publicationById.get(releasePublicationId);
    if (!publication) throw new Error('Publication cleanup source disappeared while locked');
    if (canonicalHash(publication.inputEnvelope) !== publication.inputHash) {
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
    runs: Object.freeze(runs.map((run) => Object.freeze(run))),
  });
}

/**
 * Copies the locked ledgers into records that deliberately have no FK back to
 * the package aggregate. Source columns are read again by INSERT ... SELECT so
 * the handoff cannot accidentally omit a newly added identity field.
 */
export async function persistPublicationCleanupHandoff(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    handoff: LockedPublicationCleanupHandoff;
    cleanupBatchId: string;
    packageRecordId: string;
    requestedAt: Date;
    generateCleanupRecordId: () => string;
  }>,
): Promise<void> {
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
  const cleanupRuns = handoff.runs.map((run) => ({
    run,
    cleanupRunId: cleanupRecordIdSchema.parse(generateCleanupRecordId()),
  }));

  await transaction.insert(workshopBlobCleanupBatches).values({
    cleanupBatchId,
    sourcePackageRecordId: packageRecordId,
    environment: handoff.environment,
    store: 'mixed',
    storeIdentity: 'workshop-publication-mixed-v1',
    status: cleanupRuns.length === 0 ? 'pending' : 'waiting_for_workflows',
    sourcePublicationCount: handoff.sourcePublicationIds.length,
    itemCount: cleanupItems.length,
    runCount: cleanupRuns.length,
    requestedAt,
    updatedAt: requestedAt,
  });
  await transaction.insert(workshopBlobCleanupSources).values(
    handoff.sourcePublicationIds.map((sourceReleasePublicationId) => ({
      cleanupBatchId,
      sourceReleasePublicationId,
    })),
  );

  if (cleanupItems.length > 0) {
    const itemIdMappings = sql.join(cleanupItems.map(({ objectId, cleanupItemId }) => (
      sql`(${objectId}::uuid, ${cleanupItemId}::uuid)`
    )), sql.raw(', '));
    await transaction.execute(sql`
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
    `);
  }

  if (cleanupRuns.length > 0) {
    const runIdMappings = sql.join(cleanupRuns.map(({ run, cleanupRunId }) => (
      sql`(${run.attemptId}::uuid, ${cleanupRunId}::uuid)`
    )), sql.raw(', '));
    await transaction.execute(sql`
      insert into ${workshopBlobCleanupRuns} (
        "cleanup_run_id", "cleanup_batch_id", "source_release_publication_id",
        "source_attempt_id", "workflow_run_id", "status", "registered_at", "updated_at"
      )
      select mapping.cleanup_run_id, ${cleanupBatchId}::uuid,
        ${workshopPublicationAttempts.releasePublicationId},
        ${workshopPublicationAttempts.attemptId},
        ${workshopPublicationAttempts.workflowRunId},
        'active'::workshop_blob_cleanup_run_status, ${requestedAt}, ${requestedAt}
      from ${workshopPublicationAttempts}
      inner join (values ${runIdMappings})
        as mapping(source_attempt_id, cleanup_run_id)
        on mapping.source_attempt_id = ${workshopPublicationAttempts.attemptId}
      where ${workshopPublicationAttempts.workflowRunId} is not null
      order by ${workshopPublicationAttempts.releasePublicationId},
        ${workshopPublicationAttempts.attemptId}
    `);
  }
}
