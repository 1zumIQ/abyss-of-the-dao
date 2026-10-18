import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  count,
  eq,
  exists,
  inArray,
  lte,
  or,
  sql,
} from 'drizzle-orm';

import {
  blobCleanupItemDataSchemaV3,
  publicationFailureCodec,
  publicationFailureDataSchemaV1,
  type BlobCleanupItemDataV3,
  type PublicationFailureV1,
} from '@/modules/publication/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopBlobCleanupRuns,
  workshopPackageReleaseAssets,
  workshopPackageReleases,
  workshopPackages,
} from '@/platform/database/schema';

import {
  PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
  type PublicationCleanupClaim,
  type WorkshopPublicationCleanupRuntimePersistence,
} from './cleanup-service';
import { decodePersistedPublicationFailure } from './canonical';

type CleanupBatchRow = typeof workshopBlobCleanupBatches.$inferSelect;
type CleanupItemRow = typeof workshopBlobCleanupItems.$inferSelect;

function iso(value: Date): string {
  return value.toISOString();
}

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function failureEnvelope(failure: PublicationFailureV1) {
  const envelope = publicationFailureCodec.encode(
    publicationFailureDataSchemaV1.parse(failure),
  );
  return Object.freeze({ envelope, hash: canonicalHash(envelope) });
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

function mapItem(row: CleanupItemRow): BlobCleanupItemDataV3 {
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
  return blobCleanupItemDataSchemaV3.parse({
    ...common,
    status: row.status,
    nextAttemptAt: row.nextAttemptAt === null ? null : iso(row.nextAttemptAt),
    deletedAt: row.deletedAt === null ? null : iso(row.deletedAt),
    failure,
  });
}

async function batchIsUnsafe(
  transaction: WorkshopDatabaseTransaction,
  batch: CleanupBatchRow,
  sourceObjectIds: readonly string[],
): Promise<boolean> {
  const [sourcePackage] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    batch.sourcePackageRecordId,
  )).limit(1);
  if (sourcePackage) return true;
  if (sourceObjectIds.length === 0) return false;
  const [[artifactReference], [assetReference]] = await Promise.all([
    transaction.select({ objectId: workshopPackageReleases.artifactObjectId })
      .from(workshopPackageReleases)
      .where(inArray(workshopPackageReleases.artifactObjectId, sourceObjectIds))
      .limit(1),
    transaction.select({ objectId: workshopPackageReleaseAssets.objectId })
      .from(workshopPackageReleaseAssets)
      .where(inArray(workshopPackageReleaseAssets.objectId, sourceObjectIds))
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

function dueItem(row: CleanupItemRow, claimedAt: Date): boolean {
  if (row.status === 'deleted') return false;
  if (row.status === 'pending' || row.status === 'deleting') return true;
  return row.nextAttemptAt !== null && row.nextAttemptAt <= claimedAt;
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
    async claimWork(transaction, input) {
      const claimedAt = new Date(input.claimedAt);
      const dueFailedItem = exists(
        transaction.select({ value: sql`1` }).from(workshopBlobCleanupItems).where(and(
          eq(
            workshopBlobCleanupItems.cleanupBatchId,
            workshopBlobCleanupBatches.cleanupBatchId,
          ),
          or(
            eq(workshopBlobCleanupItems.status, 'pending'),
            eq(workshopBlobCleanupItems.status, 'deleting'),
            and(
              eq(workshopBlobCleanupItems.status, 'failed'),
              lte(workshopBlobCleanupItems.nextAttemptAt, claimedAt),
            ),
          ),
        )),
      );
      const candidateBatches = await transaction.select().from(
        workshopBlobCleanupBatches,
      ).where(and(
        eq(workshopBlobCleanupBatches.environment, input.environment),
        or(
          and(
            eq(workshopBlobCleanupBatches.status, 'waiting_for_workflows'),
            lte(workshopBlobCleanupBatches.updatedAt, new Date(input.pollBefore)),
          ),
          eq(workshopBlobCleanupBatches.status, 'pending'),
          and(
            eq(workshopBlobCleanupBatches.status, 'running'),
            lte(workshopBlobCleanupBatches.updatedAt, new Date(input.staleBefore)),
          ),
          and(
            eq(workshopBlobCleanupBatches.status, 'failed'),
            sql`${workshopBlobCleanupBatches.failureEnvelope}
              #>> '{data,retryable}' = 'true'`,
            lte(workshopBlobCleanupBatches.updatedAt, new Date(input.retryBefore)),
            dueFailedItem,
          ),
        ),
      )).orderBy(
        asc(workshopBlobCleanupBatches.updatedAt),
        asc(workshopBlobCleanupBatches.cleanupBatchId),
      ).limit(input.limit + 1).for('update', { skipLocked: true });

      const claims: PublicationCleanupClaim[] = [];
      let hasMore = candidateBatches.length > input.limit;
      const batches = candidateBatches.slice(0, input.limit);
      for (const batch of batches) {
        if (batch.status === 'failed') {
          try {
            const persistedFailure = decodeFailureEnvelope(
              batch.failureEnvelope,
              batch.failureHash,
            );
            if (persistedFailure?.data.retryable !== true) continue;
          } catch {
            continue;
          }
        }
        const claimTimestamp = new Date(Math.max(
          claimedAt.getTime(),
          batch.updatedAt.getTime() + 1,
        ));
        const itemRows = await transaction.select().from(
          workshopBlobCleanupItems,
        ).where(eq(
          workshopBlobCleanupItems.cleanupBatchId,
          batch.cleanupBatchId,
        )).orderBy(asc(workshopBlobCleanupItems.ordinal)).for('update');
        const unsafe = await batchIsUnsafe(
          transaction,
          batch,
          itemRows.map(({ sourceObjectId }) => sourceObjectId),
        );
        const [claimedBatch] = await transaction.update(workshopBlobCleanupBatches).set({
          ...(batch.status === 'waiting_for_workflows'
            ? {}
            : {
                status: 'running' as const,
                startedAt: batch.startedAt ?? claimTimestamp,
                finishedAt: null,
                failureEnvelope: null,
                failureHash: null,
              }),
          // This timestamp is also the recovery fence. Persist an exact
          // millisecond value so the JS Date round-trip cannot lose PG
          // microseconds and make every later CAS miss.
          updatedAt: claimTimestamp,
        }).where(eq(
          workshopBlobCleanupBatches.cleanupBatchId,
          batch.cleanupBatchId,
        )).returning();
        if (!claimedBatch) continue;
        const claimUpdatedAt = iso(claimedBatch.updatedAt);

        if (unsafe) {
          if (claimedBatch.status === 'running') {
            const blocked = failureEnvelope(cleanupBlockedFailure);
            await transaction.update(workshopBlobCleanupBatches).set({
              status: 'failed',
              failureEnvelope: blocked.envelope,
              failureHash: blocked.hash,
              finishedAt: sql`greatest(statement_timestamp(),
                ${workshopBlobCleanupBatches.updatedAt} + interval '1 microsecond')`,
              updatedAt: sql`greatest(statement_timestamp(),
                ${workshopBlobCleanupBatches.updatedAt} + interval '1 microsecond')`,
            }).where(eq(
              workshopBlobCleanupBatches.cleanupBatchId,
              batch.cleanupBatchId,
            ));
          }
          claims.push(Object.freeze({ kind: 'blocked', cleanupBatchId: batch.cleanupBatchId }));
          continue;
        }

        if (claimedBatch.status === 'waiting_for_workflows') {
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
          hasMore ||= hasMoreRuns;
          claims.push(Object.freeze({
            kind: 'waiting',
            cleanupBatchId: batch.cleanupBatchId,
            claimUpdatedAt,
            workflowRuns: Object.freeze(runs.map((run) => Object.freeze(run))),
            hasMoreRuns,
          }));
          continue;
        }

        const dueRows = itemRows.filter((row) => dueItem(row, claimedAt));
        const hasMoreItems = dueRows.length > input.maxItemsPerBatch;
        hasMore ||= hasMoreItems;
        const claimedItems: BlobCleanupItemDataV3[] = [];
        for (const row of dueRows.slice(0, input.maxItemsPerBatch)) {
          const claimedItem = destination(row) === null
            ? row
            : await moveToDeleting(transaction, row);
          claimedItems.push(mapItem(claimedItem));
        }
        claims.push(Object.freeze({
          kind: 'cleanup',
          cleanupBatchId: batch.cleanupBatchId,
          claimUpdatedAt,
          items: Object.freeze(claimedItems),
          hasMoreItems,
        }));
      }
      return Object.freeze({
        claims: Object.freeze(claims),
        hasMore,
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
      if (!batch) return false;
      const item = await loadLockedItem(
        transaction,
        input.cleanupBatchId,
        input.cleanupItemId,
      );
      if (!item || item.attemptCount !== input.expectedAttemptCount) return false;
      return !(await batchIsUnsafe(transaction, batch, [item.sourceObjectId]));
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
      return Boolean(updated);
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
      if (!batch) return false;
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
        return false;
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
      return Boolean(updated);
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
