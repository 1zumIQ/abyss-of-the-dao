import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { authoringDraftCodec } from '@daoyuan/domain/mod-content';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@daoyuan/domain/assets';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  buildPrivateImageBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import type { WorkshopDatabase, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopCleanupOutbox,
  workshopImageNormalizationPermits,
  workshopImageUploadIntents,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopPublisherProfiles,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { createDrizzleWorkshopImageAttachmentPersistence } from './drizzle-attachment-persistence';
import { createDrizzleWorkshopImageMaintenancePersistence } from './drizzle-maintenance-persistence';
import { createDrizzleWorkshopImageNormalizationPersistence } from './drizzle-normalization-persistence';
import { createWorkshopImageAssetMaintenanceOperations } from './maintenance-operations';
import { unwrapImagePersistenceResult } from './operation-primitives';
import { transitionDisposablePrivateImageToPendingDelete } from './private-image-gc-transition';

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37301';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37302';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37303';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37304';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37305';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37306';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37307';
const normalizationLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37308';
const assetRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37309';
const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac3730a';
const maintenanceIds = Object.freeze([
  '019b1022-8a8e-7a86-96e8-3d458ac37311',
  '019b1022-8a8e-7a86-96e8-3d458ac37312',
  '019b1022-8a8e-7a86-96e8-3d458ac37313',
  '019b1022-8a8e-7a86-96e8-3d458ac37314',
  '019b1022-8a8e-7a86-96e8-3d458ac37315',
  '019b1022-8a8e-7a86-96e8-3d458ac37316',
]);
const actor: WorkshopActor = Object.freeze({
  profileId,
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
});
const createdAt = new Date('2030-01-01T00:00:00.000Z');
const uploadDeadlineAt = new Date('2030-01-01T00:03:00.000Z');
const leaseAcquiredAt = new Date('2030-01-01T00:02:00.000Z');
const planAt = new Date('2030-01-01T00:02:30.000Z');
const readyAt = new Date('2030-01-01T00:02:45.000Z');
const attachedAt = new Date('2030-01-01T00:02:50.000Z');
const declaredByteLength = 1_024;
const canonicalByteLength = 4_096;
const canonicalSha256 = 'f'.repeat(64);
const canonicalPathname = buildPrivateImageBlobPathname({
  packageRecordId,
  draftId,
  privateObjectId,
  sha256: canonicalSha256,
});

let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await inTransaction(async (database) => {
    await database.insert(workshopPublisherProfiles).values({
      profileId,
      discordSubjectKey: `dsk_v1_${'b'.repeat(64)}`,
      publisherId: actor.publisherId,
      lastKnownUsername: 'asset-maintenance',
      lastKnownDisplayName: 'Asset Maintenance',
      publicDisplayName: 'Asset Maintenance',
    });
    await database.insert(workshopProfileUsage).values({ profileId });
    // Maintenance only needs a persisted reference owner; authoring admission is
    // exercised by the App's Editor/Assets integration suites.
    await database.insert(workshopPackages).values({
      packageRecordId,
      type: 'mod',
      slug: 'snow',
      ownerProfileId: profileId,
      publisherId: actor.publisherId,
      createdByProfileId: profileId,
    });
    await database.insert(workshopPackageVersionWorkflows).values({
      workItemId,
      packageRecordId,
      createdByProfileId: profileId,
    });
    const contentEnvelope = authoringDraftCodec.encode({
      contentVersion: dymodTestContentVersion,
      version: '1.0.0',
      displayName: 'Snow',
      summary: '',
      tags: [],
      dependencies: {},
      conflicts: {},
      entries: {},
      openingPresets: {},
      ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
      readme: null,
      styles: {},
      assets: {},
    });
    const identity = canonicalJsonIdentity(contentEnvelope);
    await database.insert(workshopAuthoringDrafts).values({
      draftId,
      workItemId,
      contentEnvelope,
      contentHash: identity.sha256,
      payloadBytes: identity.payloadBytes,
      baseContentHash: identity.sha256,
      basePayloadBytes: identity.payloadBytes,
      createdByProfileId: profileId,
      updatedByProfileId: profileId,
    });
    await database.insert(workshopUnpublishedQuotaAllocations).values({
      packageRecordId,
      workItemId,
      contentOwnerProfileId: profileId,
      contentBytes: identity.payloadBytes,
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

function createPrivateBlobStore() {
  const objects = new Map<ServerOwnedBlobPathname, WorkshopBlobMetadata<'private'>>();
  let deleteFailures = 0;
  let deleteCalls = 0;
  let headCalls = 0;

  function seed(pathname: ServerOwnedBlobPathname): void {
    objects.set(pathname, {
      pathname,
      url: `https://private.example/${pathname}`,
      contentType: 'image/webp',
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag: 'fixture-etag',
      size: canonicalByteLength,
      uploadedAt: createdAt,
    });
  }

  const store: WorkshopBlobStorePort<'private'> = Object.freeze({
    access: 'private' as const,
    async get() {
      throw new Error('Maintenance does not read image bytes');
    },
    async head(pathname) {
      headCalls += 1;
      return objects.get(pathname) ?? null;
    },
    async put() {
      throw new Error('Maintenance does not write image bytes');
    },
    async delete(pathname) {
      deleteCalls += 1;
      if (deleteFailures > 0) {
        deleteFailures -= 1;
        throw new Error('injected delete failure');
      }
      objects.delete(pathname);
    },
  });

  return Object.freeze({
    store,
    seed,
    has: (pathname: ServerOwnedBlobPathname) => objects.has(pathname),
    failNextDelete: () => { deleteFailures += 1; },
    deleteCallCount: () => deleteCalls,
    headCallCount: () => headCalls,
  });
}

function createMaintenanceHarness(
  privateStore: WorkshopBlobStorePort<'private'>,
  clock: { value: Date },
) {
  const ids = maintenanceIds[Symbol.iterator]();
  const deferredOutboxIds: string[] = [];
  const operations = createWorkshopImageAssetMaintenanceOperations({
    persistence: createDrizzleWorkshopImageMaintenancePersistence(),
    privateStore,
    environment: 'preview',
    runTransaction: inTransaction,
    now: () => new Date(clock.value),
    generateId: () => {
      const id = ids.next().value;
      if (!id) throw new Error('Exhausted maintenance IDs');
      return id;
    },
    deferCleanupOutbox: outboxId => deferredOutboxIds.push(outboxId),
  });
  return Object.freeze({ operations, deferredOutboxIds });
}

async function seedReservedIntent(): Promise<void> {
  await seedPersistedRows(async (database) => {
    await database.update(workshopProfileUsage).set({
      privateBlobReservedBytes:
        declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    }).where(eq(workshopProfileUsage.profileId, profileId));
    await database.insert(workshopImageUploadIntents).values({
      uploadIntentId,
      clientRequestId,
      ownerProfileId: profileId,
      packageRecordId,
      draftId,
      environment: 'preview',
      state: 'reserved',
      declaredByteLength,
      declaredMediaType: 'image/png',
      reservedBytes: declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      privateObjectId,
      uploadDeadlineAt,
      createdAt,
      updatedAt: createdAt,
    });
  });
}

async function seedProcessingIntent(withPlan: boolean): Promise<void> {
  await seedPersistedRows(async (database) => {
    await database.update(workshopProfileUsage).set({
      privateBlobReservedBytes: withPlan ? 0 : WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      unpublishedPrivateBlobBytes: withPlan ? canonicalByteLength : 0,
    }).where(eq(workshopProfileUsage.profileId, profileId));
    await database.insert(workshopImageUploadIntents).values({
      uploadIntentId,
      clientRequestId,
      ownerProfileId: profileId,
      packageRecordId,
      draftId,
      environment: 'preview',
      state: 'processing',
      declaredByteLength,
      declaredMediaType: 'image/png',
      reservedBytes: withPlan ? 0 : WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      privateObjectId,
      leaseId: normalizationLeaseId,
      leaseAcquiredAt,
      attemptCount: 1,
      uploadDeadlineAt,
      quotaReleasedAt: withPlan ? planAt : null,
      createdAt,
      updatedAt: withPlan ? planAt : leaseAcquiredAt,
    });
    await database.insert(workshopImageNormalizationPermits).values({
      permitId: normalizationLeaseId,
      uploadIntentId,
      ownerProfileId: profileId,
      environment: 'preview',
      globalSlot: 1,
      ownerSlot: 1,
      acquiredAt: leaseAcquiredAt,
    });
    if (withPlan) {
      await database.insert(workshopPrivateImageObjects).values({
        privateObjectId,
        sourceUploadIntentId: uploadIntentId,
        ownerProfileId: profileId,
        packageRecordId,
        environment: 'preview',
        state: 'planned',
        pathname: canonicalPathname,
        blobId: `sha256:${canonicalSha256}`,
        sha256: canonicalSha256,
        mimeType: 'image/webp',
        normalizerVersion: 'static-lossless-webp-v3',
        width: 16,
        height: 16,
        byteLength: canonicalByteLength,
        blurDataUrl: 'data:image/webp;base64,AAAA',
        createdAt: planAt,
        updatedAt: planAt,
      });
    }
  });
}

async function seedActiveIntent(state: 'ready' | 'attached'): Promise<void> {
  await seedPersistedRows(async (database) => {
    await database.update(workshopProfileUsage).set({
      privateBlobReservedBytes: 0,
      unpublishedPrivateBlobBytes: canonicalByteLength,
    }).where(eq(workshopProfileUsage.profileId, profileId));
    await database.insert(workshopImageUploadIntents).values({
      uploadIntentId,
      clientRequestId,
      ownerProfileId: profileId,
      packageRecordId,
      draftId,
      environment: 'preview',
      state,
      declaredByteLength,
      declaredMediaType: 'image/png',
      reservedBytes: 0,
      privateObjectId,
      uploadDeadlineAt,
      readyAt,
      attachmentFingerprint: state === 'attached' ? 'a'.repeat(64) : null,
      attachedAssetId: state === 'attached' ? assetRecordId : null,
      attachedDraftRevision: state === 'attached' ? 1 : null,
      attachedAt: state === 'attached' ? attachedAt : null,
      quotaReleasedAt: planAt,
      createdAt,
      updatedAt: state === 'ready' ? readyAt : attachedAt,
    });
    await database.insert(workshopPrivateImageObjects).values({
      privateObjectId,
      sourceUploadIntentId: uploadIntentId,
      ownerProfileId: profileId,
      packageRecordId,
      environment: 'preview',
      state: 'active',
      pathname: canonicalPathname,
      blobUrl: `https://private.example/${canonicalPathname}`,
      blobId: `sha256:${canonicalSha256}`,
      sha256: canonicalSha256,
      mimeType: 'image/webp',
      normalizerVersion: 'static-lossless-webp-v3',
      width: 16,
      height: 16,
      byteLength: canonicalByteLength,
      blurDataUrl: 'data:image/webp;base64,AAAA',
      etag: 'canonical-etag',
      referenceCount: 0,
      mutableReferenceCount: 0,
      unreferencedAt: state === 'ready' ? readyAt : attachedAt,
      createdAt: planAt,
      updatedAt: state === 'ready' ? readyAt : attachedAt,
    });
  });
}

async function cancelSeededProcessingIntent(cancelledAt: Date) {
  const attachmentPersistence = createDrizzleWorkshopImageAttachmentPersistence({
    apply: async () => { throw new Error('Draft updates are not used by cancellation'); },
  });
  return inTransaction(async (transaction) => unwrapImagePersistenceResult(
    await attachmentPersistence.cancelUpload(transaction, {
      actor,
      environment: 'preview',
      uploadIntentId,
      cancelledAt,
      gcOutboxId,
    }),
  ));
}

async function failSeededProcessingIntent(failedAt: Date) {
  const normalizationPersistence = createDrizzleWorkshopImageNormalizationPersistence();
  return inTransaction(async (transaction) => unwrapImagePersistenceResult(
    await normalizationPersistence.failNormalization(transaction, {
      claim: {
        kind: 'claimed',
        uploadIntentId,
        leaseId: normalizationLeaseId,
        ownerProfileId: profileId,
        packageRecordId,
        draftId,
        privateObjectId,
        environment: 'preview',
        declaredByteLength,
        declaredMediaType: 'image/png',
        uploadDeadlineAt,
      },
      failureCode: 'NORMALIZATION_FAILED',
      failedAt,
      gcOutboxId,
    }),
  ));
}

describe('Drizzle Workshop immediate asset maintenance', () => {
  it('expires a reserved intent at its three-minute deadline without provider cleanup', async () => {
    await seedReservedIntent();
    const blob = createPrivateBlobStore();
    const clock = { value: new Date(uploadDeadlineAt.getTime() - 1) };
    const maintenance = createMaintenanceHarness(blob.store, clock);

    await expect(maintenance.operations.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'not_due',
      retryAt: uploadDeadlineAt,
    });
    clock.value = uploadDeadlineAt;
    await expect(maintenance.operations.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });

    const [state] = (await testDatabase.database.query<{
      intent_state: string;
      intent_reserved: bigint;
      intent_quota_released_at: Date | null;
      usage_reserved: bigint;
    }>(`
      select intent.state intent_state, intent.reserved_bytes intent_reserved,
        intent.quota_released_at intent_quota_released_at,
        usage.private_blob_reserved_bytes usage_reserved
      from workshop_image_upload_intents intent
      join workshop_profile_usage usage on usage.profile_id = intent.owner_profile_id
      where intent.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' })).rows;
    expect(state).toMatchObject({
      intent_state: 'expired',
      intent_quota_released_at: uploadDeadlineAt,
    });
    expect(Number(state!.intent_reserved)).toBe(0);
    expect(Number(state!.usage_reserved)).toBe(0);
    expect(blob.deleteCallCount()).toBe(0);
    expect(blob.headCallCount()).toBe(0);
  });

  it('keeps headroom while normalization is active, then expires at the one deadline', async () => {
    await seedProcessingIntent(false);
    const cancelledAt = new Date('2030-01-01T00:02:45.000Z');
    await expect(cancelSeededProcessingIntent(cancelledAt)).rejects.toMatchObject({
      code: 'UPLOAD_INTENT_STATE_CONFLICT',
    });
    const [beforeExpiry] = await testDatabase.execute((database) => database.select({
      state: workshopImageUploadIntents.state,
      reservedBytes: workshopImageUploadIntents.reservedBytes,
      usageReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    }).from(workshopImageUploadIntents).innerJoin(
      workshopProfileUsage,
      eq(workshopProfileUsage.profileId, workshopImageUploadIntents.ownerProfileId),
    ));
    expect(beforeExpiry).toEqual({
      state: 'processing',
      reservedBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      usageReservedBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    });

    const blob = createPrivateBlobStore();
    const clock = { value: new Date(uploadDeadlineAt.getTime() - 1) };
    const maintenance = createMaintenanceHarness(blob.store, clock);

    await expect(maintenance.operations.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'lease_held',
      retryAt: uploadDeadlineAt,
    });
    clock.value = uploadDeadlineAt;
    await expect(maintenance.operations.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });

    const [state] = (await testDatabase.database.query<{
      state: string;
      reserved_bytes: bigint;
      usage_reserved: bigint;
      permit_count: bigint;
    }>(`
      select intent.state, intent.reserved_bytes,
        usage.private_blob_reserved_bytes usage_reserved,
        (select count(*) from workshop_image_normalization_permits) permit_count
      from workshop_image_upload_intents intent
      join workshop_profile_usage usage on usage.profile_id = intent.owner_profile_id
      where intent.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' })).rows;
    expect(state?.state).toBe('expired');
    expect(Number(state!.reserved_bytes)).toBe(0);
    expect(Number(state!.usage_reserved)).toBe(0);
    expect(Number(state!.permit_count)).toBe(0);
    expect(blob.deleteCallCount()).toBe(0);
  });

  it('keeps a ready object owned until expiry and releases exact bytes after DELETE plus HEAD', async () => {
    await seedActiveIntent('ready');
    await seedPersistedRows(async (database) => {
      await database.update(workshopPrivateImageObjects).set({
        state: 'pending_delete',
        pendingDeleteAt: readyAt,
        deleteNextAttemptAt: readyAt,
      }).where(eq(workshopPrivateImageObjects.privateObjectId, privateObjectId));
    });
    const blob = createPrivateBlobStore();
    blob.seed(canonicalPathname);
    const clock = { value: new Date(uploadDeadlineAt.getTime() - 1) };
    const maintenance = createMaintenanceHarness(blob.store, clock);

    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'not_due',
      retryAt: uploadDeadlineAt,
    });
    expect(blob.has(canonicalPathname)).toBe(true);

    clock.value = uploadDeadlineAt;
    await expect(maintenance.operations.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    const [handoff] = await testDatabase.execute((database) => database.select({
      outboxId: workshopCleanupOutbox.outboxId,
      availableAt: workshopCleanupOutbox.availableAt,
    }).from(workshopCleanupOutbox).where(eq(
      workshopCleanupOutbox.aggregateId,
      privateObjectId,
    )));
    expect(handoff).toEqual({
      outboxId: maintenance.deferredOutboxIds[0],
      availableAt: uploadDeadlineAt,
    });

    const beforeGc = await testDatabase.execute((database) => database.select({
      state: workshopPrivateImageObjects.state,
      quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
    }).from(workshopPrivateImageObjects));
    expect(beforeGc[0]).toEqual({ state: 'pending_delete', quotaReleasedAt: null });
    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(blob.has(canonicalPathname)).toBe(false);

    const [settled] = (await testDatabase.database.query<{
      object_state: string;
      quota_released_at: Date | null;
      unpublished_private_blob_bytes: bigint;
    }>(`
      select object.state object_state, object.quota_released_at,
        usage.unpublished_private_blob_bytes
      from workshop_private_image_objects object
      join workshop_profile_usage usage on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $1
    `, [privateObjectId], { rowMode: 'object' })).rows;
    expect(settled).toMatchObject({
      object_state: 'deleted',
      quota_released_at: uploadDeadlineAt,
    });
    expect(Number(settled!.unpublished_private_blob_bytes)).toBe(0);
    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'terminal',
    });
  });

  it('settles a late planned provider failure, then releases after verified GC',
    async () => {
    await seedProcessingIntent(true);
    const beforeSettlement = await testDatabase.execute((database) => database.select({
      intentState: workshopImageUploadIntents.state,
      objectState: workshopPrivateImageObjects.state,
      quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
    }).from(workshopImageUploadIntents).innerJoin(
      workshopPrivateImageObjects,
      eq(
        workshopPrivateImageObjects.sourceUploadIntentId,
        workshopImageUploadIntents.uploadIntentId,
      ),
    ).innerJoin(
      workshopProfileUsage,
      eq(workshopProfileUsage.profileId, workshopImageUploadIntents.ownerProfileId),
    ));
    expect(beforeSettlement).toEqual([{
      intentState: 'processing',
      objectState: 'planned',
      quotaReleasedAt: null,
      unpublishedPrivateBlobBytes: canonicalByteLength,
    }]);
    expect(await testDatabase.execute((database) => database.select({
      outboxId: workshopCleanupOutbox.outboxId,
    }).from(workshopCleanupOutbox).where(eq(
      workshopCleanupOutbox.topic,
      'asset_gc',
    )))).toEqual([]);

    const failedAt = new Date(uploadDeadlineAt.getTime() + 1);
    await expect(failSeededProcessingIntent(failedAt)).resolves.toEqual({ gcOutboxId });

    const [afterFailure] = (await testDatabase.database.query<{
      intent_state: string;
      object_state: string;
      object_quota_released_at: Date | null;
      reserved_bytes: bigint;
      unpublished_private_blob_bytes: bigint;
      available_at: Date;
    }>(`
      select intent.state intent_state, object.state object_state,
        object.quota_released_at object_quota_released_at,
        usage.private_blob_reserved_bytes reserved_bytes,
        usage.unpublished_private_blob_bytes,
        outbox.available_at
      from workshop_image_upload_intents intent
      join workshop_private_image_objects object
        on object.source_upload_intent_id = intent.upload_intent_id
      join workshop_profile_usage usage on usage.profile_id = intent.owner_profile_id
      join workshop_cleanup_outbox outbox
        on outbox.aggregate_id = object.private_object_id and outbox.topic = 'asset_gc'
      where intent.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' })).rows;
    expect(afterFailure).toMatchObject({
      intent_state: 'failed',
      object_state: 'pending_delete',
      object_quota_released_at: null,
      available_at: failedAt,
    });
    expect(Number(afterFailure!.reserved_bytes)).toBe(0);
    expect(Number(afterFailure!.unpublished_private_blob_bytes)).toBe(canonicalByteLength);

    const blob = createPrivateBlobStore();
    blob.seed(canonicalPathname);
    const clock = { value: failedAt };
    const maintenance = createMaintenanceHarness(blob.store, clock);
    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(blob.has(canonicalPathname)).toBe(false);
    expect(blob.deleteCallCount()).toBe(1);
    expect(blob.headCallCount()).toBe(1);
    const [settled] = await testDatabase.execute((database) => database.select({
      state: workshopPrivateImageObjects.state,
      quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
    }).from(workshopPrivateImageObjects).innerJoin(
      workshopProfileUsage,
      eq(workshopProfileUsage.profileId, workshopPrivateImageObjects.ownerProfileId),
    ));
    expect(settled).toEqual({
      state: 'deleted',
      quotaReleasedAt: failedAt,
      unpublishedPrivateBlobBytes: 0,
    });
  });

  it('holds owner-triggered planned cleanup behind the active writer lease', async () => {
    await seedProcessingIntent(true);
    await seedPersistedRows(async (database) => {
      await database.update(workshopImageUploadIntents).set({
        packageRecordId: null,
        draftId: null,
      }).where(eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId));
      await database.update(workshopPrivateImageObjects).set({
        packageRecordId: null,
      }).where(eq(workshopPrivateImageObjects.privateObjectId, privateObjectId));
    });
    const transitionedAt = new Date('2030-01-01T00:02:45.000Z');
    await expect(inTransaction((transaction) => (
      transitionDisposablePrivateImageToPendingDelete(
        transaction,
        privateObjectId,
        transitionedAt,
      )
    ))).resolves.toEqual({ privateObjectId, pendingDeleteAt: transitionedAt });

    const blob = createPrivateBlobStore();
    const clock = { value: transitionedAt };
    const maintenance = createMaintenanceHarness(blob.store, clock);
    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'lease_held',
      retryAt: uploadDeadlineAt,
    });
    expect(blob.deleteCallCount()).toBe(0);
    expect(blob.headCallCount()).toBe(0);
    const [retained] = await testDatabase.execute((database) => database.select({
      state: workshopPrivateImageObjects.state,
      quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
    }).from(workshopPrivateImageObjects).innerJoin(
      workshopProfileUsage,
      eq(workshopProfileUsage.profileId, workshopPrivateImageObjects.ownerProfileId),
    ));
    expect(retained).toEqual({
      state: 'pending_delete',
      quotaReleasedAt: null,
      unpublishedPrivateBlobBytes: canonicalByteLength,
    });

    clock.value = uploadDeadlineAt;
    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(blob.deleteCallCount()).toBe(1);
    expect(blob.headCallCount()).toBe(1);
  });

  it('persists provider failure and retries the same pending-delete object', async () => {
    await seedProcessingIntent(true);
    const failedAt = new Date('2030-01-01T00:02:45.000Z');
    await expect(failSeededProcessingIntent(failedAt)).resolves.toEqual({ gcOutboxId });

    const blob = createPrivateBlobStore();
    const clock = { value: failedAt };
    const maintenance = createMaintenanceHarness(blob.store, clock);
    blob.failNextDelete();
    const failed = await maintenance.operations.runGcCleanup(privateObjectId);
    expect(failed).toMatchObject({ status: 'retryable' });
    if (failed.status !== 'retryable') throw new Error('Expected provider retry');
    expect(failed.retryAt).toEqual(new Date(failedAt.getTime() + 60 * 1_000));
    const [waiting] = await testDatabase.execute((database) => database.select({
      state: workshopPrivateImageObjects.state,
      blobUrl: workshopPrivateImageObjects.blobUrl,
      etag: workshopPrivateImageObjects.etag,
      unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
      failureCode: workshopPrivateImageObjects.deleteFailureCode,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
    }).from(workshopPrivateImageObjects).innerJoin(
      workshopProfileUsage,
      eq(workshopProfileUsage.profileId, workshopPrivateImageObjects.ownerProfileId),
    ));
    expect(waiting).toMatchObject({
      state: 'pending_delete',
      blobUrl: null,
      etag: null,
      unreferencedAt: null,
      failureCode: 'BLOB_DELETE_FAILED',
      unpublishedPrivateBlobBytes: canonicalByteLength,
    });
    expect(blob.deleteCallCount()).toBe(1);
    expect(blob.headCallCount()).toBe(0);

    clock.value = failed.retryAt;
    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(blob.has(canonicalPathname)).toBe(false);
    const [settled] = await testDatabase.execute((database) => database.select({
      state: workshopPrivateImageObjects.state,
      quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
    }).from(workshopPrivateImageObjects).innerJoin(
      workshopProfileUsage,
      eq(workshopProfileUsage.profileId, workshopPrivateImageObjects.ownerProfileId),
    ));
    expect(settled).toEqual({
      state: 'deleted',
      quotaReleasedAt: failed.retryAt,
      unpublishedPrivateBlobBytes: 0,
    });
  });

  it('claims only after the reference owner transitions an attached orphan to pending-delete',
    async () => {
    await seedActiveIntent('attached');
    const blob = createPrivateBlobStore();
    blob.seed(canonicalPathname);
    const clock = { value: uploadDeadlineAt };
    const maintenance = createMaintenanceHarness(blob.store, clock);

    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'terminal',
    });
    await testDatabase.database.exec(`
      update workshop_private_image_objects
      set state = 'pending_delete',
        pending_delete_at = timestamptz '2030-01-01 00:02:59.123456+00',
        delete_next_attempt_at = timestamptz '2030-01-01 00:02:59.123456+00',
        updated_at = timestamptz '2030-01-01 00:03:00+00'
      where private_object_id = '${privateObjectId}'
    `);
    await expect(maintenance.operations.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(blob.deleteCallCount()).toBe(1);
    expect(blob.headCallCount()).toBe(1);
    const [usage] = await testDatabase.execute((database) => database.select({
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
    }).from(workshopProfileUsage).where(eq(workshopProfileUsage.profileId, profileId)));
    expect(usage?.unpublishedPrivateBlobBytes).toBe(0);
  });
});
