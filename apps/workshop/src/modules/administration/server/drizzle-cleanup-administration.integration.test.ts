import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { WorkshopCleanupAdministrationError } from '@/modules/administration/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import { publicationFailureCodec } from '@/modules/publication/domain';
import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopBlobCleanupSources,
  workshopCleanupOutbox,
  workshopImageUploadIntents,
  workshopPublisherProfiles,
} from '@/platform/database/schema';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleWorkshopCleanupAdministrationPersistence } from './drizzle-cleanup-administration';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac39701',
  sourcePackage: '019b1022-8a8e-7a86-96e8-3d458ac39702',
  cleanupBatch: '019b1022-8a8e-7a86-96e8-3d458ac39703',
  sourcePublication: '019b1022-8a8e-7a86-96e8-3d458ac39704',
  sourceObject: '019b1022-8a8e-7a86-96e8-3d458ac39705',
  cleanupItem: '019b1022-8a8e-7a86-96e8-3d458ac39706',
  clientRequest: '019b1022-8a8e-7a86-96e8-3d458ac39707',
  outbox: '019b1022-8a8e-7a86-96e8-3d458ac39708',
  uploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac39709',
  uploadRequest: '019b1022-8a8e-7a86-96e8-3d458ac3970a',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac3970b',
});

const actor: WorkshopActor = Object.freeze({
  profileId: ids.profile,
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['admin' as const],
});

let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await testDatabase.execute(async (database) => {
    await database.insert(workshopPublisherProfiles).values({
      profileId: ids.profile,
      discordSubjectKey: `dsk_v1_${'b'.repeat(64)}`,
      publisherId: actor.publisherId,
      lastKnownUsername: 'cleanup-admin',
      lastKnownDisplayName: 'Cleanup Admin',
      publicDisplayName: 'Cleanup Admin',
    });
  });
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function seedPersistedRows(
  operation: (database: WorkshopDatabase) => Promise<void>,
): Promise<void> {
  await testDatabase.database.exec('set session_replication_role = replica');
  try {
    await testDatabase.execute(operation);
  } finally {
    await testDatabase.database.exec('set session_replication_role = origin');
  }
}

describe('Drizzle Workshop cleanup administration', () => {
  it('rejects corrupted Publication failure identity before recovery is scheduled', async () => {
    const failureEnvelope = publicationFailureCodec.encode({
      code: 'PUBLICATION_CLEANUP_RETRYABLE',
      classification: 'cleanup',
      retryable: true,
      safeMessage: 'Publication cleanup can be retried',
    });
    const dueAt = new Date('2030-01-01T00:00:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopBlobCleanupBatches).values({
        cleanupBatchId: ids.cleanupBatch,
        sourcePackageRecordId: ids.sourcePackage,
        environment: 'preview',
        store: 'public',
        storeIdentity: 'workshop-preview-blob-public',
        status: 'failed',
        sourcePublicationCount: 1,
        itemCount: 1,
        deletedItemCount: 0,
        runCount: 0,
        terminatedRunCount: 0,
        failureEnvelope,
        failureHash: '0'.repeat(64),
        requestedAt: dueAt,
        startedAt: dueAt,
        finishedAt: dueAt,
        updatedAt: dueAt,
      });
      await database.insert(workshopBlobCleanupSources).values({
        cleanupBatchId: ids.cleanupBatch,
        sourceReleasePublicationId: ids.sourcePublication,
      });
      await database.insert(workshopBlobCleanupItems).values({
        cleanupItemId: ids.cleanupItem,
        cleanupBatchId: ids.cleanupBatch,
        sourceReleasePublicationId: ids.sourcePublication,
        sourceObjectId: ids.sourceObject,
        sourceObjectStatus: 'planned',
        ordinal: 101,
        buildPlanHash: null,
        objectInventoryHash: null,
        ownerPackageRecordId: ids.sourcePackage,
        ownerPackageId: `mod:${actor.publisherId}.cleanup`,
        ownerVersion: '1.0.0',
        kind: 'registry_release_document',
        environment: 'preview',
        store: 'public',
        storeIdentity: 'workshop-preview-blob-public',
        publicOrigin: 'https://workshop.example',
        pathname: `packages/${ids.sourcePackage}/releases/1.0.0/release-document.json`,
        sha256: 'c'.repeat(64),
        byteLength: 128,
        mimeType: 'application/json',
        status: 'pending',
        createdAt: dueAt,
        updatedAt: dueAt,
      });
    });

    const persistence = createDrizzleWorkshopCleanupAdministrationPersistence();
    const now = new Date('2030-01-01T03:00:00.000Z');
    await expect(inTransaction((transaction) => persistence.listPublicationCleanup(
      transaction,
      'preview',
      now,
      { cursor: null, limit: 30 },
    ))).rejects.toMatchObject({
      code: 'CLEANUP_DATA_INTEGRITY_FAILED',
    } satisfies Partial<WorkshopCleanupAdministrationError>);
    await expect(inTransaction((transaction) => persistence.reprocessPublicationCleanup(
      transaction,
      ids.cleanupBatch,
      {
        actor,
        clientRequestId: ids.clientRequest,
        outboxId: ids.outbox,
        environment: 'preview',
        now,
      },
    ))).rejects.toMatchObject({
      code: 'CLEANUP_DATA_INTEGRITY_FAILED',
    } satisfies Partial<WorkshopCleanupAdministrationError>);

    const outbox = await testDatabase.execute((database) => (
      database.select({ outboxId: workshopCleanupOutbox.outboxId })
        .from(workshopCleanupOutbox)
    ));
    expect(outbox).toEqual([]);
  });

  it('projects the earliest authoritative due time for unreconciled ready uploads', async () => {
    const createdAt = new Date('2030-01-01T07:50:00.000Z');
    const cleanupDueAt = new Date('2030-01-01T08:00:00.000Z');
    const expiresAt = new Date('2030-01-01T12:00:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'ready',
        quarantinePathname: `quarantine/${ids.uploadIntent}/source`,
        declaredByteLength: 128,
        uploadedByteLength: 128,
        reservedBytes: 128,
        uploadedContentType: 'image/png',
        uploadedEtag: 'upload-etag',
        privateObjectId: ids.privateObject,
        cleanupNextAttemptAt: cleanupDueAt,
        uploadTokenExpiresAt: new Date('2030-01-01T07:55:00.000Z'),
        expiresAt,
        uploadedAt: new Date('2030-01-01T07:56:00.000Z'),
        readyAt: new Date('2030-01-01T07:57:00.000Z'),
        rawReconcileUntilAt: expiresAt,
        createdAt,
        updatedAt: cleanupDueAt,
      });
    });

    const persistence = createDrizzleWorkshopCleanupAdministrationPersistence();
    const result = await inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      new Date('2030-01-01T13:00:00.000Z'),
      { cursor: null, limit: 30 },
    ));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      uploadIntentId: ids.uploadIntent,
      plannedAt: cleanupDueAt.toISOString(),
    });
  });

  it('projects Workflow continuation after one minute without a two-hour domain wait', async () => {
    const updatedAt = new Date('2030-01-01T09:00:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopBlobCleanupBatches).values({
        cleanupBatchId: ids.cleanupBatch,
        sourcePackageRecordId: ids.sourcePackage,
        environment: 'preview',
        store: 'public',
        storeIdentity: 'workshop-preview-blob-public',
        status: 'waiting_for_workflows',
        sourcePublicationCount: 1,
        itemCount: 0,
        deletedItemCount: 0,
        runCount: 1,
        terminatedRunCount: 0,
        requestedAt: updatedAt,
        updatedAt,
      });
    });

    const persistence = createDrizzleWorkshopCleanupAdministrationPersistence();
    const result = await inTransaction((transaction) => (
      persistence.listPublicationCleanup(
        transaction,
        'preview',
        new Date('2030-01-01T12:00:00.000Z'),
        { cursor: null, limit: 30 },
      )
    ));

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      cleanupBatchId: ids.cleanupBatch,
      plannedAt: '2030-01-01T09:01:00.000Z',
    });
  });
});
