import 'server-only';

import {
  and,
  asc,
  count,
  eq,
  inArray,
  lte,
  or,
  sql,
} from 'drizzle-orm';

import {
  blobCleanupItemDataSchemaV1,
  publicationFailureCodec,
  publicationFailureDataSchemaV1,
  type BlobCleanupItemDataV1,
  type PublicationFailureV1,
} from '@daoyuan/publication/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopBlobCleanupRuns,
  workshopPackageReleaseAssets,
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';

import {
  PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
  type WorkshopPublicationCleanupRuntimePersistence,
} from './cleanup-service';
import {
  decodePersistedPublicationFailure,
  publicationCanonicalHash,
} from './canonical';

type CleanupBatchRow = typeof workshopBlobCleanupBatches.$inferSelect;
type CleanupItemRow = typeof workshopBlobCleanupItems.$inferSelect;

function iso(value: Date): string {
  return value.toISOString();
}

function failureEnvelope(failure: PublicationFailureV1) {
  const envelope = publicationFailureCodec.encode(
    publicationFailureDataSchemaV1.parse(failure),
  );
  return Object.freeze({ envelope, hash: publicationCanonicalHash(envelope) });
}

function decodeFailureEnvelope(
  envelope: unknown | null,
  expectedHash: string | null,
) {
  if ((envelope === null) !== (expectedHash === null)) {
    throw new TypeError('Publication cleanup failure identity is incomplete');
  }
  return envelope === null
    ? null
    : decodePersistedPublicationFailure(envelope, expectedHash!);
}

function safeFailure(
  code: string,
  retryable: boolean,
  safeMessage: string,
): PublicationFailureV1 {
  return publicationFailureDataSchemaV1.parse({
    code,
    classification: 'cleanup',
    retryable,
    safeMessage,
  });
}

const cleanupBlockedFailure = safeFailure(
  'PUBLICATION_CLEANUP_IDENTITY_CONFLICT',
  false,
  'Publication cleanup is blocked by a live or published source identity',
);
function destination(row: CleanupItemRow) {
  if (
    row.url === null
    || row.etag === null
    || row.contentType === null
  ) return null;
  if (row.store === 'public') {
    return row.downloadUrl === null ? null : {
      store: 'public' as const,
      url: row.url,
      downloadUrl: row.downloadUrl,
      etag: row.etag,
      contentType: row.contentType,
    };
  }
  return row.store === 'private' && row.downloadUrl === null
    ? {
        store: 'private' as const,
        url: row.url,
        etag: row.etag,
        contentType: row.contentType,
      }
    : null;
}

function mapItem(row: CleanupItemRow): BlobCleanupItemDataV1 {
  const object = row.kind === 'asset'
    ? {
        kind: 'asset' as const,
        assetId: row.assetId === null ? null : `asset_${row.assetId}`,
        blobId: row.blobId,
        sha256: row.sha256,
        normalizerVersion: row.normalizerVersion,
        mimeType: row.mimeType,
        width: row.width,
        height: row.height,
        byteLength: row.byteLength,
      }
    : row.kind === 'artifact'
      ? {
        kind: 'artifact' as const,
        sha256: row.sha256,
        byteLength: row.byteLength,
      }
      : {
          kind: 'registry_release_document' as const,
          sha256: row.sha256!,
          byteLength: row.byteLength!,
          mediaType: 'application/json' as const,
        };
  const common = {
    cleanupItemId: row.cleanupItemId,
    cleanupBatchId: row.cleanupBatchId,
    sourceReleasePublicationId: row.sourceReleasePublicationId,
    sourceObjectId: row.sourceObjectId,
    ordinal: row.ordinal,
    buildPlanHash: row.buildPlanHash,
    objectInventoryHash: row.objectInventoryHash,
    environment: row.environment,
    store: row.store,
    storeIdentity: row.storeIdentity,
    publicOrigin: row.publicOrigin,
    owner: {
      packageRecordId: row.ownerPackageRecordId,
      packageId: row.ownerPackageId,
      version: row.ownerVersion,
    },
    pathname: row.pathname,
    object,
    destination: destination(row),
    attemptCount: row.attemptCount,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
  const failure = decodeFailureEnvelope(row.failureEnvelope, row.failureHash);
  return blobCleanupItemDataSchemaV1.parse({
    ...common,
    status: row.status,
    nextAttemptAt: row.nextAttemptAt === null ? null : iso(row.nextAttemptAt),
    deletedAt: row.deletedAt === null ? null : iso(row.deletedAt),
    failure,
  });
}

/**
 * Checks the given source objects, or every source object in the batch,
 * including deleted items, when none are given.
 */
async function batchIsUnsafe(
  transaction: WorkshopDatabaseTransaction,
  batch: CleanupBatchRow,
  sourceObjectIds?: readonly string[],
): Promise<boolean> {
  const [sourcePackage] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    batch.sourcePackageRecordId,
  )).limit(1);
  if (sourcePackage) return true;
  if (sourceObjectIds?.length === 0) return false;
  const batchSourceObjectIds = () => transaction.select({
    sourceObjectId: workshopBlobCleanupItems.sourceObjectId,
  }).from(workshopBlobCleanupItems).where(eq(
    workshopBlobCleanupItems.cleanupBatchId,
    batch.cleanupBatchId,
  ));
  const [[artifactReference], [assetReference]] = await Promise.all([
    transaction.select({ objectId: workshopPackageReleases.artifactObjectId })
      .from(workshopPackageReleases)
      .where(sourceObjectIds === undefined
        ? inArray(workshopPackageReleases.artifactObjectId, batchSourceObjectIds())
        : inArray(workshopPackageReleases.artifactObjectId, sourceObjectIds))
      .limit(1),
    transaction.select({ objectId: workshopPackageReleaseAssets.objectId })
      .from(workshopPackageReleaseAssets)
      .where(sourceObjectIds === undefined
        ? inArray(workshopPackageReleaseAssets.objectId, batchSourceObjectIds())
        : inArray(workshopPackageReleaseAssets.objectId, sourceObjectIds))
      .limit(1),
  ]);
  return Boolean(artifactReference || assetReference);
}

async function lockClaimedBatch(
  transaction: WorkshopDatabaseTransaction,
  cleanupBatchId: string,
  claimUpdatedAt: string,
): Promise<CleanupBatchRow | null> {
  const [batch] = await transaction.select().from(workshopBlobCleanupBatches).where(and(
    eq(workshopBlobCleanupBatches.cleanupBatchId, cleanupBatchId),
    eq(workshopBlobCleanupBatches.status, 'running'),
    eq(workshopBlobCleanupBatches.updatedAt, new Date(claimUpdatedAt)),
  )).for('update');
  return batch ?? null;
}

async function loadLockedItem(
  transaction: WorkshopDatabaseTransaction,
  cleanupBatchId: string,
  cleanupItemId: string,
): Promise<CleanupItemRow | null> {
  const [item] = await transaction.select().from(workshopBlobCleanupItems).where(and(
    eq(workshopBlobCleanupItems.cleanupBatchId, cleanupBatchId),
    eq(workshopBlobCleanupItems.cleanupItemId, cleanupItemId),
  )).for('update');
  return item ?? null;
}

function dueItem(claimedAt: Date) {
  return or(
    inArray(workshopBlobCleanupItems.status, ['pending', 'deleting']),
    and(
      eq(workshopBlobCleanupItems.status, 'failed'),
      lte(workshopBlobCleanupItems.nextAttemptAt, claimedAt),
    ),
  );
}

/** Summarizes remaining batch work without transferring its item rows. */
async function readBatchWork(
  transaction: WorkshopDatabaseTransaction,
  cleanupBatchId: string,
  claimedAt: Date,
) {
  const [work] = await transaction.select({
    dueCount: sql<number>`count(*) filter (where ${dueItem(claimedAt)})::integer`,
    nextAttemptAt: sql<Date | null>`min(${workshopBlobCleanupItems.nextAttemptAt})
      filter (where ${workshopBlobCleanupItems.status} = 'failed'
        and ${workshopBlobCleanupItems.nextAttemptAt} > ${claimedAt})`
      .mapWith(workshopBlobCleanupItems.nextAttemptAt),
    hasUndeletedItems: sql<boolean>`coalesce(bool_or(
      ${workshopBlobCleanupItems.status} <> 'deleted'), false)`,
  }).from(workshopBlobCleanupItems).where(eq(
    workshopBlobCleanupItems.cleanupBatchId,
    cleanupBatchId,
  ));
  if (!work) throw new Error('Publication cleanup work summary disappeared');
  return work;
}

async function moveToDeleting(
  transaction: WorkshopDatabaseTransaction,
  row: CleanupItemRow,
): Promise<CleanupItemRow> {
  if (row.status === 'deleting' || destination(row) === null) return row;
  const [deleting] = await transaction.update(workshopBlobCleanupItems).set({
    status: 'deleting',
    attemptCount: row.attemptCount + 1,
    failureEnvelope: null,
    failureHash: null,
    nextAttemptAt: null,
    deletedAt: null,
    updatedAt: sql`greatest(statement_timestamp(), ${workshopBlobCleanupItems.updatedAt}
      + interval '1 microsecond')`,
  }).where(eq(
    workshopBlobCleanupItems.cleanupItemId,
    row.cleanupItemId,
  )).returning();
  if (!deleting) throw new Error('Publication cleanup claim lost its item');
  return deleting;
}

export function createDrizzleWorkshopPublicationCleanupPersistence():
WorkshopPublicationCleanupRuntimePersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopPublicationCleanupRuntimePersistence<
    WorkshopDatabaseTransaction
  > = {
    async claimBatch(transaction, input) {
      const claimedAt = new Date(input.claimedAt);
      const [batch] = await transaction.select().from(
        workshopBlobCleanupBatches,
      ).where(eq(
        workshopBlobCleanupBatches.cleanupBatchId,
        input.cleanupBatchId,
      )).for('update');
      if (!batch) {
        return Object.freeze({ kind: 'completed' });
      }
      if (batch.environment !== input.environment) {
        throw new Error('Publication cleanup batch crosses an environment boundary');
      }
      if (batch.status === 'succeeded') {
        return Object.freeze({ kind: 'completed' });
      }
      if (batch.status === 'failed') {
        const persistedFailure = decodeFailureEnvelope(
          batch.failureEnvelope,
          batch.failureHash,
        );
        if (persistedFailure === null) {
          throw new TypeError('Failed publication cleanup batch has no failure identity');
        }
        if (persistedFailure.data.retryable !== true) {
          return Object.freeze({ kind: 'terminal' });
        }
      }
      if (
        batch.status === 'running'
        && batch.updatedAt > new Date(input.staleBefore)
      ) {
        return Object.freeze({
          kind: 'lease_held',
          retryAt: new Date(batch.updatedAt.getTime() + 5 * 60 * 1_000).toISOString(),
        });
      }

      // Every item writer must also transition this locked parent, so item
      // reads below stay consistent without locking the whole batch.
      const unsafe = await batchIsUnsafe(transaction, batch);
      const claimTimestamp = new Date(Math.max(
        claimedAt.getTime(),
        batch.updatedAt.getTime() + 1,
      ));
      if (unsafe) {
        if (batch.status === 'waiting_for_workflows') {
          throw new Error('Waiting publication cleanup has an unsafe live source identity');
        }
        const blocked = failureEnvelope(cleanupBlockedFailure);
        const [settled] = await transaction.update(workshopBlobCleanupBatches).set({
          status: 'failed',
          startedAt: batch.startedAt ?? claimTimestamp,
          finishedAt: claimTimestamp,
          failureEnvelope: blocked.envelope,
          failureHash: blocked.hash,
          updatedAt: claimTimestamp,
        }).where(eq(
          workshopBlobCleanupBatches.cleanupBatchId,
          batch.cleanupBatchId,
        )).returning({ cleanupBatchId: workshopBlobCleanupBatches.cleanupBatchId });
        if (!settled) throw new Error('Publication cleanup block settlement disappeared');
        return Object.freeze({ kind: 'blocked', cleanupBatchId: batch.cleanupBatchId });
      }

      if (batch.status === 'waiting_for_workflows') {
        const [claimedBatch] = await transaction.update(workshopBlobCleanupBatches).set({
          updatedAt: claimTimestamp,
        }).where(eq(
          workshopBlobCleanupBatches.cleanupBatchId,
          batch.cleanupBatchId,
        )).returning({ updatedAt: workshopBlobCleanupBatches.updatedAt });
        if (!claimedBatch) throw new Error('Publication cleanup claim disappeared');
        const candidateRuns = await transaction.select({
          workflowRunId: workshopBlobCleanupRuns.workflowRunId,
        }).from(workshopBlobCleanupRuns).where(and(
          eq(workshopBlobCleanupRuns.cleanupBatchId, batch.cleanupBatchId),
          eq(workshopBlobCleanupRuns.status, 'active'),
        )).orderBy(asc(workshopBlobCleanupRuns.workflowRunId)).limit(
          input.maxWorkflowRunsPerBatch + 1,
        );
        const hasMoreRuns = candidateRuns.length > input.maxWorkflowRunsPerBatch;
        const runs = candidateRuns.slice(0, input.maxWorkflowRunsPerBatch);
        if (runs.length === 0) {
          throw new Error('Waiting publication cleanup batch has no active Workflow runs');
        }
        return Object.freeze({
          kind: 'waiting',
          cleanupBatchId: batch.cleanupBatchId,
          claimUpdatedAt: iso(claimedBatch.updatedAt),
          workflowRuns: Object.freeze(runs.map((run) => Object.freeze(run))),
          hasMoreRuns,
        });
      }

      const work = await readBatchWork(transaction, batch.cleanupBatchId, claimedAt);
      const nextAttemptAt = work.nextAttemptAt === null ? null : iso(work.nextAttemptAt);
      if (batch.status === 'failed' && work.dueCount === 0 && nextAttemptAt !== null) {
        return Object.freeze({ kind: 'not_due', nextAttemptAt });
      }
      if (
        batch.status === 'failed'
        && work.dueCount === 0
        && work.hasUndeletedItems
      ) {
        throw new Error('Retryable publication cleanup batch has no eligible item');
      }

      const [claimedBatch] = await transaction.update(workshopBlobCleanupBatches).set({
        status: 'running',
        startedAt: batch.startedAt ?? claimTimestamp,
        finishedAt: null,
        failureEnvelope: null,
        failureHash: null,
        // This timestamp is also the recovery fence. Persist an exact
        // millisecond value so the JS Date round-trip cannot lose PG
        // microseconds and make every later CAS miss.
        updatedAt: claimTimestamp,
      }).where(eq(
        workshopBlobCleanupBatches.cleanupBatchId,
        batch.cleanupBatchId,
      )).returning({ updatedAt: workshopBlobCleanupBatches.updatedAt });
      if (!claimedBatch) throw new Error('Publication cleanup claim disappeared');

      const dueRows = await transaction.select().from(workshopBlobCleanupItems).where(and(
        eq(workshopBlobCleanupItems.cleanupBatchId, batch.cleanupBatchId),
        dueItem(claimedAt),
      )).orderBy(asc(workshopBlobCleanupItems.ordinal))
        .limit(input.maxItemsPerBatch)
        .for('update');
      const hasMoreItems = work.dueCount > input.maxItemsPerBatch;
      const claimedItems: BlobCleanupItemDataV1[] = [];
      for (const row of dueRows) {
        const claimedItem = destination(row) === null
          ? row
          : await moveToDeleting(transaction, row);
        claimedItems.push(mapItem(claimedItem));
      }
      return Object.freeze({
        kind: 'cleanup',
        cleanupBatchId: batch.cleanupBatchId,
        claimUpdatedAt: iso(claimedBatch.updatedAt),
        items: Object.freeze(claimedItems),
        hasMoreItems,
        nextAttemptAt,
      });
    },

    async renewBatchClaim(transaction, input) {
      const renewedAt = new Date(input.renewedAt);
      if (renewedAt <= new Date(input.claimUpdatedAt)) {
        throw new RangeError('Publication cleanup heartbeat must advance its fence');
      }
      const [renewed] = await transaction.update(workshopBlobCleanupBatches).set({
        updatedAt: renewedAt,
      }).where(and(
        eq(workshopBlobCleanupBatches.cleanupBatchId, input.cleanupBatchId),
        inArray(workshopBlobCleanupBatches.status, ['waiting_for_workflows', 'running']),
        eq(workshopBlobCleanupBatches.updatedAt, new Date(input.claimUpdatedAt)),
      )).returning({
        updatedAt: workshopBlobCleanupBatches.updatedAt,
      });
      return renewed ? iso(renewed.updatedAt) : null;
    },

    async recordWorkflowRunsTerminal(transaction, input) {
      const [batch] = await transaction.select().from(workshopBlobCleanupBatches).where(and(
        eq(workshopBlobCleanupBatches.cleanupBatchId, input.cleanupBatchId),
        eq(workshopBlobCleanupBatches.status, 'waiting_for_workflows'),
        eq(workshopBlobCleanupBatches.updatedAt, new Date(input.claimUpdatedAt)),
      )).for('update');
      if (!batch) return false;
      if (input.workflowRunIds.length > 0) {
        await transaction.update(workshopBlobCleanupRuns).set({
          status: 'terminal',
          terminalAt: sql`greatest(${new Date(input.terminalAt)},
            ${workshopBlobCleanupRuns.registeredAt})`,
          updatedAt: sql`greatest(${new Date(input.terminalAt)},
            ${workshopBlobCleanupRuns.updatedAt} + interval '1 microsecond')`,
        }).where(and(
          eq(workshopBlobCleanupRuns.cleanupBatchId, input.cleanupBatchId),
          eq(workshopBlobCleanupRuns.status, 'active'),
          inArray(workshopBlobCleanupRuns.workflowRunId, input.workflowRunIds),
        ));
      }
      const [terminal] = await transaction.select({ value: count() }).from(
        workshopBlobCleanupRuns,
      ).where(and(
        eq(workshopBlobCleanupRuns.cleanupBatchId, input.cleanupBatchId),
        eq(workshopBlobCleanupRuns.status, 'terminal'),
      ));
      const terminalCount = terminal?.value ?? 0;
      await transaction.update(workshopBlobCleanupBatches).set({
        terminatedRunCount: terminalCount,
        status: terminalCount === batch.runCount ? 'pending' : 'waiting_for_workflows',
        updatedAt: sql`greatest(${new Date(input.terminalAt)},
          ${workshopBlobCleanupBatches.updatedAt} + interval '1 microsecond')`,
      }).where(eq(
        workshopBlobCleanupBatches.cleanupBatchId,
        input.cleanupBatchId,
      ));
      return true;
    },

    async assertItemDeletable(transaction, input) {
      const batch = await lockClaimedBatch(
        transaction,
        input.cleanupBatchId,
        input.claimUpdatedAt,
      );
      if (!batch) return 'fence_lost';
      const item = await loadLockedItem(
        transaction,
        input.cleanupBatchId,
        input.cleanupItemId,
      );
      if (!item || item.attemptCount !== input.expectedAttemptCount) return 'fence_lost';
      return await batchIsUnsafe(transaction, batch, [item.sourceObjectId])
        ? 'blocked'
        : 'deletable';
    },

    async freezeItemDestination(transaction, input) {
      const batch = await lockClaimedBatch(
        transaction,
        input.cleanupBatchId,
        input.claimUpdatedAt,
      );
      if (!batch) return null;
      const item = await loadLockedItem(transaction, input.cleanupBatchId, input.cleanupItemId);
      if (
        !item
        || item.attemptCount !== input.expectedAttemptCount
        || item.sourceObjectStatus !== 'planned'
        || destination(item) !== null
        || !['pending', 'failed'].includes(item.status)
      ) return null;
      const [updated] = await transaction.update(workshopBlobCleanupItems).set({
        url: input.destination.url,
        downloadUrl: input.destination.store === 'public'
          ? input.destination.downloadUrl
          : null,
        etag: input.destination.etag,
        contentType: input.destination.contentType,
        updatedAt: sql`greatest(${new Date(input.updatedAt)},
          ${workshopBlobCleanupItems.updatedAt} + interval '1 microsecond')`,
      }).where(eq(workshopBlobCleanupItems.cleanupItemId, input.cleanupItemId)).returning();
      return updated ? mapItem(updated) : null;
    },

    async beginItemDeletion(transaction, input) {
      const batch = await lockClaimedBatch(
        transaction,
        input.cleanupBatchId,
        input.claimUpdatedAt,
      );
      if (!batch) return null;
      const item = await loadLockedItem(transaction, input.cleanupBatchId, input.cleanupItemId);
      if (
        !item
        || item.attemptCount !== input.expectedAttemptCount
        || !['pending', 'failed'].includes(item.status)
        || destination(item) === null
      ) return null;
      const [updated] = await transaction.update(workshopBlobCleanupItems).set({
        status: 'deleting',
        attemptCount: item.attemptCount + 1,
        failureEnvelope: null,
        failureHash: null,
        nextAttemptAt: null,
        deletedAt: null,
        updatedAt: sql`greatest(${new Date(input.updatedAt)},
          ${workshopBlobCleanupItems.updatedAt} + interval '1 microsecond')`,
      }).where(eq(workshopBlobCleanupItems.cleanupItemId, input.cleanupItemId)).returning();
      return updated ? mapItem(updated) : null;
    },

    async recordItemDeleted(transaction, input) {
      const batch = await lockClaimedBatch(
        transaction,
        input.cleanupBatchId,
        input.claimUpdatedAt,
      );
      if (!batch) return false;
      const item = await loadLockedItem(transaction, input.cleanupBatchId, input.cleanupItemId);
      if (
        !item
        || item.attemptCount !== input.expectedAttemptCount
        || !['pending', 'failed', 'deleting'].includes(item.status)
      ) return false;
      const [updated] = await transaction.update(workshopBlobCleanupItems).set({
        status: 'deleted',
        attemptCount: item.status === 'deleting'
          ? item.attemptCount
          : item.attemptCount + 1,
        failureEnvelope: null,
        failureHash: null,
        nextAttemptAt: null,
        deletedAt: new Date(input.deletedAt),
        updatedAt: sql`greatest(${new Date(input.deletedAt)},
          ${workshopBlobCleanupItems.updatedAt} + interval '1 microsecond')`,
      }).where(eq(workshopBlobCleanupItems.cleanupItemId, input.cleanupItemId)).returning({
        cleanupItemId: workshopBlobCleanupItems.cleanupItemId,
      });
      if (!updated) return false;
      // The locked parent serializes item transitions and this item was not
      // deleted before, so one increment keeps the counter exact. The
      // deferred integrity trigger still recounts at commit.
      const [closed] = await transaction.update(workshopBlobCleanupBatches).set({
        deletedItemCount: sql`${workshopBlobCleanupBatches.deletedItemCount} + 1`,
      }).where(eq(
        workshopBlobCleanupBatches.cleanupBatchId,
        input.cleanupBatchId,
      )).returning({
        cleanupBatchId: workshopBlobCleanupBatches.cleanupBatchId,
      });
      return Boolean(closed);
    },

    async recordItemFailure(transaction, input) {
      const batch = await lockClaimedBatch(
        transaction,
        input.cleanupBatchId,
        input.claimUpdatedAt,
      );
      if (!batch) return false;
      const item = await loadLockedItem(transaction, input.cleanupBatchId, input.cleanupItemId);
      if (
        !item
        || item.status !== 'deleting'
        || item.attemptCount !== input.expectedAttemptCount
      ) return false;
      const failure = failureEnvelope(input.failure);
      const [updated] = await transaction.update(workshopBlobCleanupItems).set({
        status: 'failed',
        failureEnvelope: failure.envelope,
        failureHash: failure.hash,
        nextAttemptAt: input.nextAttemptAt === null ? null : new Date(input.nextAttemptAt),
        updatedAt: sql`greatest(${new Date(input.failedAt)},
          ${workshopBlobCleanupItems.updatedAt} + interval '1 microsecond')`,
      }).where(eq(workshopBlobCleanupItems.cleanupItemId, input.cleanupItemId)).returning({
        cleanupItemId: workshopBlobCleanupItems.cleanupItemId,
      });
      return Boolean(updated);
    },

    async completeBatch(transaction, input) {
      const batch = await lockClaimedBatch(
        transaction,
        input.cleanupBatchId,
        input.claimUpdatedAt,
      );
      if (!batch) return 'fence_lost';
      const [deleted] = await transaction.select({ value: count() }).from(
        workshopBlobCleanupItems,
      ).where(and(
        eq(workshopBlobCleanupItems.cleanupBatchId, input.cleanupBatchId),
        eq(workshopBlobCleanupItems.status, 'deleted'),
      ));
      const deletedItemCount = deleted?.value ?? 0;
      if (deletedItemCount !== batch.itemCount) {
        const failure = failureEnvelope(PUBLICATION_CLEANUP_INCOMPLETE_FAILURE);
        await transaction.update(workshopBlobCleanupBatches).set({
          status: 'failed',
          deletedItemCount,
          failureEnvelope: failure.envelope,
          failureHash: failure.hash,
          finishedAt: new Date(input.completedAt),
          updatedAt: sql`greatest(${new Date(input.completedAt)},
            ${workshopBlobCleanupBatches.updatedAt} + interval '1 microsecond')`,
        }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, input.cleanupBatchId));
        return 'incomplete';
      }
      const [updated] = await transaction.update(workshopBlobCleanupBatches).set({
        status: 'succeeded',
        deletedItemCount,
        failureEnvelope: null,
        failureHash: null,
        finishedAt: new Date(input.completedAt),
        updatedAt: sql`greatest(${new Date(input.completedAt)},
          ${workshopBlobCleanupBatches.updatedAt} + interval '1 microsecond')`,
      }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, input.cleanupBatchId)).returning({
        cleanupBatchId: workshopBlobCleanupBatches.cleanupBatchId,
      });
      return updated ? 'completed' : 'fence_lost';
    },

    async recordBatchFailure(transaction, input) {
      const batch = await lockClaimedBatch(
        transaction,
        input.cleanupBatchId,
        input.claimUpdatedAt,
      );
      if (!batch) return false;
      const failure = failureEnvelope(input.failure);
      const [deleted] = await transaction.select({ value: count() }).from(
        workshopBlobCleanupItems,
      ).where(and(
        eq(workshopBlobCleanupItems.cleanupBatchId, input.cleanupBatchId),
        eq(workshopBlobCleanupItems.status, 'deleted'),
      ));
      const [updated] = await transaction.update(workshopBlobCleanupBatches).set({
        status: 'failed',
        deletedItemCount: deleted?.value ?? 0,
        failureEnvelope: failure.envelope,
        failureHash: failure.hash,
        finishedAt: new Date(input.failedAt),
        updatedAt: sql`greatest(${new Date(input.failedAt)},
          ${workshopBlobCleanupBatches.updatedAt} + interval '1 microsecond')`,
      }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, input.cleanupBatchId)).returning({
        cleanupBatchId: workshopBlobCleanupBatches.cleanupBatchId,
      });
      return Boolean(updated);
    },
  };
  return Object.freeze(persistence);
}
