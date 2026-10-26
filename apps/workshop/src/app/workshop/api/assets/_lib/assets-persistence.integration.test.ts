import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { applyDraftUpdate } from '@daoyuan/editor/authoring/server/drizzle-draft-write';
import { createWorkshopPackageDraft } from '@daoyuan/editor/authoring/server/package-create';
import {
  WORKSHOP_COVER_ASSET_PATH,
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  isAuthenticWorkshopImageError,
  type AttachNormalizedImageCommandV1,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopImageUploadIntents } from '@daoyuan/database/workshop/schema';
import {
  buildPrivateImageBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobRead,
} from '@daoyuan/blob/workshop';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import {
  createDrizzleWorkshopImageAttachmentPersistence,
} from '@daoyuan/assets/server/drizzle-attachment-persistence';
import {
  createDrizzleWorkshopImageNormalizationPersistence,
} from '@daoyuan/assets/server/drizzle-normalization-persistence';
import {
  createDrizzleWorkshopImageMaintenancePersistence,
} from '@daoyuan/assets/server/drizzle-maintenance-persistence';
import {
  createDrizzleWorkshopImageUploadPersistence,
} from '@daoyuan/assets/server/drizzle-upload-persistence';
import { normalizeWorkshopImage } from '@daoyuan/assets/server/image-normalizer';
import type { WorkshopImageNormalizer } from '@daoyuan/assets/server/normalization-operations';
import { createWorkshopImageNormalizationOperations } from '@daoyuan/assets/server/normalization-operations';
import { unwrapImagePersistenceResult } from '@daoyuan/assets/server/operation-primitives';
import { createWorkshopImageUploadOperations } from '@daoyuan/assets/server/upload-operations';

const draftUpdates = Object.freeze({ apply: applyDraftUpdate });

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37001';
const otherProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37002';
const thirdProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37020';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37003';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37004';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37005';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37006';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37007';
const leaseId = '019b1022-8a8e-7a86-96e8-3d458ac37008';
const assetId = '019b1022-8a8e-7a86-96e8-3d458ac3700a';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac3700c';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'b'.repeat(32)}`;
const thirdPublisherId = `pub_v1_${'e'.repeat(32)}`;
const actor: WorkshopActor = {
  profileId,
  publisherId,
  status: 'active',
  roles: [],
};
const otherActor: WorkshopActor = {
  profileId: otherProfileId,
  publisherId: otherPublisherId,
  status: 'active',
  roles: [],
};
const thirdActor: WorkshopActor = {
  profileId: thirdProfileId,
  publisherId: thirdPublisherId,
  status: 'active',
  roles: [],
};

type StoredBlob = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata;
}>;

function createMemoryBlobPlatform() {
  const objects = new Map<string, StoredBlob>();

  function metadata(pathname: string, bytes: Buffer, contentType: string): WorkshopBlobMetadata {
    return Object.freeze({
      pathname,
      url: `https://private-blob.example/${pathname}`,
      contentType,
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.byteLength,
      uploadedAt: new Date(),
    });
  }

  const privateStore = {
    access: 'private' as const,
    async get(pathname: ServerOwnedBlobPathname): Promise<WorkshopBlobRead | null> {
      const object = objects.get(pathname);
      if (!object) return null;
      return {
        metadata: object.metadata,
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(object.bytes);
            controller.close();
          },
        }),
      };
    },
    async head(pathname: ServerOwnedBlobPathname) {
      return objects.get(pathname)?.metadata ?? null;
    },
    async put(input: {
      pathname: ServerOwnedBlobPathname;
      body: string | Buffer | Blob | ArrayBuffer;
      contentType: string;
    }) {
      if (objects.has(input.pathname)) throw new Error('immutable object already exists');
      const bytes = Buffer.isBuffer(input.body)
        ? Buffer.from(input.body)
        : Buffer.from(await new Blob([input.body]).arrayBuffer());
      const storedMetadata = metadata(input.pathname, bytes, input.contentType);
      objects.set(input.pathname, { bytes, metadata: storedMetadata });
      return {
        pathname: input.pathname,
        url: storedMetadata.url,
        contentType: storedMetadata.contentType,
        contentDisposition: storedMetadata.contentDisposition,
        etag: storedMetadata.etag,
        verifiedSha256: createHash('sha256').update(bytes).digest('hex'),
      };
    },
    async delete(pathname: ServerOwnedBlobPathname) {
      objects.delete(pathname);
    },
  };
  const platform = {
    environment: 'preview' as const,
    privateStore,
    publicStore: {
      ...privateStore,
      access: 'public' as const,
      async put() {
        throw new Error('public store is not used by this integration test');
      },
    },
  } as unknown as WorkshopBlobPlatformPort;

  return {
    platform,
    pathnames: () => [...objects.keys()],
  };
}

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values
      (
        '${profileId}', 'dsk_v1_${'c'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
      ),
      (
        '${otherProfileId}', 'dsk_v1_${'d'.repeat(64)}', '${otherPublisherId}',
        'rain', 'Rain'
      ),
      (
        '${thirdProfileId}', 'dsk_v1_${'e'.repeat(64)}', '${thirdPublisherId}',
        'wind', 'Wind'
      );
    insert into workshop_profile_usage (profile_id) values
      ('${profileId}'), ('${otherProfileId}'), ('${thirdProfileId}');
  `);
  const authoringIds = [packageRecordId, workItemId, draftId][Symbol.iterator]();
  await testDatabase.execute((db) => db.transaction((transaction) => createWorkshopPackageDraft(
    actor,
    transaction,
    'mod',
    {
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    },
    () => authoringIds.next().value!,
  )));
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((db) => db.transaction(operation));
}

function delayUploadIntentUpdateUntil(
  transaction: WorkshopDatabaseTransaction,
  notBefore: Date,
): WorkshopDatabaseTransaction {
  let delayed = false;
  const wrapBuilder = (builder: object): object => new Proxy(builder, {
    get(target, property) {
      const value = Reflect.get(target, property, target) as unknown;
      if (property === 'then' && typeof value === 'function') {
        return async (...args: readonly unknown[]) => {
          if (!delayed) {
            delayed = true;
            await new Promise<void>((resolve) => {
              setTimeout(resolve, Math.max(0, notBefore.getTime() - Date.now()));
            });
          }
          return Reflect.apply(value, target, args);
        };
      }
      if (typeof value !== 'function') return value;
      return (...args: readonly unknown[]) => {
        const next = Reflect.apply(value, target, args) as unknown;
        return typeof next === 'object' && next !== null ? wrapBuilder(next) : next;
      };
    },
  });
  return new Proxy(transaction, {
    get(target, property) {
      const value = Reflect.get(target, property, target) as unknown;
      if (property !== 'update' || typeof value !== 'function') {
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return (table: unknown) => {
        const builder = Reflect.apply(value, target, [table]) as object;
        return table === workshopImageUploadIntents ? wrapBuilder(builder) : builder;
      };
    },
  }) as WorkshopDatabaseTransaction;
}

type AssetTestOperationsOptions = Readonly<{
  blobPlatform: WorkshopBlobPlatformPort;
  generateId: () => string;
  now?: () => Date;
  normalizeImage?: WorkshopImageNormalizer;
}>;

type ImageSourceBytes = Readonly<{
  bytes: Uint8Array;
  mediaType: WorkshopSourceImageMediaType;
}>;
type NormalizeCommand = Readonly<{ schemaVersion: 1; data: { uploadIntentId: string } }>;

function createAssetTestOperations(options: AssetTestOperationsOptions) {
  const now = options.now ?? (() => new Date());
  const actors = new Map([
    [actor.profileId, actor],
    [otherActor.profileId, otherActor],
    [thirdActor.profileId, thirdActor],
  ]);
  const requestActor = (request: Request): WorkshopActor => {
    const resolved = actors.get(request.headers.get('x-test-profile-id') ?? '');
    if (!resolved) throw new Error('Missing test actor');
    return resolved;
  };
  const requestFor = (requestActorValue: WorkshopActor, signal?: AbortSignal) => new Request(
    'https://workshop.example/workshop/api/assets/test',
    { headers: { 'x-test-profile-id': requestActorValue.profileId }, signal },
  );
  const requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
    readActor: async request => requestActor(request),
    async withExistingActor(request, callback) {
      const resolvedActor = requestActor(request);
      const result = await inTransaction(transaction => callback(resolvedActor, transaction));
      return { actor: resolvedActor, created: false, lookupKeyRotated: false, result };
    },
    async withMutationActor(request, mutation) {
      const resolvedActor = requestActor(request);
      const decision = await inTransaction(transaction => mutation(resolvedActor, transaction));
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor: resolvedActor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
  };
  const uploadPersistence = createDrizzleWorkshopImageUploadPersistence();
  const normalizationPersistence = createDrizzleWorkshopImageNormalizationPersistence();
  const attachmentPersistence = createDrizzleWorkshopImageAttachmentPersistence(draftUpdates);
  const deferredCleanupOutboxIds: string[] = [];
  const shared = {
    environment: 'preview' as const,
    generateId: options.generateId,
    now,
    deferCleanupOutbox: (outboxId: string) => deferredCleanupOutboxIds.push(outboxId),
  };
  const upload = createWorkshopImageUploadOperations({
    ...shared,
    persistence: uploadPersistence,
    requestIdentity,
    environment: 'preview',
  });
  const normalization = createWorkshopImageNormalizationOperations({
    ...shared,
    persistence: normalizationPersistence,
    requestIdentity,
    blobPlatform: options.blobPlatform,
    runTransaction: inTransaction,
    normalizeImage: options.normalizeImage ?? normalizeWorkshopImage,
  });
  return Object.freeze({
    normalizationPersistence,
    async beginUpload(uploadActor: WorkshopActor, command: unknown) {
      const handoffCount = deferredCleanupOutboxIds.length;
      const response = await upload.beginUpload(requestFor(uploadActor), command);
      return Object.freeze({
        data: response.data,
        expiryOutboxId: deferredCleanupOutboxIds[handoffCount] ?? null,
      });
    },
    claimNormalization(
      uploadActor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      command: NormalizeCommand,
      source: ImageSourceBytes,
    ) {
      const claimedAt = now();
      return normalizationPersistence.claimNormalization(transaction, {
        actor: uploadActor,
        environment: 'preview',
        uploadIntentId: command.data.uploadIntentId,
        leaseId: options.generateId(),
        claimedAt,
        receivedByteLength: source.bytes.byteLength,
        receivedMediaType: source.mediaType,
      }).then(unwrapImagePersistenceResult);
    },
    authorizeNormalization(uploadActor: WorkshopActor, command: NormalizeCommand) {
      return inTransaction(transaction => normalizationPersistence.authorizeNormalization(
        transaction,
        {
          actor: uploadActor,
          environment: 'preview',
          uploadIntentId: command.data.uploadIntentId,
          authorizedAt: now(),
        },
      )).then(unwrapImagePersistenceResult);
    },
    normalizeUpload(
      uploadActor: WorkshopActor,
      command: NormalizeCommand,
      source: ImageSourceBytes,
      signal?: AbortSignal,
    ) {
      return normalization.normalizeUpload(
        requestFor(uploadActor, signal),
        command,
        () => ({
          byteLength: source.bytes.byteLength,
          mediaType: source.mediaType,
          readBytes: async () => source.bytes,
        }),
      );
    },
    async attachImage(
      uploadActor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      command: AttachNormalizedImageCommandV1,
    ) {
      const operation = command.data.operation.kind === 'create'
        ? { ...command.data.operation, assetId: `asset_${options.generateId()}` }
        : command.data.operation;
      const persisted = unwrapImagePersistenceResult(
        await attachmentPersistence.attachImage(transaction, {
          actor: uploadActor,
          environment: 'preview',
          draftId: command.data.draftId,
          uploadIntentId: command.data.uploadIntentId,
          expectedRevision: command.data.expectedRevision,
          operation,
          mutationFingerprint: createHash('sha256')
            .update(JSON.stringify(command.data))
            .digest('hex'),
          attachedAt: now(),
          gcOutboxId: options.generateId(),
        }),
      );
      return {
        schemaVersion: 1 as const,
        data: { ...persisted.attachment, status: 'attached' as const },
        gcOutboxId: persisted.gcOutboxId,
      };
    },
    deferredCleanupOutboxIds,
  });
}

describe('Drizzle Workshop managed image lifecycle', () => {
  it('creates one three-minute peak reservation and authorizes the exact declaration', async () => {
    const currentTime = new Date('2029-01-01T00:00:00.000Z');
    const replayUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37101';
    const replayPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
    const expiryOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
    const ids = [
      replayUploadIntentId,
      replayPrivateObjectId,
      expiryOutboxId,
      '019b1022-8a8e-7a86-96e8-3d458ac37104',
      '019b1022-8a8e-7a86-96e8-3d458ac37105',
      '019b1022-8a8e-7a86-96e8-3d458ac37106',
    ][Symbol.iterator]();
    const blob = createMemoryBlobPlatform();
    const service = createAssetTestOperations({
      blobPlatform: blob.platform,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
    });
    const command = {
      schemaVersion: 1 as const,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 1_024,
        declaredMediaType: 'image/png' as const,
      },
    };

    const begun = await service.beginUpload(actor, command);
    const uploadDeadlineAt = new Date(
      currentTime.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
    );
    expect(begun).toEqual({
      data: {
        uploadIntentId: replayUploadIntentId,
        status: 'reserved',
        uploadDeadlineAt: uploadDeadlineAt.toISOString(),
        maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
      expiryOutboxId,
    });
    await expect(service.authorizeNormalization(actor, {
      schemaVersion: 1,
      data: { uploadIntentId: replayUploadIntentId },
    })).resolves.toEqual({
      uploadIntentId: replayUploadIntentId,
      declaredByteLength: 1_024,
      declaredMediaType: 'image/png',
      uploadDeadlineAt,
    });

    const intent = await database.query<{
      state: string;
      declared_media_type: string;
      reserved_bytes: number;
      upload_deadline_at: Date;
      quota_released_at: Date | null;
    }>(`
      select state, declared_media_type, reserved_bytes,
        upload_deadline_at, quota_released_at
      from workshop_image_upload_intents where upload_intent_id = $1
    `, [replayUploadIntentId], { rowMode: 'object' });
    expect(intent.rows[0]).toEqual({
      state: 'reserved',
      declared_media_type: 'image/png',
      reserved_bytes: 1_024 + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      upload_deadline_at: uploadDeadlineAt,
      quota_released_at: null,
    });
    const usage = await database.query<{ reserved_bytes: number }>(`
      select private_blob_reserved_bytes as reserved_bytes
      from workshop_profile_usage where profile_id = $1
    `, [profileId], { rowMode: 'object' });
    expect(Number(usage.rows[0]?.reserved_bytes)).toBe(
      1_024 + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    );
    const expiry = await database.query<{
      topic: string;
      aggregate_id: string;
      available_at: Date;
    }>(`
      select topic, aggregate_id, available_at
      from workshop_cleanup_outbox where outbox_id = $1
    `, [expiryOutboxId], { rowMode: 'object' });
    expect(expiry.rows[0]).toEqual({
      topic: 'asset_expiry',
      aggregate_id: replayUploadIntentId,
      available_at: uploadDeadlineAt,
    });

    await expect(service.beginUpload(actor, command)).resolves.toEqual({
      data: begun.data,
      expiryOutboxId: null,
    });
    expect(service.deferredCleanupOutboxIds).toEqual([expiryOutboxId]);
  });

  it('immediately releases a reserved peak when normalization capacity rejects the claim',
    async () => {
      const otherPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37111';
      const otherWorkItemId = '019b1022-8a8e-7a86-96e8-3d458ac37112';
      const otherDraftId = '019b1022-8a8e-7a86-96e8-3d458ac37113';
      const thirdPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37114';
      const thirdWorkItemId = '019b1022-8a8e-7a86-96e8-3d458ac37115';
      const thirdDraftId = '019b1022-8a8e-7a86-96e8-3d458ac37116';
      const otherIds = [
        otherPackageRecordId,
        otherWorkItemId,
        otherDraftId,
      ][Symbol.iterator]();
      const thirdIds = [
        thirdPackageRecordId,
        thirdWorkItemId,
        thirdDraftId,
      ][Symbol.iterator]();
      await inTransaction((transaction) => createWorkshopPackageDraft(
        otherActor,
        transaction,
        'mod',
        {
          schemaVersion: 1,
          data: { clientRequestId, displayName: 'Rain', slug: 'rain' },
        },
        () => otherIds.next().value!,
      ));
      await inTransaction((transaction) => createWorkshopPackageDraft(
        thirdActor,
        transaction,
        'mod',
        {
          schemaVersion: 1,
          data: { clientRequestId, displayName: 'Wind', slug: 'wind' },
        },
        () => thirdIds.next().value!,
      ));

      const firstUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37121';
      const otherUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37124';
      const rejectedUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37127';
      const ids = [
        firstUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac37122',
        '019b1022-8a8e-7a86-96e8-3d458ac37123',
        otherUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac37125',
        '019b1022-8a8e-7a86-96e8-3d458ac37126',
        rejectedUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac37128',
        '019b1022-8a8e-7a86-96e8-3d458ac37129',
        '019b1022-8a8e-7a86-96e8-3d458ac3712a',
        '019b1022-8a8e-7a86-96e8-3d458ac3712b',
        '019b1022-8a8e-7a86-96e8-3d458ac3712c',
        '019b1022-8a8e-7a86-96e8-3d458ac3712d',
      ][Symbol.iterator]();
      const currentTime = new Date('2029-01-01T00:00:00.000Z');
      const blob = createMemoryBlobPlatform();
      const service = createAssetTestOperations({
        blobPlatform: blob.platform,
        generateId: () => ids.next().value!,
        now: () => new Date(currentTime),
      });
      const source = { bytes: Uint8Array.of(1), mediaType: 'image/png' as const };
      const uploads = [
        [actor, draftId, firstUploadIntentId, '019b1022-8a8e-7a86-96e8-3d458ac37131'],
        [otherActor, otherDraftId, otherUploadIntentId, '019b1022-8a8e-7a86-96e8-3d458ac37132'],
        [thirdActor, thirdDraftId, rejectedUploadIntentId, '019b1022-8a8e-7a86-96e8-3d458ac37133'],
      ] as const;
      for (const [uploadActor, uploadDraftId, expectedIntentId, requestId] of uploads) {
        const begun = await service.beginUpload(uploadActor, {
          schemaVersion: 1,
          data: {
            draftId: uploadDraftId,
            clientRequestId: requestId,
            declaredByteLength: 1,
            declaredMediaType: 'image/png',
          },
        });
        expect(begun.data.uploadIntentId).toBe(expectedIntentId);
      }
      await inTransaction((transaction) => service.claimNormalization(
        actor,
        transaction,
        { schemaVersion: 1, data: { uploadIntentId: firstUploadIntentId } },
        source,
      ));
      await inTransaction((transaction) => service.claimNormalization(
        otherActor,
        transaction,
        { schemaVersion: 1, data: { uploadIntentId: otherUploadIntentId } },
        source,
      ));
      const firstClaim = await database.query<{
        upload_deadline_at: Date;
        exact_permit: boolean;
      }>(`
        select intent.upload_deadline_at,
          intent.lease_id = permit.permit_id as exact_permit
        from workshop_image_upload_intents intent
        join workshop_image_normalization_permits permit
          on permit.upload_intent_id = intent.upload_intent_id
        where intent.upload_intent_id = $1
      `, [firstUploadIntentId], { rowMode: 'object' });
      expect(firstClaim.rows[0]).toEqual({
        upload_deadline_at: new Date(
          currentTime.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
        ),
        exact_permit: true,
      });

      await expect(service.normalizeUpload(
        thirdActor,
        { schemaVersion: 1, data: { uploadIntentId: rejectedUploadIntentId } },
        source,
      )).rejects.toMatchObject({ code: 'NORMALIZATION_CAPACITY_EXCEEDED' });
      const rejected = await database.query<{
        state: string;
        reserved_bytes: number;
        quota_released_at: Date | null;
      }>(`
        select state, reserved_bytes, quota_released_at
        from workshop_image_upload_intents where upload_intent_id = $1
      `, [rejectedUploadIntentId], { rowMode: 'object' });
      expect(rejected.rows[0]).toEqual({
        state: 'expired',
        reserved_bytes: 0,
        quota_released_at: currentTime,
      });
      const usage = await database.query<{ reserved_bytes: number }>(`
        select private_blob_reserved_bytes as reserved_bytes
        from workshop_profile_usage where profile_id = $1
      `, [thirdProfileId], { rowMode: 'object' });
      expect(Number(usage.rows[0]?.reserved_bytes)).toBe(0);
    }, 30_000);

  it('transfers headroom exactly once while replaying the same canonical plan', async () => {
    const source = await sharp({
      create: {
        width: 2,
        height: 2,
        channels: 3,
        background: '#102040',
      },
    }).png().toBuffer();
    const ids = [
      uploadIntentId,
      privateObjectId,
      '019b1022-8a8e-7a86-96e8-3d458ac37134',
      leaseId,
    ][Symbol.iterator]();
    const currentTime = new Date();
    const blob = createMemoryBlobPlatform();
    const service = createAssetTestOperations({
      blobPlatform: blob.platform,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
    });
    await service.beginUpload(actor, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: source.byteLength,
        declaredMediaType: 'image/png',
      },
    });
    const claim = await inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 1, data: { uploadIntentId } },
      { bytes: source, mediaType: 'image/png' },
    ));
    const normalized = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
    });
    const pathname = buildPrivateImageBlobPathname({
      packageRecordId,
      draftId,
      privateObjectId,
      sha256: normalized.metadata.sha256,
    });
    const planRecord = {
      claim,
      pathname,
      metadata: normalized.metadata,
      plannedAt: currentTime,
    };

    const firstPlan = await inTransaction(async (transaction) => (
      unwrapImagePersistenceResult(
        await service.normalizationPersistence.planNormalizedImage(
          transaction,
          planRecord,
        ),
      )
    ));
    const replayedPlan = await inTransaction(async (transaction) => (
      unwrapImagePersistenceResult(
        await service.normalizationPersistence.planNormalizedImage(
          transaction,
          planRecord,
        ),
      )
    ));
    expect(replayedPlan).toEqual(firstPlan);
    expect(firstPlan.state).toBe('planned');
    const ledger = await database.query<{
      reserved_bytes: number;
      quota_released_at: Date | null;
      profile_reserved: number;
      profile_private: number;
    }>(`
      select i.reserved_bytes, i.quota_released_at,
        u.private_blob_reserved_bytes as profile_reserved,
        u.unpublished_private_blob_bytes as profile_private
      from workshop_image_upload_intents i
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' });
    expect(ledger.rows[0]).toMatchObject({
      reserved_bytes: 0,
      quota_released_at: currentTime,
      profile_reserved: 0,
      profile_private: normalized.metadata.byteLength,
    });
    expect(blob.pathnames()).toEqual([]);
  });

  it.each([
    {
      phase: 'before the canonical plan',
      planned: false,
      clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37801',
      ids: [
        '019b1022-8a8e-7a86-96e8-3d458ac37701',
        '019b1022-8a8e-7a86-96e8-3d458ac37702',
        '019b1022-8a8e-7a86-96e8-3d458ac37703',
        '019b1022-8a8e-7a86-96e8-3d458ac37704',
      ],
      gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37705',
    },
    {
      phase: 'after the canonical plan',
      planned: true,
      clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37811',
      ids: [
        '019b1022-8a8e-7a86-96e8-3d458ac37711',
        '019b1022-8a8e-7a86-96e8-3d458ac37712',
        '019b1022-8a8e-7a86-96e8-3d458ac37713',
        '019b1022-8a8e-7a86-96e8-3d458ac37714',
      ],
      gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37715',
    },
  ])('settles normalization failure $phase even after the Draft freezes', async ({
    planned,
    clientRequestId: failureClientRequestId,
    ids: failureIds,
    gcOutboxId,
  }) => {
    const source = await sharp({
      create: {
        width: 2,
        height: 2,
        channels: 3,
        background: '#204010',
      },
    }).png().toBuffer();
    const ids = failureIds[Symbol.iterator]();
    const startedAt = new Date();
    const failedAt = new Date(startedAt.getTime() + 1_000);
    const blob = createMemoryBlobPlatform();
    const service = createAssetTestOperations({
      blobPlatform: blob.platform,
      generateId: () => ids.next().value!,
      now: () => new Date(startedAt),
    });
    const begun = await service.beginUpload(actor, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId: failureClientRequestId,
        declaredByteLength: source.byteLength,
        declaredMediaType: 'image/png',
      },
    });
    const claim = await inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 1, data: { uploadIntentId: begun.data.uploadIntentId } },
      { bytes: source, mediaType: 'image/png' },
    ));
    const normalized = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
    });
    if (planned) {
      const pathname = buildPrivateImageBlobPathname({
        packageRecordId,
        draftId,
        privateObjectId: claim.privateObjectId,
        sha256: normalized.metadata.sha256,
      });
      await expect(inTransaction((transaction) => (
        service.normalizationPersistence.planNormalizedImage(transaction, {
          claim,
          pathname,
          metadata: normalized.metadata,
          plannedAt: startedAt,
        })
      ))).resolves.toMatchObject({ ok: true, value: { state: 'planned' } });
    }

    await database.query(`
      update workshop_authoring_drafts
      set frozen_at = $2
      where draft_id = $1
    `, [draftId, startedAt]);
    await expect(inTransaction((transaction) => (
      service.normalizationPersistence.failNormalization(transaction, {
        claim,
        failureCode: 'NORMALIZATION_FAILED',
        failedAt,
        gcOutboxId,
      })
    ))).resolves.toEqual({
      ok: true,
      value: { gcOutboxId: planned ? gcOutboxId : null },
    });

    const settled = await database.query<{
      state: string;
      failure_code: string;
      reserved_bytes: number;
      quota_released_at: Date;
      failed_at: Date;
      profile_reserved: number;
      profile_private: number;
      frozen_at: Date;
    }>(`
      select intent.state, intent.failure_code, intent.reserved_bytes,
        intent.quota_released_at, intent.failed_at,
        usage.private_blob_reserved_bytes as profile_reserved,
        usage.unpublished_private_blob_bytes as profile_private,
        draft.frozen_at
      from workshop_image_upload_intents intent
      join workshop_profile_usage usage
        on usage.profile_id = intent.owner_profile_id
      join workshop_authoring_drafts draft on draft.draft_id = $2
      where intent.upload_intent_id = $1
    `, [claim.uploadIntentId, draftId], { rowMode: 'object' });
    expect(settled.rows[0]).toMatchObject({
      state: 'failed',
      failure_code: 'NORMALIZATION_FAILED',
      reserved_bytes: 0,
      quota_released_at: planned ? startedAt : failedAt,
      failed_at: failedAt,
      profile_reserved: 0,
      profile_private: planned ? normalized.metadata.byteLength : 0,
      frozen_at: startedAt,
    });
    await expect(database.query<{ permit_id: string }>(`
      select permit_id from workshop_image_normalization_permits
      where upload_intent_id = $1
    `, [claim.uploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({ rows: [] });

    const cleanup = await database.query<{
      state: string;
      pending_delete_at: Date;
      delete_next_attempt_at: Date;
      quota_released_at: Date | null;
      outbox_id: string;
      topic: string;
      aggregate_id: string;
      available_at: Date;
    }>(`
      select object.state, object.pending_delete_at, object.delete_next_attempt_at,
        object.quota_released_at, outbox.outbox_id, outbox.topic,
        outbox.aggregate_id, outbox.available_at
      from workshop_private_image_objects object
      left join workshop_cleanup_outbox outbox
        on outbox.aggregate_id = object.private_object_id
        and outbox.topic = 'asset_gc'
      where object.private_object_id = $1
    `, [claim.privateObjectId], { rowMode: 'object' });
    expect(cleanup.rows).toEqual(planned
      ? [{
          state: 'pending_delete',
          pending_delete_at: failedAt,
          delete_next_attempt_at: failedAt,
          quota_released_at: null,
          outbox_id: gcOutboxId,
          topic: 'asset_gc',
          aggregate_id: claim.privateObjectId,
          available_at: failedAt,
        }]
      : []);
  });

  it('rejects finalization at the deadline and lets expiry take over the planned image',
    async () => {
      const source = await sharp({
        create: {
          width: 2,
          height: 2,
          channels: 3,
          background: '#102040',
        },
      }).png().toBuffer();
      const ids = [
        uploadIntentId,
        privateObjectId,
        '019b1022-8a8e-7a86-96e8-3d458ac37135',
        leaseId,
      ][Symbol.iterator]();
      const startedAt = new Date();
      const blob = createMemoryBlobPlatform();
      const service = createAssetTestOperations({
        blobPlatform: blob.platform,
        generateId: () => ids.next().value!,
        now: () => new Date(startedAt),
      });
      const begun = await service.beginUpload(actor, {
        schemaVersion: 1,
        data: {
          draftId,
          clientRequestId,
          declaredByteLength: source.byteLength,
          declaredMediaType: 'image/png',
        },
      });
      const claim = await inTransaction((transaction) => service.claimNormalization(
        actor,
        transaction,
        { schemaVersion: 1, data: { uploadIntentId } },
        { bytes: source, mediaType: 'image/png' },
      ));
      const normalized = await normalizeWorkshopImage({
        bytes: source,
        declaredMediaType: 'image/png',
      });
      const pathname = buildPrivateImageBlobPathname({
        packageRecordId,
        draftId,
        privateObjectId,
        sha256: normalized.metadata.sha256,
      });
      const planned = await inTransaction((transaction) => (
        service.normalizationPersistence.planNormalizedImage(transaction, {
          claim,
          pathname,
          metadata: normalized.metadata,
          plannedAt: startedAt,
        })
      ));
      expect(planned).toMatchObject({ ok: true, value: { state: 'planned' } });

      const uploadDeadlineAt = new Date(begun.data.uploadDeadlineAt);
      const finalization = {
        claim,
        pathname,
        metadata: normalized.metadata,
        blobUrl: `https://private.example/${pathname}`,
        etag: 'canonical-etag',
      };

      await expect(inTransaction((transaction) => (
        service.normalizationPersistence.finalizeNormalization(transaction, {
          ...finalization,
          completedAt: uploadDeadlineAt,
        })
      ))).resolves.toEqual({ ok: false, code: 'UPLOAD_INTENT_EXPIRED' });
      const maintenancePersistence = createDrizzleWorkshopImageMaintenancePersistence();
      await expect(inTransaction((transaction) => maintenancePersistence.expireUpload(
        transaction,
        {
          environment: 'preview',
          uploadIntentId,
          now: uploadDeadlineAt,
          gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac3713b',
        },
      ))).resolves.toMatchObject({ status: 'completed' });

      const staleUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37136';
      const stalePrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37137';
      const staleLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37138';
      const staleClientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37139';
      const crossingDeadline = new Date(Date.now() + 3_000);
      const crossingStartedAt = new Date(
        crossingDeadline.getTime() - WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
      );
      const staleIds = [
        staleUploadIntentId,
        stalePrivateObjectId,
        '019b1022-8a8e-7a86-96e8-3d458ac3713a',
      ][Symbol.iterator]();
      const staleService = createAssetTestOperations({
        blobPlatform: blob.platform,
        generateId: () => staleIds.next().value!,
        now: () => new Date(crossingStartedAt),
      });
      await staleService.beginUpload(actor, {
        schemaVersion: 1,
        data: {
          draftId,
          clientRequestId: staleClientRequestId,
          declaredByteLength: source.byteLength,
          declaredMediaType: 'image/png',
        },
      });
      const staleClaimedAt = new Date();
      const staleClaim = await inTransaction(async (transaction) => (
        unwrapImagePersistenceResult(
          await staleService.normalizationPersistence.claimNormalization(transaction, {
            actor,
            environment: 'preview',
            uploadIntentId: staleUploadIntentId,
            leaseId: staleLeaseId,
            claimedAt: staleClaimedAt,
            receivedByteLength: source.byteLength,
            receivedMediaType: 'image/png',
          }),
        )
      ));
      const stalePathname = buildPrivateImageBlobPathname({
        packageRecordId,
        draftId,
        privateObjectId: stalePrivateObjectId,
        sha256: normalized.metadata.sha256,
      });
      expect(await inTransaction((transaction) => (
        staleService.normalizationPersistence.planNormalizedImage(transaction, {
          claim: staleClaim,
          pathname: stalePathname,
          metadata: normalized.metadata,
          plannedAt: staleClaimedAt,
        })
      ))).toMatchObject({ ok: true, value: { state: 'planned' } });
      const readStaleFinalizationState = () => database.query(`
        select
          i.state as intent_state,
          i.ready_at,
          i.lease_id,
          i.reserved_bytes,
          i.quota_released_at as intent_quota_released_at,
          o.state as object_state,
          o.blob_url,
          o.etag,
          u.private_blob_reserved_bytes,
          u.unpublished_private_blob_bytes,
          (select count(*)::int from workshop_image_normalization_permits p
            where p.upload_intent_id = i.upload_intent_id) as permit_count
        from workshop_image_upload_intents i
        join workshop_private_image_objects o
          on o.private_object_id = i.private_object_id
        join workshop_profile_usage u
          on u.profile_id = i.owner_profile_id
        where i.upload_intent_id = $1
      `, [staleUploadIntentId], { rowMode: 'object' });
      const beforeCrossingFinalization = await readStaleFinalizationState();
      const finalizationError = await inTransaction((transaction) => (
        staleService.normalizationPersistence.finalizeNormalization(
          delayUploadIntentUpdateUntil(
            transaction,
            new Date(crossingDeadline.getTime() + 10),
          ),
          {
            ...finalization,
            claim: staleClaim,
            pathname: stalePathname,
            completedAt: new Date(crossingDeadline.getTime() - 1),
          },
        )
      )).then(
        () => null,
        (error: unknown) => error,
      );
      expect(isAuthenticWorkshopImageError(finalizationError)).toBe(true);
      expect(finalizationError).toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });
      await expect(readStaleFinalizationState()).resolves.toEqual(beforeCrossingFinalization);

      await expect(database.query<{ intent_state: string; object_state: string }>(`
        select i.state as intent_state, o.state as object_state
        from workshop_image_upload_intents i
        join workshop_private_image_objects o
          on o.private_object_id = i.private_object_id
        where i.upload_intent_id in ($1, $2)
        order by i.upload_intent_id
      `, [uploadIntentId, staleUploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [
          { intent_state: 'expired', object_state: 'pending_delete' },
          { intent_state: 'processing', object_state: 'planned' },
        ],
      });
    });

  it('normalizes only the in-memory body and keeps a short ready owner until attach', async () => {
    const source = await sharp({
      create: {
        width: 8,
        height: 6,
        channels: 4,
        background: { r: 12, g: 34, b: 56, alpha: 0.75 },
      },
    }).png().toBuffer();
    const ids = [
      uploadIntentId,
      privateObjectId,
      '019b1022-8a8e-7a86-96e8-3d458ac37141',
      leaseId,
      assetId,
      '019b1022-8a8e-7a86-96e8-3d458ac37142',
    ][Symbol.iterator]();
    let currentTime = new Date(Date.now() - 150_000);
    const createdAt = new Date(currentTime);
    const blob = createMemoryBlobPlatform();
    const service = createAssetTestOperations({
      blobPlatform: blob.platform,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
    });
    const begun = await service.beginUpload(actor, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: source.byteLength,
        declaredMediaType: 'image/png',
      },
    });
    await expect(service.authorizeNormalization(actor, {
      schemaVersion: 1,
      data: { uploadIntentId },
    })).resolves.toMatchObject({
      declaredByteLength: source.byteLength,
      declaredMediaType: 'image/png',
      uploadDeadlineAt: new Date(begun.data.uploadDeadlineAt),
    });

    currentTime = new Date();
    const normalized = await service.normalizeUpload(
      actor,
      { schemaVersion: 1, data: { uploadIntentId } },
      { bytes: source, mediaType: 'image/png' },
    );
    expect(normalized).toMatchObject({
      data: {
        uploadIntentId,
        status: 'ready',
        mimeType: 'image/webp',
      },
    });
    expect(blob.pathnames()).toHaveLength(1);
    expect(blob.pathnames()[0]).toMatch(/^packages\//u);

    const ready = await database.query<{
      state: string;
      reserved_bytes: number;
      upload_deadline_at: Date;
      quota_released_at: Date | null;
      byte_length: number;
      reference_count: number;
      object_state: string;
      profile_reserved: number;
      profile_private: number;
    }>(`
      select i.state, i.reserved_bytes, i.upload_deadline_at,
        i.quota_released_at, o.byte_length, o.reference_count,
        o.state as object_state,
        u.private_blob_reserved_bytes as profile_reserved,
        u.unpublished_private_blob_bytes as profile_private
      from workshop_image_upload_intents i
      join workshop_private_image_objects o
        on o.private_object_id = i.private_object_id
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' });
    expect(ready.rows[0]).toMatchObject({
      state: 'ready',
      reserved_bytes: 0,
      upload_deadline_at: new Date(
        createdAt.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
      ),
      quota_released_at: currentTime,
      reference_count: 0,
      object_state: 'active',
      profile_reserved: 0,
    });
    expect(Number(ready.rows[0]?.profile_private)).toBe(
      Number(ready.rows[0]?.byte_length),
    );

    const attached = await inTransaction((transaction) => service.attachImage(
      actor,
      transaction,
      {
        schemaVersion: 1,
        data: {
          draftId,
          uploadIntentId,
          expectedRevision: 0,
          operation: { kind: 'create', label: 'Cover', path: 'assets/cover.webp' },
        },
      },
    ));
    expect(attached.data).toMatchObject({ status: 'attached', assetId: `asset_${assetId}` });
    const ownership = await database.query<{
      intent_state: string;
      reference_count: number;
    }>(`
      select i.state as intent_state, o.reference_count
      from workshop_image_upload_intents i
      join workshop_private_image_objects o
        on o.private_object_id = i.private_object_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' });
    expect(ownership.rows[0]).toEqual({
      intent_state: 'attached',
      reference_count: 1,
    });
  });

  it('normalizes every upload identically while cover mutations remain path-owned',
    async () => {
      const source = await sharp({
        create: {
          width: 16,
          height: 9,
          channels: 4,
          background: { r: 28, g: 56, b: 84, alpha: 1 },
        },
      }).png().toBuffer();
      const generatedIds = [
        '019b1022-8a8e-7a86-96e8-3d458ac37501',
        '019b1022-8a8e-7a86-96e8-3d458ac37502',
        '019b1022-8a8e-7a86-96e8-3d458ac37503',
        '019b1022-8a8e-7a86-96e8-3d458ac37504',
        '019b1022-8a8e-7a86-96e8-3d458ac3750c',
        '019b1022-8a8e-7a86-96e8-3d458ac3750d',
        '019b1022-8a8e-7a86-96e8-3d458ac3750e',
        '019b1022-8a8e-7a86-96e8-3d458ac37505',
        '019b1022-8a8e-7a86-96e8-3d458ac3750f',
        '019b1022-8a8e-7a86-96e8-3d458ac37506',
        '019b1022-8a8e-7a86-96e8-3d458ac37507',
        '019b1022-8a8e-7a86-96e8-3d458ac37508',
        '019b1022-8a8e-7a86-96e8-3d458ac37510',
        '019b1022-8a8e-7a86-96e8-3d458ac37511',
        '019b1022-8a8e-7a86-96e8-3d458ac37512',
        '019b1022-8a8e-7a86-96e8-3d458ac37509',
        '019b1022-8a8e-7a86-96e8-3d458ac3750a',
        '019b1022-8a8e-7a86-96e8-3d458ac3750b',
        '019b1022-8a8e-7a86-96e8-3d458ac37513',
        '019b1022-8a8e-7a86-96e8-3d458ac37514',
        '019b1022-8a8e-7a86-96e8-3d458ac37515',
      ][Symbol.iterator]();
      const clientRequestIds = [
        '019b1022-8a8e-7a86-96e8-3d458ac37601',
        '019b1022-8a8e-7a86-96e8-3d458ac37602',
        '019b1022-8a8e-7a86-96e8-3d458ac37603',
      ][Symbol.iterator]();
      const blob = createMemoryBlobPlatform();
      const service = createAssetTestOperations({
        blobPlatform: blob.platform,
        generateId: () => {
          const generated = generatedIds.next().value;
          if (!generated) throw new Error('Exhausted cover fixture IDs');
          return generated;
        },
      });

      async function prepareReady() {
        const clientRequestId = clientRequestIds.next().value;
        if (!clientRequestId) throw new Error('Exhausted cover client request IDs');
        const begun = await service.beginUpload(actor, {
          schemaVersion: 1,
          data: {
            draftId,
            clientRequestId,
            declaredByteLength: source.byteLength,
            declaredMediaType: 'image/png',
          },
        });
        await expect(service.normalizeUpload(
          actor,
          {
            schemaVersion: 1,
            data: { uploadIntentId: begun.data.uploadIntentId },
          },
          { bytes: source, mediaType: 'image/png' },
        )).resolves.toMatchObject({
          data: {
            status: 'ready',
            blurDataURL: expect.stringMatching(/^data:image\/webp;base64,/u),
          },
        });
        return begun.data.uploadIntentId;
      }

      const firstCoverUpload = await prepareReady();
      await expect(database.query<{
        normalizer_version: string;
        blur_data_url: string;
      }>(`
        select o.normalizer_version, o.blur_data_url
        from workshop_image_upload_intents i
        join workshop_private_image_objects o
          on o.private_object_id = i.private_object_id
        where i.upload_intent_id = $1
      `, [firstCoverUpload], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          normalizer_version: WORKSHOP_IMAGE_NORMALIZER_VERSION,
          blur_data_url: expect.stringMatching(/^data:image\/webp;base64,/u),
        }],
      });

      const created = await inTransaction((transaction) => service.attachImage(
        actor,
        transaction,
        {
          schemaVersion: 1,
          data: {
            draftId,
            uploadIntentId: firstCoverUpload,
            expectedRevision: 0,
            operation: {
              kind: 'create',
              label: 'Package 封面',
              path: WORKSHOP_COVER_ASSET_PATH,
            },
          },
        },
      ));
      expect(created.data).toMatchObject({
        revision: 1,
      });

      await prepareReady();

      const replacementUpload = await prepareReady();
      const replaced = await inTransaction((transaction) => service.attachImage(
        actor,
        transaction,
        {
          schemaVersion: 1,
          data: {
            draftId,
            uploadIntentId: replacementUpload,
            expectedRevision: 1,
            operation: { kind: 'replace', assetId: created.data.assetId },
          },
        },
      ));
      expect(replaced.data).toMatchObject({
        assetId: created.data.assetId,
        revision: 2,
      });
      expect(replaced.gcOutboxId).not.toBeNull();
      const [replacedObject] = (await database.query<{
        state: string;
        reference_count: number;
        unreferenced_at: Date;
        pending_delete_at: Date;
        outbox_id: string;
        available_at: Date;
      }>(`
        select o.state, o.reference_count, o.unreferenced_at, o.pending_delete_at,
          x.outbox_id, x.available_at
        from workshop_private_image_objects o
        join workshop_cleanup_outbox x on x.aggregate_id = o.private_object_id
        where o.source_upload_intent_id = $1 and x.topic = 'asset_gc'
      `, [firstCoverUpload], { rowMode: 'object' })).rows;
      expect(replacedObject).toMatchObject({
        state: 'pending_delete',
        reference_count: 0,
        outbox_id: replaced.gcOutboxId,
        pending_delete_at: replacedObject!.unreferenced_at,
        available_at: replacedObject!.pending_delete_at,
      });
      await expect(database.query<{ upload_intent_id: string }>(`
        select i.upload_intent_id
        from workshop_draft_private_image_references r
        join workshop_private_image_objects o on o.private_object_id = r.private_object_id
        join workshop_image_upload_intents i on i.private_object_id = o.private_object_id
        where r.draft_id = $1 and r.asset_id = $2
      `, [draftId, created.data.assetId.slice('asset_'.length)], {
        rowMode: 'object',
      })).resolves.toMatchObject({
        rows: [{ upload_intent_id: replacementUpload }],
      });

      await expect(database.query<{
        source_upload_intent_id: string;
        reference_count: number;
      }>(`
        select source_upload_intent_id, reference_count
        from workshop_private_image_objects
        where source_upload_intent_id in ($1, $2)
        order by source_upload_intent_id
      `, [firstCoverUpload, replacementUpload], {
        rowMode: 'object',
      })).resolves.toMatchObject({
        rows: [
          { source_upload_intent_id: firstCoverUpload, reference_count: 0 },
          { source_upload_intent_id: replacementUpload, reference_count: 1 },
        ],
      });
    }, 30_000);
});
