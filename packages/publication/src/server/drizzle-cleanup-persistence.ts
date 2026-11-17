import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  sql,
} from 'drizzle-orm';

import {
  blobCleanupItemDataSchemaV1,
  type BlobCleanupItemDataV1,
} from '@daoyuan/publication/domain';
import {
  publicationFailureCodec,
  type PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopPackageReleaseAssets,
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublicationObjects,
} from '@daoyuan/database/workshop/schema';

import type { WorkshopPublicationCleanupRuntimePersistence } from './cleanup-service';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import {
  decodePersistedPublicationFailure,
} from './canonical';

type CleanupBatchRow = typeof workshopBlobCleanupBatches.$inferSelect;
type CleanupItemRow = typeof workshopBlobCleanupItems.$inferSelect;

function iso(value: Date): string {
  return value.toISOString();
}

const cleanupBlockedFailure: PublicationFailureV1 = {
  code: 'PUBLICATION_CLEANUP_IDENTITY_CONFLICT',
  classification: 'cleanup',
  retryable: false,
  safeMessage: 'Publication cleanup is blocked by a live or published source identity',
};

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
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
  return blobCleanupItemDataSchemaV1.parse({
    ...common,
    status: row.status,
    deletedAt: row.deletedAt === null ? null : iso(row.deletedAt),
  });
}

/**
 * Checks every source object in the batch, including deleted items. A batch
 * is also unsafe while any publication still names one of its objects: a
 * package-shared image belongs to every release that holds it, so it is
 * removed only once nothing in the package refers to it.
 */
async function batchIsUnsafe(
  transaction: WorkshopDatabaseTransaction,
  batch: CleanupBatchRow,
): Promise<boolean> {
  const [sourcePackage] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    batch.sourcePackageRecordId,
  )).limit(1);
  if (sourcePackage) return true;
  const batchSourceObjectIds = () => transaction.select({
    sourceObjectId: workshopBlobCleanupItems.sourceObjectId,
  }).from(workshopBlobCleanupItems).where(eq(
    workshopBlobCleanupItems.cleanupBatchId,
    batch.cleanupBatchId,
  ));
  const [[artifactReference], [assetReference], [liveObject]] = await Promise.all([
    transaction.select({ objectId: workshopPackageReleases.artifactObjectId })
      .from(workshopPackageReleases)
      .where(inArray(workshopPackageReleases.artifactObjectId, batchSourceObjectIds()))
      .limit(1),
    transaction.select({ objectId: workshopPackageReleaseAssets.objectId })
      .from(workshopPackageReleaseAssets)
      .where(inArray(workshopPackageReleaseAssets.objectId, batchSourceObjectIds()))
      .limit(1),
    transaction.select({ objectId: workshopReleasePublicationObjects.objectId })
      .from(workshopReleasePublicationObjects)
      .innerJoin(workshopBlobCleanupItems, and(
        eq(workshopBlobCleanupItems.cleanupBatchId, batch.cleanupBatchId),
        eq(workshopBlobCleanupItems.environment, workshopReleasePublicationObjects.environment),
        eq(workshopBlobCleanupItems.storeIdentity, workshopReleasePublicationObjects.storeIdentity),
        eq(workshopBlobCleanupItems.pathname, workshopReleasePublicationObjects.pathname),
      ))
      .limit(1),
  ]);
  return Boolean(artifactReference || assetReference || liveObject);
}

async function lockBatch(transaction: WorkshopDatabaseTransaction, cleanupBatchId: string) {
  const [batch] = await transaction.select().from(workshopBlobCleanupBatches)
    .where(eq(workshopBlobCleanupBatches.cleanupBatchId, cleanupBatchId)).for('update');
  return batch ?? null;
}

function isTerminal(batch: CleanupBatchRow) {
  if (batch.status !== 'failed') return false;
  if (batch.failureEnvelope === null || batch.failureHash === null) {
    throw new TypeError('Failed publication cleanup batch has no failure identity');
  }
  return !decodePersistedPublicationFailure(batch.failureEnvelope, batch.failureHash).data.retryable;
}

function canClean(batch: CleanupBatchRow | null): batch is CleanupBatchRow {
  return batch !== null && (batch.status === 'pending' || (
    batch.status === 'failed' && !isTerminal(batch)
  ));
}

function itemIdentity(cleanupBatchId: string, cleanupItemId: string) {
  return and(
    eq(workshopBlobCleanupItems.cleanupBatchId, cleanupBatchId),
    eq(workshopBlobCleanupItems.cleanupItemId, cleanupItemId),
    eq(workshopBlobCleanupItems.status, 'pending'),
  );
}

function updateTime(column: typeof workshopBlobCleanupBatches.updatedAt | typeof workshopBlobCleanupItems.updatedAt, now: Date) {
  return sql`greatest(${now}, ${column} + interval '1 microsecond')`;
}

async function setBatchFailure(
  transaction: WorkshopDatabaseTransaction,
  batch: CleanupBatchRow,
  failure: PublicationFailureV1,
  failedAt: Date,
) {
  const envelope = publicationFailureCodec.encode(failure);
  await transaction.update(workshopBlobCleanupBatches).set({
    status: 'failed',
    failureEnvelope: envelope,
    failureHash: canonicalJsonSha256(envelope),
    startedAt: batch.startedAt ?? new Date(Math.max(failedAt.getTime(), batch.requestedAt.getTime())),
    finishedAt: sql`greatest(${failedAt}, ${workshopBlobCleanupBatches.startedAt}, ${workshopBlobCleanupBatches.requestedAt})`,
    updatedAt: updateTime(workshopBlobCleanupBatches.updatedAt, failedAt),
  }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, batch.cleanupBatchId));
}

export function createDrizzleWorkshopPublicationCleanupPersistence():
WorkshopPublicationCleanupRuntimePersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopPublicationCleanupRuntimePersistence<WorkshopDatabaseTransaction> = {
    async readBatch(transaction, input) {
      const batch = await lockBatch(transaction, input.cleanupBatchId);
      if (!batch) return { kind: 'completed' };
      if (batch.environment !== input.environment) {
        throw new Error('Publication cleanup batch crosses an environment boundary');
      }
      if (batch.status === 'succeeded') return { kind: 'completed' };
      if (isTerminal(batch)) return { kind: 'terminal' };
      if (batch.status === 'waiting_for_workflows') {
        return {
          kind: 'waiting',
          workflowRunIds: batch.pendingWorkflowRunIds.slice(0, input.maxWorkflowRuns),
        };
      }
      if (await batchIsUnsafe(transaction, batch)) {
        await setBatchFailure(transaction, batch, cleanupBlockedFailure, input.now);
        return { kind: 'terminal' };
      }
      const rows = await transaction.select().from(workshopBlobCleanupItems).where(and(
        eq(workshopBlobCleanupItems.cleanupBatchId, batch.cleanupBatchId),
        eq(workshopBlobCleanupItems.status, 'pending'),
      )).orderBy(asc(workshopBlobCleanupItems.ordinal), asc(workshopBlobCleanupItems.cleanupItemId))
        .limit(input.maxItems);
      return {
        kind: 'cleanup',
        items: rows.map(mapItem),
        hasMoreItems: batch.itemCount - batch.deletedItemCount > input.maxItems,
      };
    },

    async forgetTerminalWorkflowRuns(transaction, input) {
      const batch = await lockBatch(transaction, input.cleanupBatchId);
      if (batch?.status !== 'waiting_for_workflows') return;
      const terminal = new Set(input.workflowRunIds);
      const pendingWorkflowRunIds = batch.pendingWorkflowRunIds.filter(id => !terminal.has(id));
      if (pendingWorkflowRunIds.length === batch.pendingWorkflowRunIds.length) return;
      await transaction.update(workshopBlobCleanupBatches).set({
        pendingWorkflowRunIds,
        status: pendingWorkflowRunIds.length === 0 ? 'pending' : 'waiting_for_workflows',
        updatedAt: updateTime(workshopBlobCleanupBatches.updatedAt, input.now),
      }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, batch.cleanupBatchId));
    },

    async freezeItemDestination(transaction, input) {
      const batch = await lockBatch(transaction, input.cleanupBatchId);
      if (!canClean(batch)) return null;
      const where = itemIdentity(input.cleanupBatchId, input.cleanupItemId);
      const [item] = await transaction.select().from(workshopBlobCleanupItems).where(where);
      if (!item) return null;
      const frozen = mapItem(item).destination;
      if (frozen !== null) return frozen;
      const [updated] = await transaction.update(workshopBlobCleanupItems).set({
        url: input.destination.url,
        downloadUrl: input.destination.store === 'public' ? input.destination.downloadUrl : null,
        etag: input.destination.etag,
        contentType: input.destination.contentType,
        updatedAt: updateTime(workshopBlobCleanupItems.updatedAt, input.now),
      }).where(where).returning({ id: workshopBlobCleanupItems.cleanupItemId });
      return updated ? input.destination : null;
    },

    async recordItemDeleted(transaction, input) {
      const batch = await lockBatch(transaction, input.cleanupBatchId);
      if (!canClean(batch)) return;
      const [updated] = await transaction.update(workshopBlobCleanupItems).set({
        status: 'deleted',
        deletedAt: sql`greatest(${input.now}, ${workshopBlobCleanupItems.createdAt})`,
        updatedAt: updateTime(workshopBlobCleanupItems.updatedAt, input.now),
      }).where(itemIdentity(input.cleanupBatchId, input.cleanupItemId))
        .returning({ id: workshopBlobCleanupItems.cleanupItemId });
      if (!updated) return;
      await transaction.update(workshopBlobCleanupBatches).set({
        deletedItemCount: sql`${workshopBlobCleanupBatches.deletedItemCount} + 1`,
        updatedAt: updateTime(workshopBlobCleanupBatches.updatedAt, input.now),
      }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, batch.cleanupBatchId));
    },

    async completeBatch(transaction, input) {
      const batch = await lockBatch(transaction, input.cleanupBatchId);
      if (!batch || batch.status === 'succeeded') return 'completed';
      if (isTerminal(batch)) return 'terminal';
      if (batch.status === 'waiting_for_workflows' || batch.deletedItemCount !== batch.itemCount) return 'continue';
      await transaction.update(workshopBlobCleanupBatches).set({
        status: 'succeeded',
        failureEnvelope: null,
        failureHash: null,
        startedAt: batch.startedAt ?? new Date(Math.max(input.now.getTime(), batch.requestedAt.getTime())),
        finishedAt: sql`greatest(${input.now}, ${workshopBlobCleanupBatches.startedAt}, ${workshopBlobCleanupBatches.requestedAt})`,
        updatedAt: updateTime(workshopBlobCleanupBatches.updatedAt, input.now),
      }).where(eq(workshopBlobCleanupBatches.cleanupBatchId, batch.cleanupBatchId));
      return 'completed';
    },

    async recordBatchFailure(transaction, input) {
      const batch = await lockBatch(transaction, input.cleanupBatchId);
      if (!canClean(batch)) return false;
      const [pending] = await transaction.select({ id: workshopBlobCleanupItems.cleanupItemId })
        .from(workshopBlobCleanupItems).where(itemIdentity(input.cleanupBatchId, input.cleanupItemId));
      if (!pending) return false;
      await setBatchFailure(transaction, batch, input.failure, input.now);
      return true;
    },
  };
  return Object.freeze(persistence);
}
