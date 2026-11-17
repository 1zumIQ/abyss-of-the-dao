import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';

import {
  WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_REPROCESS_EVENT_TYPE,
  WorkshopCleanupAdministrationError,
  scriptReviewReportCleanupReprocessAuditCodec,
} from '@daoyuan/workshop-governance/administration/domain';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { publicationFailureCodec } from '@daoyuan/publication/domain/shared';
import type { WorkshopDatabase, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopBlobCleanupSources,
  workshopCleanupOutbox,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopPublisherProfiles,
  workshopRoleGrants,
  workshopScriptReviewReportCleanups,
  workshopSecurityAuditEvents,
} from '@daoyuan/database/workshop/schema';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { workshopCleanupAdministrationCollaborators } from '@/app/workshop/_lib/cleanup-administration-runtime';

import {
  countStalledCleanupIssues,
  createDrizzleCleanupAdministrationPersistence,
} from '@daoyuan/workshop-governance/administration/server/cleanup/drizzle-persistence';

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
  reportPackage: '019b1022-8a8e-7a86-96e8-3d458ac3970c',
  otherReportPackage: '019b1022-8a8e-7a86-96e8-3d458ac3970d',
  reportAttempt: '019b1022-8a8e-7a86-96e8-3d458ac3970e',
  otherReportAttempt: '019b1022-8a8e-7a86-96e8-3d458ac3970f',
  reportSubmission: '019b1022-8a8e-7a86-96e8-3d458ac39710',
  laterClientRequest: '019b1022-8a8e-7a86-96e8-3d458ac39711',
  laterOutbox: '019b1022-8a8e-7a86-96e8-3d458ac39712',
});

const collaborators = workshopCleanupAdministrationCollaborators;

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
    await database.insert(workshopProfileUsage).values({ profileId: ids.profile });
    await database.insert(workshopRoleGrants).values({
      roleGrantId: '019b1022-8a8e-7a86-96e8-3d458ac3a0ff',
      profileId: ids.profile,
      role: 'admin',
      grantSource: 'bootstrap',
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
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.execute(operation);
  });
}

async function seedExpiredUploadIntent(
  database: WorkshopDatabase,
  createdAt: Date,
  expiredAt: Date,
): Promise<void> {
  await database.insert(workshopImageUploadIntents).values({
    uploadIntentId: ids.uploadIntent,
    clientRequestId: ids.uploadRequest,
    ownerProfileId: ids.profile,
    environment: 'preview',
    state: 'expired',
    declaredByteLength: 128,
    declaredMediaType: 'image/png',
    reservedBytes: 0,
    privateObjectId: ids.privateObject,
    uploadDeadlineAt: new Date(createdAt.getTime() + 3 * 60 * 1_000),
    quotaReleasedAt: expiredAt,
    expiredAt,
    createdAt,
    updatedAt: expiredAt,
  });
}

/** A report row the deletion copied; replica writes place its handoff at exact times. */
async function seedReportCleanup(
  database: WorkshopDatabase,
  row: Readonly<{
    attemptId: string;
    packageRecordId: string;
    state: 'pending' | 'deleted';
    createdAt: Date;
    failureCode: string | null;
    updatedAt: Date;
  }>,
): Promise<void> {
  await database.insert(workshopScriptReviewReportCleanups).values({
    attemptId: row.attemptId,
    submissionId: ids.reportSubmission,
    packageRecordId: row.packageRecordId,
    reportPathname: `packages/${row.packageRecordId}/submissions/${ids.reportSubmission}/script-review/${row.attemptId}/report.json`,
    reportSha256: 'd'.repeat(64),
    reportByteLength: 256,
    reportEtag: '"report-etag"',
    state: row.state,
    failureCode: row.failureCode,
    settledAt: row.state === 'pending' ? null : row.updatedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function reprocessRecord(
  now: Date,
  clientRequestId: string = ids.clientRequest,
  outboxId: string = ids.outbox,
) {
  return { actor, clientRequestId, outboxId, environment: 'preview' as const, now };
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

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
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

  it('rechecks an administrator banned after identity resolved them, under the actor lock', async () => {
    const createdAt = new Date('2030-01-01T07:30:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'reserved',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 8 * 1024 * 1024 + 128,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt: new Date('2030-01-01T07:33:00.000Z'),
        createdAt,
        updatedAt: createdAt,
      });
      await database.update(workshopPublisherProfiles)
        .set({ status: 'banned' })
        .where(eq(workshopPublisherProfiles.profileId, ids.profile));
    });

    await expect(inTransaction((transaction) => (
      createDrizzleCleanupAdministrationPersistence(collaborators).reprocessUploadCleanup(
        transaction,
        ids.uploadIntent,
        reprocessRecord(new Date('2030-01-01T08:00:00.000Z')),
      )
    ))).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    await expect(testDatabase.execute((database) => (
      database.select().from(workshopSecurityAuditEvents)
    ))).resolves.toEqual([]);
  });

  it('counts the stalled items of every lane for the navigation rail, up to its limit', async () => {
    const dueAt = new Date('2030-01-01T00:00:00.000Z');
    const now = new Date('2030-01-01T02:00:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'reserved',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 8 * 1024 * 1024 + 128,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt: dueAt,
        createdAt: new Date(dueAt.getTime() - 3 * 60 * 1_000),
        updatedAt: dueAt,
      });
      for (const [attemptId, packageRecordId] of [
        [ids.reportAttempt, ids.reportPackage],
        [ids.otherReportAttempt, ids.otherReportPackage],
      ] as const) {
        await seedReportCleanup(database, {
          attemptId,
          packageRecordId,
          state: 'pending',
          createdAt: dueAt,
          failureCode: null,
          updatedAt: dueAt,
        });
      }
    });

    const count = (limit: number, at = now) => inTransaction((transaction) => (
      countStalledCleanupIssues(collaborators, transaction, 'preview', at, limit)
    ));
    await expect(count(100)).resolves.toBe(3);
    await expect(count(2)).resolves.toBe(2);
    // Before the reports' reconciliation window ends only the overdue upload counts.
    await expect(count(100, new Date(now.getTime() - 1))).resolves.toBe(1);
    await expect(inTransaction((transaction) => (
      countStalledCleanupIssues(collaborators, transaction, 'production', now, 100)
    ))).resolves.toBe(2);
  });

  it('projects reserved upload expiry at the single upload deadline', async () => {
    const createdAt = new Date('2030-01-01T07:30:00.000Z');
    const uploadDeadlineAt = new Date('2030-01-01T07:33:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'reserved',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 8 * 1024 * 1024 + 128,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt,
        createdAt,
        updatedAt: createdAt,
      });
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    await expect(inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      new Date(uploadDeadlineAt.getTime() - 1),
      { cursor: null, limit: 30 },
    ))).resolves.toMatchObject({ items: [] });

    const result = await inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      uploadDeadlineAt,
      { cursor: null, limit: 30 },
    ));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      uploadIntentId: ids.uploadIntent,
      state: 'reserved',
      plannedAt: uploadDeadlineAt.toISOString(),
      overdueMilliseconds: 0,
      scheduling: false,
    });
  });

  it('names an item by its work\'s latest release and its publisher, and replies to a retry as shipped', async () => {
    const createdAt = new Date('2030-01-01T07:30:00.000Z');
    const uploadDeadlineAt = new Date('2030-01-01T07:33:00.000Z');
    const packageId = `mod:${actor.publisherId}.thunder`;
    await seedPersistedRows(async (database) => {
      await database.execute(sql`
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id, publisher_id,
          created_by_profile_id, first_published_at, availability_updated_at,
          created_at, updated_at
        ) values (
          ${ids.sourcePackage}, 'mod', 'thunder', ${ids.profile}, ${actor.publisherId},
          ${ids.profile}, ${createdAt}, ${createdAt}, ${createdAt}, ${createdAt}
        )
      `);
      for (const [index, version, title] of [[1, '1.0.0', '雷劫'], [2, '1.1.0', '雷劫重制']] as const) {
        const id = (suffix: number) => `019b1022-8a8e-7a86-96e8-3d458ac3a${index}${suffix.toString(16).padStart(2, '0')}`;
        await database.execute(sql`
          insert into workshop_package_releases (
            release_id, release_publication_id, build_id, package_record_id,
            content_hash, version, display_name, summary, tags, environment,
            manifest_envelope, manifest_hash, manifest_byte_length,
            signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
            published_at
          ) values (
            ${id(1)}, ${id(2)}, ${id(3)}, ${ids.sourcePackage},
            ${String(index).repeat(64)}, ${version}, ${title}, 'Thunder', array[]::text[], 'preview',
            '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
            ${String(index).repeat(64)}, 1, 'Ed25519', 'preview-key', 'preview', ${id(4)},
            ${new Date(createdAt.getTime() + index * 60_000)}
          )
        `);
      }
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        packageRecordId: ids.sourcePackage,
        draftId: ids.sourceObject,
        environment: 'preview',
        state: 'reserved',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 8 * 1024 * 1024 + 128,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt,
        createdAt,
        updatedAt: createdAt,
      });
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    const listed = await inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      uploadDeadlineAt,
      { cursor: null, limit: 30 },
    ));
    expect(listed.items).toEqual([expect.objectContaining({
      uploadIntentId: ids.uploadIntent,
      work: { packageRecordId: ids.sourcePackage, packageId, title: '雷劫重制' },
      publisher: {
        publisherId: actor.publisherId,
        displayName: 'Cleanup Admin',
        username: 'cleanup-admin',
      },
    })]);
    expect(listed.items[0]).not.toHaveProperty('title');

    const reply = await inTransaction((transaction) => persistence.reprocessUploadCleanup(
      transaction,
      ids.uploadIntent,
      reprocessRecord(uploadDeadlineAt),
    ));
    expect(reply.data.view).toMatchObject({
      uploadIntentId: ids.uploadIntent,
      title: `Image upload for ${packageId}`,
      packageLabel: packageId,
      publisherLabel: 'Cleanup Admin',
    });
    expect(reply.data.view).not.toHaveProperty('work');
  });

  it('projects processing upload expiry at the single upload deadline', async () => {
    const createdAt = new Date('2030-01-01T07:40:00.000Z');
    const uploadDeadlineAt = new Date('2030-01-01T07:43:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'processing',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 8 * 1024 * 1024,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt,
        createdAt,
        updatedAt: new Date('2030-01-01T07:42:00.000Z'),
      });
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    await expect(inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      new Date(uploadDeadlineAt.getTime() - 1),
      { cursor: null, limit: 30 },
    ))).resolves.toMatchObject({ items: [] });

    const result = await inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      uploadDeadlineAt,
      { cursor: null, limit: 30 },
    ));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      uploadIntentId: ids.uploadIntent,
      state: 'processing',
      plannedAt: uploadDeadlineAt.toISOString(),
      overdueMilliseconds: 0,
      scheduling: false,
    });
  });

  it('projects ready upload expiry at the single upload deadline', async () => {
    const createdAt = new Date('2030-01-01T07:50:00.000Z');
    const uploadDeadlineAt = new Date('2030-01-01T07:53:00.000Z');
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'ready',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 0,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt,
        readyAt: new Date('2030-01-01T07:52:00.000Z'),
        quotaReleasedAt: new Date('2030-01-01T07:51:00.000Z'),
        createdAt,
        updatedAt: new Date('2030-01-01T07:52:00.000Z'),
      });
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    const beforeDeadline = await inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      new Date(uploadDeadlineAt.getTime() - 1),
      { cursor: null, limit: 30 },
    ));
    expect(beforeDeadline.items).toEqual([]);

    const result = await inTransaction((transaction) => persistence.listUploadCleanup(
      transaction,
      'preview',
      uploadDeadlineAt,
      { cursor: null, limit: 30 },
    ));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      uploadIntentId: ids.uploadIntent,
      plannedAt: uploadDeadlineAt.toISOString(),
      overdueMilliseconds: 0,
      scheduling: false,
    });
  });

  it('projects an attached zero-reference canonical object as immediately due', async () => {
    const createdAt = new Date('2030-01-01T08:00:00.000Z');
    const uploadDeadlineAt = new Date('2030-01-01T08:03:00.000Z');
    const unreferencedAt = new Date('2030-01-01T08:04:00.000Z');
    const sha256 = 'c'.repeat(64);
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'attached',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 0,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt,
        readyAt: new Date('2030-01-01T08:02:00.000Z'),
        attachmentFingerprint: 'd'.repeat(64),
        attachedAssetId: ids.sourceObject,
        attachedDraftRevision: 1,
        attachedAt: new Date('2030-01-01T08:02:30.000Z'),
        quotaReleasedAt: new Date('2030-01-01T08:01:00.000Z'),
        createdAt,
        updatedAt: unreferencedAt,
      });
      await database.insert(workshopPrivateImageObjects).values({
        privateObjectId: ids.privateObject,
        sourceUploadIntentId: ids.uploadIntent,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'active',
        pathname: `canonical/${ids.privateObject}.webp`,
        blobUrl: 'https://private.example/canonical.webp',
        blobId: `sha256:${sha256}`,
        sha256,
        normalizerVersion: 'static-lossless-webp-v3',
        width: 16,
        height: 16,
        byteLength: 96,
        blurDataUrl: 'data:image/webp;base64,AAAA',
        etag: 'canonical-etag',
        referenceCount: 0,
        mutableReferenceCount: 0,
        unreferencedAt,
        createdAt: new Date('2030-01-01T08:02:00.000Z'),
        updatedAt: unreferencedAt,
      });
      await database.update(workshopProfileUsage).set({
        unpublishedPrivateBlobBytes: 96,
        updatedAt: unreferencedAt,
      }).where(eq(workshopProfileUsage.profileId, ids.profile));
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    const beforeDue = await inTransaction((transaction) => (
      persistence.listPrivateObjectCleanup(
        transaction,
        'preview',
        new Date(unreferencedAt.getTime() - 1),
        { cursor: null, limit: 30 },
      )
    ));
    expect(beforeDue.items).toEqual([]);

    const result = await inTransaction((transaction) => (
      persistence.listPrivateObjectCleanup(
        transaction,
        'preview',
        unreferencedAt,
        { cursor: null, limit: 30 },
      )
    ));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      privateObjectId: ids.privateObject,
      plannedAt: unreferencedAt.toISOString(),
      overdueMilliseconds: 0,
      scheduling: false,
    });
  });

  it('projects and reschedules a migrated expired owner with an active zero-ref object', async () => {
    const createdAt = new Date('2030-01-01T08:10:00.000Z');
    const objectCreatedAt = new Date('2030-01-01T08:11:00.000Z');
    const unreferencedAt = new Date('2030-01-01T08:13:00.000Z');
    const sha256 = 'e'.repeat(64);
    await seedPersistedRows(async (database) => {
      await seedExpiredUploadIntent(database, createdAt, unreferencedAt);
      await database.insert(workshopPrivateImageObjects).values({
        privateObjectId: ids.privateObject,
        sourceUploadIntentId: ids.uploadIntent,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'active',
        pathname: `canonical/${ids.privateObject}.webp`,
        blobUrl: 'https://private.example/migrated-canonical.webp',
        blobId: `sha256:${sha256}`,
        sha256,
        normalizerVersion: 'static-lossless-webp-v3',
        width: 16,
        height: 16,
        byteLength: 96,
        blurDataUrl: 'data:image/webp;base64,AAAA',
        etag: 'migrated-canonical-etag',
        referenceCount: 0,
        mutableReferenceCount: 0,
        unreferencedAt,
        createdAt: objectCreatedAt,
        updatedAt: unreferencedAt,
      });
      await database.update(workshopProfileUsage).set({
        unpublishedPrivateBlobBytes: 96,
        updatedAt: unreferencedAt,
      }).where(eq(workshopProfileUsage.profileId, ids.profile));
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    const projected = await inTransaction((transaction) => (
      persistence.listPrivateObjectCleanup(
        transaction,
        'preview',
        unreferencedAt,
        { cursor: null, limit: 30 },
      )
    ));
    expect(projected.items).toHaveLength(1);
    expect(projected.items[0]).toMatchObject({
      privateObjectId: ids.privateObject,
      plannedAt: unreferencedAt.toISOString(),
      overdueMilliseconds: 0,
    });

    const reprocessed = await inTransaction((transaction) => (
      persistence.reprocessPrivateObjectCleanup(transaction, ids.privateObject, {
        actor,
        clientRequestId: ids.clientRequest,
        outboxId: ids.outbox,
        environment: 'preview',
        now: unreferencedAt,
      })
    ));
    expect(reprocessed.data.result).toBe('reprocessing_scheduled');
    expect(reprocessed.createdOutboxId).toBe(ids.outbox);
    const outbox = await testDatabase.execute((database) => database.select({
      topic: workshopCleanupOutbox.topic,
      aggregateId: workshopCleanupOutbox.aggregateId,
      availableAt: workshopCleanupOutbox.availableAt,
    }).from(workshopCleanupOutbox));
    expect(outbox).toEqual([{
      topic: 'asset_gc',
      aggregateId: ids.privateObject,
      availableAt: unreferencedAt,
    }]);
    await expect(testDatabase.execute((database) => database.select({
      state: workshopPrivateImageObjects.state,
      pendingDeleteAt: workshopPrivateImageObjects.pendingDeleteAt,
    }).from(workshopPrivateImageObjects))).resolves.toEqual([{
      state: 'pending_delete',
      pendingDeleteAt: unreferencedAt,
    }]);
  });

  it('refuses direct private-object reprocessing while a ready owner is current', async () => {
    const createdAt = new Date('2030-01-01T08:30:00.000Z');
    const readyAt = new Date('2030-01-01T08:32:00.000Z');
    const now = new Date('2030-01-01T08:32:30.000Z');
    const sha256 = 'a'.repeat(64);
    await seedPersistedRows(async (database) => {
      await database.insert(workshopImageUploadIntents).values({
        uploadIntentId: ids.uploadIntent,
        clientRequestId: ids.uploadRequest,
        ownerProfileId: ids.profile,
        packageRecordId: ids.sourcePackage,
        draftId: ids.sourceObject,
        environment: 'preview',
        state: 'ready',
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        reservedBytes: 0,
        privateObjectId: ids.privateObject,
        uploadDeadlineAt: new Date(createdAt.getTime() + 3 * 60 * 1_000),
        readyAt,
        quotaReleasedAt: readyAt,
        createdAt,
        updatedAt: readyAt,
      });
      await database.insert(workshopPrivateImageObjects).values({
        privateObjectId: ids.privateObject,
        sourceUploadIntentId: ids.uploadIntent,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'active',
        pathname: `canonical/${ids.privateObject}.webp`,
        blobUrl: 'https://private.example/current-ready.webp',
        blobId: `sha256:${sha256}`,
        sha256,
        normalizerVersion: 'static-lossless-webp-v3',
        width: 16,
        height: 16,
        byteLength: 96,
        blurDataUrl: 'data:image/webp;base64,AAAA',
        etag: 'current-ready-etag',
        referenceCount: 0,
        mutableReferenceCount: 0,
        unreferencedAt: readyAt,
        createdAt: readyAt,
        updatedAt: readyAt,
      });
      await database.update(workshopProfileUsage).set({
        unpublishedPrivateBlobBytes: 96,
        updatedAt: readyAt,
      }).where(eq(workshopProfileUsage.profileId, ids.profile));
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    await expect(inTransaction((transaction) => (
      persistence.reprocessPrivateObjectCleanup(transaction, ids.privateObject, {
        actor,
        clientRequestId: ids.clientRequest,
        outboxId: ids.outbox,
        environment: 'preview',
        now,
      })
    ))).rejects.toMatchObject({ code: 'CLEANUP_STATE_CONFLICT' });
    await expect(testDatabase.execute((database) => database.select({
      state: workshopPrivateImageObjects.state,
    }).from(workshopPrivateImageObjects))).resolves.toEqual([{ state: 'active' }]);
    await expect(testDatabase.execute((database) => database.select({
      outboxId: workshopCleanupOutbox.outboxId,
    }).from(workshopCleanupOutbox))).resolves.toEqual([]);
  });

  it('surfaces a pending-delete failure without changing the original handoff time', async () => {
    const createdAt = new Date('2030-01-01T08:20:00.000Z');
    const plannedAt = new Date('2030-01-01T08:21:00.000Z');
    const retryAt = new Date('2030-01-01T08:22:00.000Z');
    const sha256 = 'f'.repeat(64);
    await seedPersistedRows(async (database) => {
      await seedExpiredUploadIntent(database, createdAt, plannedAt);
      await database.insert(workshopPrivateImageObjects).values({
        privateObjectId: ids.privateObject,
        sourceUploadIntentId: ids.uploadIntent,
        ownerProfileId: ids.profile,
        environment: 'preview',
        state: 'pending_delete',
        pathname: `canonical/${ids.privateObject}.webp`,
        blobId: `sha256:${sha256}`,
        sha256,
        normalizerVersion: 'static-lossless-webp-v3',
        width: 16,
        height: 16,
        byteLength: 96,
        blurDataUrl: 'data:image/webp;base64,AAAA',
        pendingDeleteAt: plannedAt,
        deleteFailureCode: 'BLOB_DELETE_FAILED',
        createdAt: plannedAt,
        updatedAt: retryAt,
      });
    });

    const result = await inTransaction((transaction) => (
      createDrizzleCleanupAdministrationPersistence(collaborators).listPrivateObjectCleanup(
        transaction,
        'preview',
        retryAt,
        { cursor: null, limit: 30 },
      )
    ));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      privateObjectId: ids.privateObject,
      state: 'pending_delete',
      plannedAt: plannedAt.toISOString(),
      overdueMilliseconds: 60_000,
      latestFailureAt: retryAt.toISOString(),
      failureSummary: 'BLOB_DELETE_FAILED',
    });
  });

  it('measures a Workflow wait from the original handoff', async () => {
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
        pendingWorkflowRunIds: ['waiting-run'],
        requestedAt: updatedAt,
        updatedAt,
      });
    });

    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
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
      plannedAt: '2030-01-01T09:00:00.000Z',
    });
  });

  it('schedules one audited recovery for overdue Script Review reports of a deleted package', async () => {
    const dueAt = new Date('2030-01-01T00:00:00.000Z');
    const failedAt = new Date('2030-01-01T00:01:00.000Z');
    await seedPersistedRows(async (database) => {
      await seedReportCleanup(database, {
        attemptId: ids.reportAttempt,
        packageRecordId: ids.reportPackage,
        state: 'pending',
        createdAt: dueAt,
        failureCode: 'REPORT_DELETE_FAILED',
        updatedAt: failedAt,
      });
      await seedReportCleanup(database, {
        attemptId: ids.otherReportAttempt,
        packageRecordId: ids.otherReportPackage,
        state: 'pending',
        createdAt: dueAt,
        failureCode: null,
        updatedAt: dueAt,
      });
    });
    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);
    const now = new Date('2030-01-01T02:00:00.000Z');

    // A recent committed handoff is not an issue.
    await expect(inTransaction((transaction) => persistence.listScriptReviewReportCleanup(
      transaction,
      'preview',
      new Date(now.getTime() - 1),
      { cursor: null, limit: 30 },
    ))).resolves.toEqual({ items: [], nextCursor: null });
    const page = await inTransaction((transaction) => persistence.listScriptReviewReportCleanup(
      transaction,
      'preview',
      now,
      { cursor: null, limit: 1 },
    ));
    expect(page).toEqual({
      items: [{
        packageRecordId: ids.reportPackage,
        work: null,
        publisher: null,
        state: 'pending',
        plannedAt: dueAt.toISOString(),
        overdueMilliseconds: 2 * 60 * 60 * 1_000,
        latestFailureAt: failedAt.toISOString(),
        failureSummary: 'REPORT_DELETE_FAILED',
        pendingReportCount: 1,
        scheduling: false,
      }],
      nextCursor: { plannedAt: dueAt.toISOString(), packageRecordId: ids.reportPackage },
    });

    const scheduled = await inTransaction((transaction) => (
      persistence.reprocessScriptReviewReportCleanup(transaction, ids.reportPackage, reprocessRecord(now))
    ));
    expect(scheduled).toEqual({
      data: {
        result: 'reprocessing_scheduled',
        view: expect.objectContaining({ packageRecordId: ids.reportPackage, scheduling: true }),
      },
      createdOutboxId: ids.outbox,
    });
    await expect(testDatabase.execute((database) => database.select({
      outboxId: workshopCleanupOutbox.outboxId,
      topic: workshopCleanupOutbox.topic,
      aggregateId: workshopCleanupOutbox.aggregateId,
      availableAt: workshopCleanupOutbox.availableAt,
    }).from(workshopCleanupOutbox))).resolves.toEqual([{
      outboxId: ids.outbox,
      topic: 'script_review_report_cleanup',
      aggregateId: ids.reportPackage,
      availableAt: now,
    }]);
    const audits = await testDatabase.execute((database) => database.select({
      eventId: workshopSecurityAuditEvents.eventId,
      eventType: workshopSecurityAuditEvents.eventType,
      actorProfileId: workshopSecurityAuditEvents.actorProfileId,
      subjectProfileId: workshopSecurityAuditEvents.subjectProfileId,
      detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
    }).from(workshopSecurityAuditEvents));
    expect(audits).toEqual([{
      eventId: ids.clientRequest,
      eventType: WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_REPROCESS_EVENT_TYPE,
      actorProfileId: ids.profile,
      subjectProfileId: null,
      detailsEnvelope: expect.anything(),
    }]);
    expect(scriptReviewReportCleanupReprocessAuditCodec.decode(audits[0]!.detailsEnvelope).data)
      .toEqual({
        clientRequestId: ids.clientRequest,
        packageRecordId: ids.reportPackage,
        outboxId: ids.outbox,
      });

    // Another command sees the pending handoff and adds nothing.
    await expect(inTransaction((transaction) => persistence.reprocessScriptReviewReportCleanup(
      transaction,
      ids.reportPackage,
      reprocessRecord(now, ids.laterClientRequest, ids.laterOutbox),
    ))).resolves.toMatchObject({
      data: { result: 'already_scheduled' },
      createdOutboxId: null,
    });
    // After the handoff is sent, a retried request replays from the audit alone.
    await testDatabase.execute((database) => database.delete(workshopCleanupOutbox));
    await expect(inTransaction((transaction) => persistence.reprocessScriptReviewReportCleanup(
      transaction,
      ids.reportPackage,
      reprocessRecord(now, ids.clientRequest, ids.laterOutbox),
    ))).resolves.toMatchObject({
      data: { result: 'reprocessing_scheduled' },
      createdOutboxId: null,
    });
    await expect(inTransaction((transaction) => persistence.reprocessScriptReviewReportCleanup(
      transaction,
      ids.otherReportPackage,
      reprocessRecord(now, ids.clientRequest, ids.laterOutbox),
    ))).rejects.toMatchObject({
      code: 'MUTATION_ID_CONFLICT',
    } satisfies Partial<WorkshopCleanupAdministrationError>);

    await expect(testDatabase.execute((database) => database.select({ outboxId: workshopCleanupOutbox.outboxId })
      .from(workshopCleanupOutbox))).resolves.toEqual([]);
    await expect(testDatabase.execute((database) => database.select({ eventId: workshopSecurityAuditEvents.eventId })
      .from(workshopSecurityAuditEvents))).resolves.toHaveLength(1);
    // Recovery preserves the handoff and the last failure.
    await expect(testDatabase.execute((database) => database.select({
      createdAt: workshopScriptReviewReportCleanups.createdAt,
      failureCode: workshopScriptReviewReportCleanups.failureCode,
    }).from(workshopScriptReviewReportCleanups).where(eq(
      workshopScriptReviewReportCleanups.attemptId,
      ids.reportAttempt,
    )))).resolves.toEqual([{ createdAt: dueAt, failureCode: 'REPORT_DELETE_FAILED' }]);
  });

  it('refuses Script Review report recovery that is settled, unknown or not yet overdue', async () => {
    const now = new Date('2030-01-01T02:00:00.000Z');
    await seedPersistedRows(async (database) => {
      await seedReportCleanup(database, {
        attemptId: ids.reportAttempt,
        packageRecordId: ids.reportPackage,
        state: 'deleted',
        createdAt: new Date('2029-12-31T22:00:00.000Z'),
        failureCode: null,
        updatedAt: new Date('2029-12-31T23:00:00.000Z'),
      });
      await seedReportCleanup(database, {
        attemptId: ids.otherReportAttempt,
        packageRecordId: ids.otherReportPackage,
        state: 'pending',
        createdAt: new Date('2030-01-01T01:28:00.000Z'),
        failureCode: 'REPORT_DELETE_FAILED',
        updatedAt: new Date('2030-01-01T01:29:00.000Z'),
      });
    });
    const persistence = createDrizzleCleanupAdministrationPersistence(collaborators);

    await expect(inTransaction((transaction) => (
      persistence.reprocessScriptReviewReportCleanup(transaction, ids.reportPackage, reprocessRecord(now))
    ))).resolves.toEqual({
      data: { result: 'completed', view: null },
      createdOutboxId: null,
    });
    await expect(inTransaction((transaction) => (
      persistence.reprocessScriptReviewReportCleanup(transaction, ids.otherReportPackage, reprocessRecord(now))
    ))).rejects.toMatchObject({ code: 'CLEANUP_STATE_CONFLICT' });
    await expect(inTransaction((transaction) => (
      persistence.reprocessScriptReviewReportCleanup(transaction, ids.sourcePackage, reprocessRecord(now))
    ))).rejects.toMatchObject({ code: 'CLEANUP_RESOURCE_NOT_FOUND' });

    await expect(testDatabase.execute((database) => database.select({ outboxId: workshopCleanupOutbox.outboxId })
      .from(workshopCleanupOutbox))).resolves.toEqual([]);
    await expect(testDatabase.execute((database) => database.select({ eventId: workshopSecurityAuditEvents.eventId })
      .from(workshopSecurityAuditEvents))).resolves.toEqual([]);
  });
});
