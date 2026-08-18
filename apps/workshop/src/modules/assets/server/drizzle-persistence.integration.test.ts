import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';

import {
  applyDraftUpdate,
  createDrizzleAuthoringPersistence,
  createWorkshopAuthoringService,
} from '@/modules/authoring/server';
import {
  WORKSHOP_COVER_ASSET_PATH,
  WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
} from '@/modules/assets/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import type {
  ServerOwnedBlobPathname,
  WorkshopBlobMetadata,
  WorkshopBlobPlatformPort,
  WorkshopBlobRead,
} from '@/platform/blob';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleWorkshopImageAssetPersistence } from './drizzle-persistence';
import { normalizeWorkshopImage } from './image-normalizer';
import {
  createWorkshopImageAssetService as createWorkshopImageAssetServiceBase,
  type CreateWorkshopImageAssetServiceOptions,
} from './service';

const draftUpdates = Object.freeze({ apply: applyDraftUpdate });

function createWorkshopImageAssetService<Transaction>(
  options: CreateWorkshopImageAssetServiceOptions<Transaction>,
) {
  return createWorkshopImageAssetServiceBase({
    ...options,
    normalizeImage: options.normalizeImage ?? normalizeWorkshopImage,
  });
}

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37001';
const otherProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37002';
const thirdProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37020';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37003';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37004';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37005';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37006';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37007';
const leaseId = '019b1022-8a8e-7a86-96e8-3d458ac37008';
const retryLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37009';
const assetId = '019b1022-8a8e-7a86-96e8-3d458ac3700a';
const replayGeneratedAssetId = '019b1022-8a8e-7a86-96e8-3d458ac3700b';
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
  let failDeleteCount = 0;
  let headCalls = 0;
  let pausedPut: Readonly<{
    started: () => void;
    released: Promise<void>;
  }> | null = null;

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
      headCalls += 1;
      return objects.get(pathname)?.metadata ?? null;
    },
    async put(input: {
      pathname: ServerOwnedBlobPathname;
      body: string | Buffer | Blob | ArrayBuffer;
      contentType: string;
    }) {
      const pause = pausedPut;
      pausedPut = null;
      if (pause) {
        pause.started();
        await pause.released;
      }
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
      };
    },
    async delete(pathname: ServerOwnedBlobPathname) {
      if (failDeleteCount > 0) {
        failDeleteCount -= 1;
        throw new Error('injected delete failure');
      }
      objects.delete(pathname);
    },
    async issueUploadGrant() {
      throw new Error('client upload grant is not used by this integration test');
    },
    async handleUpload() {
      throw new Error('client upload adapter is not used by this integration test');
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
    seed(pathname: string, bytes: Buffer, contentType: string) {
      objects.set(pathname, { bytes, metadata: metadata(pathname, bytes, contentType) });
    },
    has: (pathname: string) => objects.has(pathname),
    failNextDelete: () => { failDeleteCount += 1; },
    headCallCount: () => headCalls,
    pauseNextPut() {
      let markStarted!: () => void;
      let release!: () => void;
      const started = new Promise<void>((resolve) => { markStarted = resolve; });
      const released = new Promise<void>((resolve) => { release = resolve; });
      pausedPut = { started: markStarted, released };
      return Object.freeze({ started, release });
    },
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
  const authoring = createWorkshopAuthoringService(
    createDrizzleAuthoringPersistence(),
    () => authoringIds.next().value!,
  );
  await testDatabase.execute((db) => db.transaction((transaction) => authoring.createMod(
    actor,
    transaction,
    { schemaVersion: 1, data: { displayName: 'Snow', slug: 'snow' } },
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

describe('Drizzle Workshop managed image lifecycle', () => {
  it('enforces database-backed account and global normalization slots across workers',
    async () => {
      const otherPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac372a1';
      const otherWorkItemId = '019b1022-8a8e-7a86-96e8-3d458ac372a2';
      const otherDraftId = '019b1022-8a8e-7a86-96e8-3d458ac372a3';
      const thirdPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac372a4';
      const thirdWorkItemId = '019b1022-8a8e-7a86-96e8-3d458ac372a5';
      const thirdDraftId = '019b1022-8a8e-7a86-96e8-3d458ac372a6';
      const firstUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac372b1';
      const secondUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac372b3';
      const otherUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac372b5';
      const thirdUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac372b7';
      const authoring = createDrizzleAuthoringPersistence();
      const otherAuthoringIds = [
        otherPackageRecordId,
        otherWorkItemId,
        otherDraftId,
      ][Symbol.iterator]();
      const thirdAuthoringIds = [
        thirdPackageRecordId,
        thirdWorkItemId,
        thirdDraftId,
      ][Symbol.iterator]();
      await inTransaction((transaction) => createWorkshopAuthoringService(
        authoring,
        () => otherAuthoringIds.next().value!,
      ).createMod(otherActor, transaction, {
        schemaVersion: 1,
        data: { displayName: 'Rain', slug: 'rain' },
      }));
      await inTransaction((transaction) => createWorkshopAuthoringService(
        authoring,
        () => thirdAuthoringIds.next().value!,
      ).createMod(thirdActor, transaction, {
        schemaVersion: 1,
        data: { displayName: 'Wind', slug: 'wind' },
      }));

      const generatedIds = [
        firstUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac372b2',
        '019b1022-8a8e-7a86-96e8-3d458ac372b9',
        secondUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac372b4',
        '019b1022-8a8e-7a86-96e8-3d458ac372ba',
        otherUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac372b6',
        '019b1022-8a8e-7a86-96e8-3d458ac372bb',
        thirdUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac372b8',
        '019b1022-8a8e-7a86-96e8-3d458ac372bc',
        '019b1022-8a8e-7a86-96e8-3d458ac372d1',
        '019b1022-8a8e-7a86-96e8-3d458ac372d2',
        '019b1022-8a8e-7a86-96e8-3d458ac372d3',
        '019b1022-8a8e-7a86-96e8-3d458ac372d4',
        '019b1022-8a8e-7a86-96e8-3d458ac372d5',
        '019b1022-8a8e-7a86-96e8-3d458ac372d6',
        '019b1022-8a8e-7a86-96e8-3d458ac372d7',
      ][Symbol.iterator]();
      let currentTime = new Date();
      const blob = createMemoryBlobPlatform();
      const service = createWorkshopImageAssetService({
        persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
        blobPlatform: blob.platform,
        uploadCallbackUrl:
          'https://workshop.example/workshop/api/internal/blob/upload-completed',
        runTransaction: inTransaction,
        generateId: () => {
          const generated = generatedIds.next().value;
          if (!generated) throw new Error('Exhausted normalization concurrency IDs');
          return generated;
        },
        now: () => new Date(currentTime),
      });
      const source = await sharp({
        create: {
          width: 2,
          height: 2,
          channels: 3,
          background: '#102040',
        },
      }).png().toBuffer();
      const uploads = [
        {
          actor,
          draftId,
          uploadIntentId: firstUploadIntentId,
          clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac372c1',
        },
        {
          actor,
          draftId,
          uploadIntentId: secondUploadIntentId,
          clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac372c2',
        },
        {
          actor: otherActor,
          draftId: otherDraftId,
          uploadIntentId: otherUploadIntentId,
          clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac372c3',
        },
        {
          actor: thirdActor,
          draftId: thirdDraftId,
          uploadIntentId: thirdUploadIntentId,
          clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac372c4',
        },
      ] as const;
      for (const upload of uploads) {
        const begun = await inTransaction((transaction) => service.beginUpload(
          upload.actor,
          transaction,
          {
            schemaVersion: 2,
            data: {
              draftId: upload.draftId,
              clientRequestId: upload.clientRequestId,
              declaredByteLength: source.byteLength,
              purpose: 'asset',
            },
          },
        ));
        expect(begun.data.uploadIntentId).toBe(upload.uploadIntentId);
        blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
        await service.recordUploadCallback({ uploadIntentId: upload.uploadIntentId });
      }

      async function claim(
        claimActor: WorkshopActor,
        claimUploadIntentId: string,
      ) {
        const result = await inTransaction((transaction) => service.claimNormalization(
          claimActor,
          transaction,
          {
            schemaVersion: 2,
            data: { uploadIntentId: claimUploadIntentId },
          },
        ));
        if (result.kind !== 'claimed') throw new Error('Expected a normalization permit');
        return result;
      }

      const firstClaim = await claim(actor, firstUploadIntentId);
      await expect(database.query(`
        insert into workshop_image_normalization_permits (
          permit_id, upload_intent_id, owner_profile_id, environment,
          global_slot, owner_slot, acquired_at, expires_at
        ) values ($1, $2, $3, 'preview', 2, 1, $4, $5)
      `, [
        '019b1022-8a8e-7a86-96e8-3d458ac372e1',
        secondUploadIntentId,
        profileId,
        currentTime,
        new Date(currentTime.getTime() + 60_000),
      ])).rejects.toThrow(
        'workshop_image_normalization_permits_owner_slot_unique',
      );
      await expect(claim(actor, secondUploadIntentId)).rejects.toMatchObject({
        code: 'NORMALIZATION_CAPACITY_EXCEEDED',
      });
      const otherClaim = await claim(otherActor, otherUploadIntentId);
      await expect(database.query(`
        insert into workshop_image_normalization_permits (
          permit_id, upload_intent_id, owner_profile_id, environment,
          global_slot, owner_slot, acquired_at, expires_at
        ) values ($1, $2, $3, 'preview', 1, 1, $4, $5)
      `, [
        '019b1022-8a8e-7a86-96e8-3d458ac372e2',
        thirdUploadIntentId,
        thirdProfileId,
        currentTime,
        new Date(currentTime.getTime() + 60_000),
      ])).rejects.toThrow(
        'workshop_image_normalization_permits_global_slot_unique',
      );
      await expect(claim(thirdActor, thirdUploadIntentId)).rejects.toMatchObject({
        code: 'NORMALIZATION_CAPACITY_EXCEEDED',
      });
      await expect(database.query<{
        owner_profile_id: string;
        global_slot: number;
        owner_slot: number;
      }>(`
        select owner_profile_id, global_slot, owner_slot
        from workshop_image_normalization_permits
        order by global_slot
      `, [], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [
          { owner_profile_id: profileId, global_slot: 1, owner_slot: 1 },
          { owner_profile_id: otherProfileId, global_slot: 2, owner_slot: 1 },
        ],
      });

      const abort = new AbortController();
      abort.abort(new DOMException('request closed', 'AbortError'));
      await expect(service.completeNormalization(firstClaim, {
        signal: abort.signal,
      })).rejects.toMatchObject({ name: 'AbortError' });
      const secondClaim = await claim(actor, secondUploadIntentId);
      await expect(service.completeNormalization(otherClaim, {
        signal: abort.signal,
      })).rejects.toMatchObject({ name: 'AbortError' });
      const thirdClaim = await claim(thirdActor, thirdUploadIntentId);

      currentTime = new Date(currentTime.getTime() + 2 * 60 * 1_000 + 1);
      const reclaimedFirst = await claim(actor, firstUploadIntentId);
      await expect(service.completeNormalization(thirdClaim, {
        signal: abort.signal,
      })).rejects.toMatchObject({ name: 'AbortError' });
      await expect(database.query<{
        permit_id: string;
        upload_intent_id: string;
      }>(`
        select permit_id, upload_intent_id
        from workshop_image_normalization_permits
      `, [], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          permit_id: reclaimedFirst.leaseId,
          upload_intent_id: firstUploadIntentId,
        }],
      });
      await expect(service.completeNormalization(reclaimedFirst, {
        signal: abort.signal,
      })).rejects.toMatchObject({ name: 'AbortError' });
      const permitsAfterAbort = await database.query<{
        count: number | bigint | string;
      }>(`
        select count(*) as count from workshop_image_normalization_permits
      `, [], { rowMode: 'object' });
      expect(Number(permitsAfterAbort.rows[0]?.count)).toBe(0);

      await expect(service.completeNormalization(secondClaim, {
        signal: abort.signal,
      })).rejects.toMatchObject({ name: 'AbortError' });
      await expect(database.query<{
        upload_intent_id: string;
        client_request_id: string;
        private_object_id: string;
        state: string;
      }>(`
        select upload_intent_id, client_request_id, private_object_id, state
        from workshop_image_upload_intents
        where upload_intent_id = $1
      `, [secondUploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          upload_intent_id: secondUploadIntentId,
          client_request_id: uploads[1].clientRequestId,
          private_object_id: '019b1022-8a8e-7a86-96e8-3d458ac372b4',
          state: 'uploaded',
        }],
      });
    }, 30_000);

  it('self-confirms a callbackless reserved upload and deletes its raw Blob after normalization',
    async () => {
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
        '019b1022-8a8e-7a86-96e8-3d458ac372a0',
        retryLeaseId,
        leaseId,
        '019b1022-8a8e-7a86-96e8-3d458ac372a1',
      ][Symbol.iterator]();
      const currentTime = new Date();
      const blob = createMemoryBlobPlatform();
      const service = createWorkshopImageAssetService({
        persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
        blobPlatform: blob.platform,
        uploadCallbackUrl:
          'https://workshop.example/workshop/api/internal/blob/upload-completed',
        runTransaction: inTransaction,
        generateId: () => ids.next().value!,
        now: () => new Date(currentTime),
      });
      const begun = await inTransaction((transaction) => service.beginUpload(
        actor,
        transaction,
        {
          schemaVersion: 2,
          data: {
            draftId,
            clientRequestId,
            declaredByteLength: source.byteLength,
            purpose: 'asset',
          },
        },
      ));
      blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');

      const reserved = await inTransaction((transaction) => service.claimNormalization(
        actor,
        transaction,
        { schemaVersion: 2, data: { uploadIntentId } },
      ));
      expect(reserved).toMatchObject({
        kind: 'reserved',
        uploadIntentId,
        quarantinePathname: begun.data.serverChosenUploadPathname,
        declaredByteLength: source.byteLength,
      });
      if (reserved.kind !== 'reserved') throw new Error('Expected reserved claim');

      await service.reconcileReservedUpload(reserved);
      await service.reconcileReservedUpload(reserved);

      const claim = await inTransaction((transaction) => service.claimNormalization(
        actor,
        transaction,
        { schemaVersion: 2, data: { uploadIntentId } },
      ));
      expect(claim).toMatchObject({ kind: 'claimed', leaseId });
      if (claim.kind === 'reserved') throw new Error('Unexpected reserved claim');
      await expect(service.completeNormalization(claim)).resolves.toMatchObject({
        data: { uploadIntentId, status: 'ready', mimeType: 'image/webp' },
      });

      expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(false);
      const intent = await database.query<{
        state: string;
        uploaded_byte_length: number | null;
        uploaded_content_type: string | null;
      }>(`
        select state, uploaded_byte_length, uploaded_content_type
        from workshop_image_upload_intents where upload_intent_id = $1
      `, [uploadIntentId], { rowMode: 'object' });
      expect(intent.rows[0]).toMatchObject({
        state: 'ready',
        uploaded_byte_length: source.byteLength,
        uploaded_content_type: 'image/png',
      });
      const permits = await database.query<{ count: bigint }>(`
        select count(*) as count from workshop_image_normalization_permits
      `, [], { rowMode: 'object' });
      expect(Number(permits.rows[0]?.count)).toBe(0);
    });

  it('reclaims a callbackless reserved upload and its raw Blob at the quarantine TTL',
    async () => {
      const source = Buffer.from([137]);
      let currentTime = new Date();
      const ids = [
        uploadIntentId,
        privateObjectId,
        '019b1022-8a8e-7a86-96e8-3d458ac372a2',
        leaseId,
        '019b1022-8a8e-7a86-96e8-3d458ac372a3',
      ][Symbol.iterator]();
      const blob = createMemoryBlobPlatform();
      const service = createWorkshopImageAssetService({
        persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
        blobPlatform: blob.platform,
        uploadCallbackUrl:
          'https://workshop.example/workshop/api/internal/blob/upload-completed',
        runTransaction: inTransaction,
        generateId: () => ids.next().value!,
        now: () => new Date(currentTime),
      });
      const begun = await inTransaction((transaction) => service.beginUpload(
        actor,
        transaction,
        {
          schemaVersion: 2,
          data: {
            draftId,
            clientRequestId,
            declaredByteLength: source.byteLength,
            purpose: 'asset',
          },
        },
      ));
      blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');

      currentTime = new Date(begun.data.expiresAt);
      await expect(service.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
        status: 'completed',
      });

      expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(false);
      const intent = await database.query<{
        state: string;
        raw_deleted_at: Date | null;
        raw_reconciled_at: Date | null;
        reserved_bytes: number;
      }>(`
        select i.state, i.raw_deleted_at, i.raw_reconciled_at,
          u.private_blob_reserved_bytes as reserved_bytes
        from workshop_image_upload_intents i
        join workshop_profile_usage u on u.profile_id = i.owner_profile_id
        where i.upload_intent_id = $1
      `, [uploadIntentId], { rowMode: 'object' });
      expect(intent.rows[0]).toMatchObject({
        state: 'expired',
        raw_deleted_at: currentTime,
        raw_reconciled_at: currentTime,
        reserved_bytes: 0,
      });
    });

  it.each(['reserved', 'uploaded'] as const)(
    'cancels an owner %s upload with two-stage reservation release',
    async (initialState) => {
      const source = Buffer.from([137, 80, 78, 71]);
      let currentTime = new Date('2026-08-13T12:00:00.000Z');
      const ids = [
        uploadIntentId,
        privateObjectId,
        '019b1022-8a8e-7a86-96e8-3d458ac372a3',
        leaseId,
        retryLeaseId,
        '019b1022-8a8e-7a86-96e8-3d458ac37021',
        '019b1022-8a8e-7a86-96e8-3d458ac37022',
        '019b1022-8a8e-7a86-96e8-3d458ac37023',
        '019b1022-8a8e-7a86-96e8-3d458ac37024',
      ][Symbol.iterator]();
      const blob = createMemoryBlobPlatform();
      const service = createWorkshopImageAssetService({
        persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
        blobPlatform: blob.platform,
        uploadCallbackUrl:
          'https://workshop.example/workshop/api/internal/blob/upload-completed',
        runTransaction: inTransaction,
        generateId: () => ids.next().value!,
        now: () => new Date(currentTime),
      });
      const begun = await inTransaction((transaction) => service.beginUpload(
        actor,
        transaction,
        {
          schemaVersion: 2,
          data: {
            draftId,
            clientRequestId,
            declaredByteLength: source.byteLength,
            purpose: 'asset',
          },
        },
      ));
      blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
      if (initialState === 'uploaded') {
        await service.recordUploadCallback({ uploadIntentId });
      }

      const command = { schemaVersion: 1 as const, data: { uploadIntentId } };
      await expect(inTransaction((transaction) => service.cancelUpload(
        otherActor,
        transaction,
        command,
      ))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_NOT_FOUND' });
      const cancelled = await inTransaction((transaction) => service.cancelUpload(
        actor,
        transaction,
        command,
      ));
      expect(cancelled).toEqual({
        schemaVersion: 1,
        data: {
          uploadIntentId,
          status: 'cancellation_requested',
          reservationReleaseAfter: begun.data.expiresAt,
        },
      });
      await expect(inTransaction((transaction) => service.cancelUpload(
        actor,
        transaction,
        command,
      ))).resolves.toEqual(cancelled);

      const afterCancellation = await database.query<{
        state: string;
        intent_reserved_bytes: number;
        private_blob_reserved_bytes: number;
        raw_reconcile_until_at: Date;
      }>(`
        select i.state, i.reserved_bytes as intent_reserved_bytes,
          i.raw_reconcile_until_at,
          u.private_blob_reserved_bytes
        from workshop_image_upload_intents i
        join workshop_profile_usage u on u.profile_id = i.owner_profile_id
        where i.upload_intent_id = $1
      `, [uploadIntentId], { rowMode: 'object' });
      expect(afterCancellation.rows[0]).toMatchObject({
        state: 'expired',
        intent_reserved_bytes: source.byteLength,
        private_blob_reserved_bytes: source.byteLength,
        raw_reconcile_until_at: new Date(cancelled.data.reservationReleaseAfter),
      });
      expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(true);

      currentTime = new Date('2026-08-13T12:12:59.999Z');
      await expect(service.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
        status: 'not_due',
        retryAt: new Date('2026-08-13T12:13:00.000Z'),
      });
      currentTime = new Date('2026-08-13T12:13:00.000Z');
      await expect(service.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
        status: 'retryable',
        retryAt: new Date('2026-08-13T13:13:00.000Z'),
        reason: 'continuation',
      });
      expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(false);
      const duringReconciliation = await database.query<{
        intent_reserved_bytes: number;
        private_blob_reserved_bytes: number;
      }>(`
        select i.reserved_bytes as intent_reserved_bytes,
          u.private_blob_reserved_bytes
        from workshop_image_upload_intents i
        join workshop_profile_usage u on u.profile_id = i.owner_profile_id
        where i.upload_intent_id = $1
      `, [uploadIntentId], { rowMode: 'object' });
      expect(duringReconciliation.rows[0]).toMatchObject({
        intent_reserved_bytes: source.byteLength,
        private_blob_reserved_bytes: source.byteLength,
      });

      currentTime = new Date(cancelled.data.reservationReleaseAfter);
      await expect(service.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
        status: 'completed',
      });
      const afterReconciliation = await database.query<{
        intent_reserved_bytes: number;
        private_blob_reserved_bytes: number;
      }>(`
        select i.reserved_bytes as intent_reserved_bytes,
          u.private_blob_reserved_bytes
        from workshop_image_upload_intents i
        join workshop_profile_usage u on u.profile_id = i.owner_profile_id
        where i.upload_intent_id = $1
      `, [uploadIntentId], { rowMode: 'object' });
      expect(afterReconciliation.rows[0]).toMatchObject({
        intent_reserved_bytes: 0,
        private_blob_reserved_bytes: 0,
      });
    },
  );

  it('finalizes despite best-effort raw delete failure and keeps raw charged through attach', async () => {
    const source = await sharp({
      create: {
        width: 8,
        height: 6,
        channels: 4,
        background: { r: 12, g: 34, b: 56, alpha: 0.75 },
      },
    }).png().toBuffer();
    let currentTime = new Date(Date.now() - 1_000);
    const ids = [
      uploadIntentId,
      privateObjectId,
      '019b1022-8a8e-7a86-96e8-3d458ac3700d',
      '019b1022-8a8e-7a86-96e8-3d458ac3700e',
      '019b1022-8a8e-7a86-96e8-3d458ac3700f',
      '019b1022-8a8e-7a86-96e8-3d458ac37010',
      '019b1022-8a8e-7a86-96e8-3d458ac37011',
      '019b1022-8a8e-7a86-96e8-3d458ac37012',
      '019b1022-8a8e-7a86-96e8-3d458ac37013',
      leaseId,
      '019b1022-8a8e-7a86-96e8-3d458ac37014',
      '019b1022-8a8e-7a86-96e8-3d458ac37016',
      '019b1022-8a8e-7a86-96e8-3d458ac37017',
      '019b1022-8a8e-7a86-96e8-3d458ac37018',
      assetId,
      '019b1022-8a8e-7a86-96e8-3d458ac37018',
      '019b1022-8a8e-7a86-96e8-3d458ac37019',
      '019b1022-8a8e-7a86-96e8-3d458ac3701a',
      replayGeneratedAssetId,
      '019b1022-8a8e-7a86-96e8-3d458ac3701b',
      '019b1022-8a8e-7a86-96e8-3d458ac3701c',
      '019b1022-8a8e-7a86-96e8-3d458ac3701d',
      '019b1022-8a8e-7a86-96e8-3d458ac3701e',
      '019b1022-8a8e-7a86-96e8-3d458ac3701f',
      '019b1022-8a8e-7a86-96e8-3d458ac37020',
      '019b1022-8a8e-7a86-96e8-3d458ac37021',
      '019b1022-8a8e-7a86-96e8-3d458ac37022',
      '019b1022-8a8e-7a86-96e8-3d458ac37023',
      '019b1022-8a8e-7a86-96e8-3d458ac37024',
      '019b1022-8a8e-7a86-96e8-3d458ac37025',
    ][Symbol.iterator]();
    const blob = createMemoryBlobPlatform();
    const persistence = createDrizzleWorkshopImageAssetPersistence(draftUpdates);
    const service = createWorkshopImageAssetService({
      persistence,
      blobPlatform: blob.platform,
      uploadCallbackUrl:
        'https://workshop.example/workshop/api/internal/blob/upload-completed',
      runTransaction: inTransaction,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
    });
    const beginCommand = {
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: source.byteLength,
        purpose: 'asset',
      },
    };

    const begun = await inTransaction((transaction) => service.beginUpload(
      actor,
      transaction,
      beginCommand,
    ));
    expect(begun.data).toMatchObject({
      uploadIntentId,
      maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
      serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
    });
    expect(Date.parse(begun.data.expiresAt) - currentTime.getTime()).toBe(
      5 * 60 * 60 * 1_000,
    );
    const reservationBeforeCallback = await database.query<{ reserved: bigint }>(`
      select private_blob_reserved_bytes as reserved
      from workshop_profile_usage where profile_id = $1
    `, [profileId], { rowMode: 'object' });
    expect(Number(reservationBeforeCallback.rows[0]!.reserved)).toBe(
      source.byteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    );
    await expect(inTransaction((transaction) => service.beginUpload(
      actor,
      transaction,
      beginCommand,
    ))).resolves.toEqual({ ...begun, expiryOutboxId: null });
    await expect(inTransaction((transaction) => service.beginUpload(
      otherActor,
      transaction,
      { ...beginCommand, data: { ...beginCommand.data, clientRequestId: retryLeaseId } },
    ))).rejects.toMatchObject({ code: 'DRAFT_NOT_EDITABLE' });

    const policy = await inTransaction((transaction) => service.authorizeUpload(
      actor,
      transaction,
      { requestedPathname: begun.data.serverChosenUploadPathname, uploadIntentId },
    ));
    expect(policy).toMatchObject({
      maximumSizeInBytes: source.byteLength,
      tokenPayload: uploadIntentId,
      callbackUrl:
        'https://workshop.example/workshop/api/internal/blob/upload-completed',
    });
    blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
    await service.recordUploadCallback({ uploadIntentId });
    const reservationAfterCallback = await database.query<{ reserved: bigint }>(`
      select private_blob_reserved_bytes as reserved
      from workshop_profile_usage where profile_id = $1
    `, [profileId], { rowMode: 'object' });
    expect(Number(reservationAfterCallback.rows[0]!.reserved)).toBe(
      source.byteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    );

    const firstClaim = await inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 2, data: { uploadIntentId } },
    ));
    expect(firstClaim.kind).toBe('claimed');
    if (firstClaim.kind === 'reserved') throw new Error('Unexpected reserved claim');
    blob.failNextDelete();
    await expect(service.completeNormalization(firstClaim)).resolves.toMatchObject({
      data: { uploadIntentId, status: 'ready', mimeType: 'image/webp' },
    });

    const ready = await database.query<{
      state: string;
      reserved: bigint;
      actual: number;
      object_state: string;
      raw_deleted_at: Date | null;
    }>(`
      select i.state, i.raw_deleted_at, u.private_blob_reserved_bytes as reserved,
        u.unpublished_private_blob_bytes as actual, o.state as object_state
      from workshop_image_upload_intents i
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      join workshop_private_image_objects o on o.private_object_id = i.private_object_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' });
    expect(ready.rows[0]).toMatchObject({
      state: 'ready',
      object_state: 'active',
      reserved: source.byteLength,
    });
    expect(Number(ready.rows[0]!.actual)).toBeGreaterThan(0);
    expect(ready.rows[0]!.raw_deleted_at).toBeNull();
    expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(true);

    const headsBeforeReplay = blob.headCallCount();
    await service.recordUploadCallback({ uploadIntentId });
    expect(blob.headCallCount()).toBe(headsBeforeReplay + 1);

    const attachCommand = {
      schemaVersion: 2,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 0,
        operation: { kind: 'create' as const, label: 'Portrait', path: 'assets/portrait.webp' },
      },
    };
    const attachmentTime = currentTime;
    currentTime = new Date(begun.data.expiresAt);
    await expect(inTransaction((transaction) => service.attachImage(
      actor,
      transaction,
      {
        ...attachCommand,
        data: {
          ...attachCommand.data,
          operation: { kind: 'replace', assetId: `asset_${assetId}` },
        },
      },
    ))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });
    currentTime = attachmentTime;
    await expect(inTransaction((transaction) => service.attachImage(
      actor,
      transaction,
      { ...attachCommand, data: { ...attachCommand.data, expectedRevision: 99 } },
    ))).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
    const attached = await inTransaction((transaction) => service.attachImage(
      actor,
      transaction,
      attachCommand,
    ));
    expect(attached.data).toEqual({
      draftId,
      assetId: `asset_${assetId}`,
      revision: 1,
      status: 'attached',
    });
    await expect(inTransaction((transaction) => service.attachImage(
      actor,
      transaction,
      attachCommand,
    ))).resolves.toEqual(attached);
    await expect(inTransaction((transaction) => service.attachImage(
      actor,
      transaction,
      {
        ...attachCommand,
        data: {
          ...attachCommand.data,
          operation: { ...attachCommand.data.operation, label: 'Different' },
        },
      },
    ))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_STATE_CONFLICT' });

    const references = await database.query<{
      reference_count: number;
      attachment_fingerprint: string;
      attached_asset_id: string;
      attached_draft_revision: bigint;
    }>(`
      select o.reference_count, i.attachment_fingerprint, i.attached_asset_id,
        i.attached_draft_revision
      from workshop_image_upload_intents i
      join workshop_private_image_objects o on o.private_object_id = i.private_object_id
      join workshop_draft_private_image_references r
        on r.private_object_id = o.private_object_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' });
    expect(references.rows[0]).toMatchObject({
      reference_count: 1,
      attached_asset_id: assetId,
      attached_draft_revision: 1,
    });
    expect(references.rows[0]!.attachment_fingerprint).toMatch(/^[0-9a-f]{64}$/u);

    const descriptor = await inTransaction((transaction) => service.getPreviewDescriptor(
      actor,
      transaction,
      { schemaVersion: 1, data: { privateObjectId } },
    ));
    expect(descriptor).toMatchObject({
      blobId: `sha256:${descriptor.sha256}`,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
    await expect(service.openPreview(descriptor)).resolves.toMatchObject({
      metadata: { size: Number(ready.rows[0]!.actual) },
    });
    const draftDescriptor = await inTransaction((transaction) => (
      service.getDraftAssetPreviewDescriptor(actor, transaction, {
        schemaVersion: 1,
        data: { draftId, assetId: `asset_${assetId}` },
      })
    ));
    expect(draftDescriptor).toMatchObject({
      store: 'private',
      blobId: descriptor.blobId,
      sha256: descriptor.sha256,
      byteLength: Number(ready.rows[0]!.actual),
    });
    await expect(service.openDraftAssetPreview(draftDescriptor)).resolves.toMatchObject({
      metadata: { size: Number(ready.rows[0]!.actual) },
    });
    await expect(inTransaction((transaction) => (
      service.getDraftAssetPreviewDescriptor(otherActor, transaction, {
        schemaVersion: 1,
        data: { draftId, assetId: `asset_${assetId}` },
      })
    ))).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
    await expect(inTransaction((transaction) => service.getPreviewDescriptor(
      { ...actor, status: 'banned' },
      transaction,
      { schemaVersion: 1, data: { privateObjectId } },
    ))).rejects.toMatchObject({ code: 'PRIVATE_IMAGE_NOT_FOUND' } satisfies Partial<WorkshopImageError>);

    currentTime = new Date(attachmentTime.getTime() + 14 * 60 * 1_000);
    await expect(service.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'retryable',
      retryAt: new Date(currentTime.getTime() + 60 * 60 * 1_000),
      reason: 'continuation',
    });
    let rawLedger = await database.query<{
      state: string;
      reserved_bytes: bigint;
      usage_reserved: bigint;
      raw_deleted_at: Date | null;
      raw_reconciled_at: Date | null;
    }>(`
      select i.state, i.reserved_bytes, i.raw_deleted_at, i.raw_reconciled_at,
        u.private_blob_reserved_bytes as usage_reserved
      from workshop_image_upload_intents i
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' });
    expect(rawLedger.rows[0]).toMatchObject({
      state: 'attached',
      raw_deleted_at: null,
      raw_reconciled_at: null,
    });
    expect(Number(rawLedger.rows[0]!.reserved_bytes)).toBe(source.byteLength);
    expect(Number(rawLedger.rows[0]!.usage_reserved)).toBe(source.byteLength);
    expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(false);

    blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
    await service.recordUploadCallback({ uploadIntentId });
    currentTime = new Date(currentTime.getTime() + 61 * 60 * 1_000);
    const staleCleanupLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37015';
    const staleClaim = await inTransaction((transaction) => (
      persistence.claimExpiredUpload(transaction, {
        environment: 'preview',
        uploadIntentId,
        now: currentTime,
        cleanupLeaseId: staleCleanupLeaseId,
        cleanupLeaseExpiresAt: new Date(currentTime.getTime() + 5 * 60 * 1_000),
        gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37027',
      })
    ));
    expect(staleClaim).toMatchObject({
      status: 'claimed',
      cleanup: {
      uploadIntentId,
      cleanupLeaseId: staleCleanupLeaseId,
      },
    });
    await service.recordUploadCallback({ uploadIntentId });
    await expect(inTransaction((transaction) => persistence.completeExpiredUpload(
      transaction,
      {
        uploadIntentId,
        cleanupLeaseId: staleCleanupLeaseId,
        completedAt: currentTime,
        nextAttemptAt: new Date(currentTime.getTime() + 60 * 60 * 1_000),
      },
    ))).resolves.toBeNull();
    await expect(service.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'retryable',
      retryAt: new Date(currentTime.getTime() + 60 * 60 * 1_000),
      reason: 'continuation',
    });
    expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(false);

    currentTime = new Date(begun.data.expiresAt);
    await expect(service.runExpiryCleanup(uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    rawLedger = await database.query(`
      select i.state, i.reserved_bytes, i.raw_deleted_at, i.raw_reconciled_at,
        u.private_blob_reserved_bytes as usage_reserved
      from workshop_image_upload_intents i
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' });
    expect(rawLedger.rows[0]).toMatchObject({ state: 'attached' });
    expect(Number(rawLedger.rows[0]!.reserved_bytes)).toBe(0);
    expect(Number(rawLedger.rows[0]!.usage_reserved)).toBe(0);
    expect(rawLedger.rows[0]!.raw_deleted_at).not.toBeNull();
    expect(rawLedger.rows[0]!.raw_reconciled_at).not.toBeNull();
    await expect(service.recordUploadCallback({ uploadIntentId })).resolves.toBeUndefined();

    await database.query(`
      delete from workshop_draft_private_image_references
      where draft_id = $1 and asset_id = $2
    `, [draftId, assetId]);
    await database.query(`
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ($1, $2, $3, $4)
    `, [draftId, assetId, privateObjectId, packageRecordId]);
    const reReferenced = await database.query<{
      unpublished_private_blob_bytes: bigint;
      reference_count: number;
      quota_released_at: Date | null;
    }>(`
      select u.unpublished_private_blob_bytes, o.reference_count, o.quota_released_at
      from workshop_private_image_objects o
      join workshop_profile_usage u on u.profile_id = o.owner_profile_id
      where o.private_object_id = $1
    `, [privateObjectId], { rowMode: 'object' });
    expect(reReferenced.rows[0]).toMatchObject({
      unpublished_private_blob_bytes: ready.rows[0]!.actual,
      reference_count: 1,
      quota_released_at: null,
    });

    currentTime = new Date(Date.now() + 6 * 60 * 60 * 1_000);
    await expect(service.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'terminal',
    });
    await database.query(`
      delete from workshop_draft_private_image_references
      where draft_id = $1 and asset_id = $2
    `, [draftId, assetId]);
    const [orphaned] = (await database.query<{ unreferenced_at: Date }>(`
      select unreferenced_at
      from workshop_private_image_objects
      where private_object_id = $1
    `, [privateObjectId], { rowMode: 'object' })).rows;
    if (!orphaned) throw new Error('Expected an unreferenced private image');
    currentTime = new Date(
      orphaned.unreferenced_at.getTime() + 24 * 60 * 60 * 1_000 - 1,
    );
    await expect(service.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'not_due',
      retryAt: new Date(orphaned.unreferenced_at.getTime() + 24 * 60 * 60 * 1_000),
    });
    currentTime = new Date(orphaned.unreferenced_at.getTime() + 24 * 60 * 60 * 1_000);
    await expect(service.runGcCleanup(privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    await expect(database.query<{
      state: string;
      unpublished_private_blob_bytes: bigint;
    }>(`
      select o.state, u.unpublished_private_blob_bytes
      from workshop_private_image_objects o
      join workshop_profile_usage u on u.profile_id = o.owner_profile_id
      where o.private_object_id = $1
    `, [privateObjectId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ state: 'deleted', unpublished_private_blob_bytes: 0 }],
    });
  }, 30_000);

  it('expires an unattached ready image while finalizing raw reconciliation at horizon', async () => {
    const readyUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37301';
    const readyPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37302';
    const readyClientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37303';
    const readyNormalizationLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37304';
    const readyCleanupLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37305';
    const readyExpiryOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37306';
    const readyGcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37307';
    const source = await sharp({
      create: {
        width: 4,
        height: 4,
        channels: 4,
        background: { r: 20, g: 40, b: 60, alpha: 1 },
      },
    }).png().toBuffer();
    let currentTime = new Date(Date.now() - 1_000);
    const ids = [
      readyUploadIntentId,
      readyPrivateObjectId,
      readyExpiryOutboxId,
      readyNormalizationLeaseId,
      readyGcOutboxId,
      readyCleanupLeaseId,
      '019b1022-8a8e-7a86-96e8-3d458ac37308',
    ][Symbol.iterator]();
    const blob = createMemoryBlobPlatform();
    const service = createWorkshopImageAssetService({
      persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
      blobPlatform: blob.platform,
      uploadCallbackUrl:
        'https://workshop.example/workshop/api/internal/blob/upload-completed',
      runTransaction: inTransaction,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
    });
    const begun = await inTransaction((transaction) => service.beginUpload(
      actor,
      transaction,
      {
        schemaVersion: 2,
        data: {
          draftId,
          clientRequestId: readyClientRequestId,
          declaredByteLength: source.byteLength,
          purpose: 'asset',
        },
      },
    ));
    await expect(database.query<{
      outbox_id: string;
      topic: string;
      aggregate_id: string;
      available_at: Date;
    }>(`
      select outbox_id, topic, aggregate_id, available_at
      from workshop_cleanup_outbox where outbox_id = $1
    `, [readyExpiryOutboxId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        outbox_id: readyExpiryOutboxId,
        topic: 'asset_expiry',
        aggregate_id: readyUploadIntentId,
        available_at: new Date(currentTime.getTime() + 13 * 60 * 1_000),
      }],
    });
    blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
    await service.recordUploadCallback({ uploadIntentId: readyUploadIntentId });
    const claim = await inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 2, data: { uploadIntentId: readyUploadIntentId } },
    ));
    if (claim.kind === 'reserved') throw new Error('Unexpected reserved claim');
    await service.completeNormalization(claim);
    await expect(database.query<{
      outbox_id: string;
      topic: string;
      aggregate_id: string;
      available_at: Date;
    }>(`
      select outbox_id, topic, aggregate_id, available_at
      from workshop_cleanup_outbox where outbox_id = $1
    `, [readyGcOutboxId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        outbox_id: readyGcOutboxId,
        topic: 'asset_gc',
        aggregate_id: readyPrivateObjectId,
        available_at: new Date(currentTime.getTime() + 24 * 60 * 60 * 1_000),
      }],
    });

    currentTime = new Date(begun.data.expiresAt);
    await expect(service.runExpiryCleanup(readyUploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    const [expired] = (await database.query<{
      state: string;
      reserved_bytes: bigint;
      raw_deleted_at: Date | null;
      raw_reconciled_at: Date | null;
      object_quota_released_at: Date | null;
      unpublished_private_blob_bytes: bigint;
      private_blob_reserved_bytes: bigint;
    }>(`
      select i.state, i.reserved_bytes, i.raw_deleted_at, i.raw_reconciled_at,
        o.quota_released_at as object_quota_released_at,
        u.unpublished_private_blob_bytes, u.private_blob_reserved_bytes
      from workshop_image_upload_intents i
      join workshop_private_image_objects o on o.private_object_id = i.private_object_id
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [readyUploadIntentId], { rowMode: 'object' })).rows;
    expect(expired).toMatchObject({ state: 'expired' });
    expect(Number(expired!.reserved_bytes)).toBe(0);
    expect(Number(expired!.unpublished_private_blob_bytes)).toBe(0);
    expect(Number(expired!.private_blob_reserved_bytes)).toBe(0);
    expect(expired!.raw_deleted_at).not.toBeNull();
    expect(expired!.raw_reconciled_at).not.toBeNull();
    expect(expired!.object_quota_released_at).not.toBeNull();
  });

  it('retries failed raw cleanup after token quiescence without releasing before horizon', async () => {
    const failedUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
    const failedPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37202';
    const failedClientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37203';
    const normalizationLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37204';
    const firstCleanupLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37205';
    const skippedCleanupLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37206';
    const retryCleanupLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37207';
    const finalCleanupLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37208';
    const expiryOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37209';
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac3720a';
    const ids = [
      failedUploadIntentId,
      failedPrivateObjectId,
      expiryOutboxId,
      normalizationLeaseId,
      gcOutboxId,
      firstCleanupLeaseId,
      '019b1022-8a8e-7a86-96e8-3d458ac3720b',
      skippedCleanupLeaseId,
      '019b1022-8a8e-7a86-96e8-3d458ac3720c',
      retryCleanupLeaseId,
      '019b1022-8a8e-7a86-96e8-3d458ac3720d',
      finalCleanupLeaseId,
      '019b1022-8a8e-7a86-96e8-3d458ac3720e',
    ][Symbol.iterator]();
    let currentTime = new Date(Date.now() - 1_000);
    const blob = createMemoryBlobPlatform();
    const service = createWorkshopImageAssetService({
      persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
      blobPlatform: blob.platform,
      uploadCallbackUrl:
        'https://workshop.example/workshop/api/internal/blob/upload-completed',
      runTransaction: inTransaction,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
      normalizeImage: async () => {
        throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'invalid source');
      },
    });
    const source = Buffer.from([137]);
    const begun = await inTransaction((transaction) => service.beginUpload(
      actor,
      transaction,
      {
        schemaVersion: 2,
        data: {
          draftId,
          clientRequestId: failedClientRequestId,
          declaredByteLength: source.byteLength,
          purpose: 'asset',
        },
      },
    ));
    blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
    await service.recordUploadCallback({ uploadIntentId: failedUploadIntentId });
    const claim = await inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 2, data: { uploadIntentId: failedUploadIntentId } },
    ));
    if (claim.kind === 'reserved') throw new Error('Unexpected reserved claim');
    await expect(service.completeNormalization(claim)).rejects.toMatchObject({
      code: 'SOURCE_DECODE_FAILED',
    });
    const permitsAfterFailure = await database.query<{ count: bigint }>(`
      select count(*) as count from workshop_image_normalization_permits
    `, [], { rowMode: 'object' });
    expect(Number(permitsAfterFailure.rows[0]?.count)).toBe(0);

    currentTime = new Date(currentTime.getTime() + 14 * 60 * 1_000);
    blob.failNextDelete();
    await expect(service.runExpiryCleanup(failedUploadIntentId)).resolves.toEqual({
      status: 'retryable',
      retryAt: new Date(currentTime.getTime() + 60 * 1_000),
      reason: 'provider_failure',
    });
    const failed = await database.query<{
      state: string;
      expires_at: Date;
      cleanup_attempt_count: number;
      cleanup_failure_code: string | null;
      cleanup_next_attempt_at: Date;
      cleanup_lease_id: string | null;
    }>(`
      select state, expires_at, cleanup_attempt_count, cleanup_failure_code,
        cleanup_next_attempt_at, cleanup_lease_id
      from workshop_image_upload_intents
      where upload_intent_id = $1
    `, [failedUploadIntentId], { rowMode: 'object' });
    expect(failed.rows[0]).toMatchObject({
      state: 'failed',
      cleanup_attempt_count: 1,
      cleanup_failure_code: 'BLOB_DELETE_FAILED',
      cleanup_lease_id: null,
    });
    expect(failed.rows[0]!.expires_at.getTime()).toBeGreaterThan(currentTime.getTime());
    expect(failed.rows[0]!.cleanup_next_attempt_at.getTime()).toBe(
      currentTime.getTime() + 60 * 1_000,
    );
    await expect(service.runExpiryCleanup(failedUploadIntentId)).resolves.toEqual({
      status: 'not_due',
      retryAt: failed.rows[0]!.cleanup_next_attempt_at,
    });

    currentTime = new Date(failed.rows[0]!.cleanup_next_attempt_at);
    await expect(service.runExpiryCleanup(failedUploadIntentId)).resolves.toEqual({
      status: 'retryable',
      retryAt: new Date(currentTime.getTime() + 60 * 60 * 1_000),
      reason: 'continuation',
    });
    expect(blob.has(begun.data.serverChosenUploadPathname)).toBe(false);
    const swept = await database.query<{
      reserved_bytes: bigint;
      cleanup_attempt_count: number;
      cleanup_next_attempt_at: Date | null;
      raw_deleted_at: Date | null;
      usage_reserved: bigint;
    }>(`
      select i.reserved_bytes, i.cleanup_attempt_count, i.cleanup_next_attempt_at,
        i.raw_deleted_at, u.private_blob_reserved_bytes as usage_reserved
      from workshop_image_upload_intents i
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [failedUploadIntentId], { rowMode: 'object' });
    expect(swept.rows[0]).toMatchObject({
      cleanup_attempt_count: 2,
      raw_deleted_at: null,
    });
    expect(Number(swept.rows[0]!.reserved_bytes)).toBe(
      source.byteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    );
    expect(Number(swept.rows[0]!.usage_reserved)).toBe(
      source.byteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    );
    expect(swept.rows[0]!.cleanup_next_attempt_at).not.toBeNull();

    currentTime = new Date(failed.rows[0]!.expires_at);
    await expect(service.runExpiryCleanup(failedUploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    await expect(database.query(`
      select i.reserved_bytes, i.raw_deleted_at, i.raw_reconciled_at,
        u.private_blob_reserved_bytes as usage_reserved
      from workshop_image_upload_intents i
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [failedUploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        reserved_bytes: 0,
        raw_deleted_at: expect.any(Date),
        raw_reconciled_at: expect.any(Date),
        usage_reserved: 0,
      }],
    });
  });

  it('fences late canonical writes behind abandoning quiescence and GC', async () => {
    const secondUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37101';
    const secondPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
    const secondClientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
    const nearExpiryLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37104';
    const secondLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37105';
    const cleanupLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37106';
    const abandoningGcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac3710e';
    const earlyGcLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37107';
    const firstGcLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37108';
    const reconcileGcLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37109';
    const finalGcLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac3710a';
    const afterHorizonGcLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac3710b';
    const source = await sharp({
      create: {
        width: 5,
        height: 7,
        channels: 4,
        background: { r: 90, g: 80, b: 70, alpha: 1 },
      },
    }).png().toBuffer();
    let currentTime = new Date(Date.now() - 1_000);
    const ids = [
      secondUploadIntentId,
      secondPrivateObjectId,
      '019b1022-8a8e-7a86-96e8-3d458ac3710d',
      nearExpiryLeaseId,
      secondLeaseId,
      cleanupLeaseId,
      abandoningGcOutboxId,
      '019b1022-8a8e-7a86-96e8-3d458ac3710f',
      earlyGcLeaseId,
      firstGcLeaseId,
      reconcileGcLeaseId,
      finalGcLeaseId,
      afterHorizonGcLeaseId,
    ][Symbol.iterator]();
    const blob = createMemoryBlobPlatform();
    const service = createWorkshopImageAssetService({
      persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
      blobPlatform: blob.platform,
      uploadCallbackUrl:
        'https://workshop.example/workshop/api/internal/blob/upload-completed',
      runTransaction: inTransaction,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
    });
    const begun = await inTransaction((transaction) => service.beginUpload(
      actor,
      transaction,
      {
        schemaVersion: 2,
        data: {
          draftId,
          clientRequestId: secondClientRequestId,
          declaredByteLength: source.byteLength,
          purpose: 'asset',
        },
      },
    ));
    blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
    await service.recordUploadCallback({ uploadIntentId: secondUploadIntentId });

    const expiresAt = new Date(begun.data.expiresAt);
    currentTime = new Date(expiresAt.getTime() - 60 * 1_000);
    await expect(inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 2, data: { uploadIntentId: secondUploadIntentId } },
    ))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });

    currentTime = new Date(expiresAt.getTime() - 3 * 60 * 1_000);
    const claim = await inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 2, data: { uploadIntentId: secondUploadIntentId } },
    ));
    expect(claim).toMatchObject({ kind: 'claimed', leaseId: secondLeaseId });
    if (claim.kind === 'reserved') throw new Error('Unexpected reserved claim');
    await expect(database.query<{ permit_id: string }>(`
      select permit_id from workshop_image_normalization_permits
      where upload_intent_id = $1
    `, [secondUploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ permit_id: secondLeaseId }],
    });
    const pausedPut = blob.pauseNextPut();
    const completion = service.completeNormalization(claim);
    await pausedPut.started;

    currentTime = expiresAt;
    expect(await service.runExpiryCleanup(secondUploadIntentId)).toEqual({
      status: 'completed',
    });
    const abandoning = await database.query<{
      pathname: string;
      object_state: string;
      raw_deleted_at: Date | null;
      reserved: bigint;
      usage_reserved: bigint;
      pending_delete_at: Date;
      gc_outbox_id: string;
      gc_available_at: Date;
    }>(`
      select o.pathname, o.state as object_state, o.pending_delete_at,
        i.raw_deleted_at, i.reserved_bytes as reserved,
        u.private_blob_reserved_bytes as usage_reserved,
        x.outbox_id as gc_outbox_id, x.available_at as gc_available_at
      from workshop_image_upload_intents i
      join workshop_private_image_objects o on o.private_object_id = i.private_object_id
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      join workshop_cleanup_outbox x
        on x.aggregate_id = o.private_object_id and x.topic = 'asset_gc'
      where i.upload_intent_id = $1
    `, [secondUploadIntentId], { rowMode: 'object' });
    expect(abandoning.rows[0]).toMatchObject({
      object_state: 'abandoning',
      reserved: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      usage_reserved: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      gc_outbox_id: abandoningGcOutboxId,
    });
    expect(abandoning.rows[0]!.gc_available_at).toEqual(new Date(
      abandoning.rows[0]!.pending_delete_at.getTime() + 3 * 60 * 1_000,
    ));
    expect(abandoning.rows[0]!.raw_deleted_at).not.toBeNull();
    expect(blob.has(abandoning.rows[0]!.pathname)).toBe(false);
    const permitsAfterExpiry = await database.query<{
      count: number | bigint | string;
    }>(`
      select count(*) as count from workshop_image_normalization_permits
      where upload_intent_id = $1
    `, [secondUploadIntentId], { rowMode: 'object' });
    expect(Number(permitsAfterExpiry.rows[0]?.count)).toBe(0);

    pausedPut.release();
    await expect(completion).rejects.toMatchObject({
      code: 'UPLOAD_INTENT_STATE_CONFLICT',
    });
    expect(blob.has(abandoning.rows[0]!.pathname)).toBe(true);

    const abandoningAt = new Date(abandoning.rows[0]!.pending_delete_at);
    currentTime = new Date(abandoningAt.getTime() + 3 * 60 * 1_000 - 1);
    await expect(service.runGcCleanup(secondPrivateObjectId)).resolves.toEqual({
      status: 'not_due',
      retryAt: new Date(abandoningAt.getTime() + 3 * 60 * 1_000),
    });
    expect(blob.has(abandoning.rows[0]!.pathname)).toBe(true);

    const reconciliationHorizon = new Date(
      abandoningAt.getTime() + 30 * 60 * 1_000,
    );
    currentTime = new Date(reconciliationHorizon.getTime() - 60 * 1_000);
    await database.query(`
      update workshop_private_image_objects
      set delete_attempt_count = 10, delete_next_attempt_at = $2, updated_at = $2
      where private_object_id = $1
    `, [secondPrivateObjectId, currentTime]);
    blob.failNextDelete();
    await expect(service.runGcCleanup(secondPrivateObjectId)).resolves.toEqual({
      status: 'retryable',
      retryAt: reconciliationHorizon,
      reason: 'provider_failure',
    });
    const [failedNearHorizon] = (await database.query<{
      state: string;
      delete_attempt_count: number;
      delete_next_attempt_at: Date;
      delete_lease_id: string | null;
    }>(`
      select state, delete_attempt_count, delete_next_attempt_at, delete_lease_id
      from workshop_private_image_objects
      where private_object_id = $1
    `, [secondPrivateObjectId], { rowMode: 'object' })).rows;
    expect(failedNearHorizon).toMatchObject({
      state: 'abandoning',
      delete_attempt_count: 11,
      delete_lease_id: null,
    });
    expect(failedNearHorizon!.delete_next_attempt_at).toEqual(reconciliationHorizon);

    currentTime = new Date(reconciliationHorizon.getTime() + 1);
    blob.failNextDelete();
    await expect(service.runGcCleanup(secondPrivateObjectId)).resolves.toEqual({
      status: 'retryable',
      retryAt: reconciliationHorizon,
      reason: 'provider_failure',
    });
    const [failedAfterHorizon] = (await database.query<{
      delete_attempt_count: number;
      delete_next_attempt_at: Date;
    }>(`
      select delete_attempt_count, delete_next_attempt_at
      from workshop_private_image_objects
      where private_object_id = $1
    `, [secondPrivateObjectId], { rowMode: 'object' })).rows;
    expect(failedAfterHorizon!.delete_attempt_count).toBe(12);
    expect(failedAfterHorizon!.delete_next_attempt_at).toEqual(reconciliationHorizon);

    await expect(service.runGcCleanup(secondPrivateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    const [reconciled] = (await database.query<{
      state: string;
      reconciled_at: Date | null;
      delete_next_attempt_at: Date | null;
      delete_attempt_count: number;
      reserved_bytes: bigint;
      private_blob_reserved_bytes: bigint;
    }>(`
      select o.state, o.reconciled_at, o.delete_next_attempt_at, o.delete_attempt_count,
        i.reserved_bytes, u.private_blob_reserved_bytes
      from workshop_private_image_objects o
      join workshop_image_upload_intents i
        on i.upload_intent_id = o.source_upload_intent_id
      join workshop_profile_usage u on u.profile_id = o.owner_profile_id
      where o.private_object_id = $1
    `, [secondPrivateObjectId], { rowMode: 'object' })).rows;
    expect(reconciled).toMatchObject({
      state: 'abandoned',
      delete_next_attempt_at: null,
      delete_attempt_count: 13,
      reserved_bytes: 0,
      private_blob_reserved_bytes: 0,
    });
    expect(reconciled!.reconciled_at).not.toBeNull();
    await expect(service.runGcCleanup(secondPrivateObjectId)).resolves.toEqual({
      status: 'terminal',
    });
  }, 30_000);

  it('keeps purpose immutable while creating, replacing, and removing the reserved cover',
    async () => {
      const source = await sharp({
        create: {
          width: 16,
          height: 9,
          channels: 4,
          background: { r: 28, g: 56, b: 84, alpha: 1 },
        },
      }).png().toBuffer();
      const firstUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37501';
      const firstPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37502';
      const generatedCoverAssetId = '019b1022-8a8e-7a86-96e8-3d458ac37505';
      const secondUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37506';
      const thirdUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37509';
      const thirdPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac3750a';
      const firstGcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac3750c';
      const replacementGcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37515';
      const generatedIds = [
        firstUploadIntentId,
        firstPrivateObjectId,
        '019b1022-8a8e-7a86-96e8-3d458ac37503',
        '019b1022-8a8e-7a86-96e8-3d458ac37504',
        firstGcOutboxId,
        '019b1022-8a8e-7a86-96e8-3d458ac3750d',
        '019b1022-8a8e-7a86-96e8-3d458ac3750e',
        generatedCoverAssetId,
        '019b1022-8a8e-7a86-96e8-3d458ac3750f',
        secondUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac37507',
        '019b1022-8a8e-7a86-96e8-3d458ac37508',
        '019b1022-8a8e-7a86-96e8-3d458ac37510',
        '019b1022-8a8e-7a86-96e8-3d458ac37511',
        '019b1022-8a8e-7a86-96e8-3d458ac37512',
        thirdUploadIntentId,
        thirdPrivateObjectId,
        '019b1022-8a8e-7a86-96e8-3d458ac3750b',
        '019b1022-8a8e-7a86-96e8-3d458ac37513',
        '019b1022-8a8e-7a86-96e8-3d458ac37514',
        replacementGcOutboxId,
      ][Symbol.iterator]();
      const clientRequestIds = [
        '019b1022-8a8e-7a86-96e8-3d458ac37601',
        '019b1022-8a8e-7a86-96e8-3d458ac37602',
        '019b1022-8a8e-7a86-96e8-3d458ac37603',
      ][Symbol.iterator]();
      const blob = createMemoryBlobPlatform();
      const service = createWorkshopImageAssetService({
        persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
        blobPlatform: blob.platform,
        uploadCallbackUrl:
          'https://workshop.example/workshop/api/internal/blob/upload-completed',
        runTransaction: inTransaction,
        generateId: () => {
          const generated = generatedIds.next().value;
          if (!generated) throw new Error('Exhausted cover fixture IDs');
          return generated;
        },
      });

      async function prepareReady(purpose: 'asset' | 'cover') {
        const clientRequestId = clientRequestIds.next().value;
        if (!clientRequestId) throw new Error('Exhausted cover client request IDs');
        const begun = await inTransaction((transaction) => service.beginUpload(
          actor,
          transaction,
          {
            schemaVersion: 2,
            data: {
              draftId,
              clientRequestId,
              declaredByteLength: source.byteLength,
              purpose,
            },
          },
        ));
        blob.seed(begun.data.serverChosenUploadPathname, source, 'image/png');
        await service.recordUploadCallback({
          uploadIntentId: begun.data.uploadIntentId,
        });
        const claimed = await inTransaction((transaction) => (
          service.claimNormalization(actor, transaction, {
            schemaVersion: 2,
            data: { uploadIntentId: begun.data.uploadIntentId },
          })
        ));
        if (claimed.kind === 'reserved') throw new Error('Unexpected reserved claim');
        await expect(service.completeNormalization(claimed)).resolves.toMatchObject({
          data: {
            status: 'ready',
            blurDataURL: expect.stringMatching(/^data:image\/webp;base64,/u),
          },
        });
        return begun.data.uploadIntentId;
      }

      const firstCoverUpload = await prepareReady('cover');
      expect(firstCoverUpload).toBe(firstUploadIntentId);
      await database.query(
        'delete from workshop_cleanup_outbox where outbox_id = $1',
        [firstGcOutboxId],
      );
      await expect(database.query(`
        update workshop_image_upload_intents set purpose = 'asset'
        where upload_intent_id = $1
      `, [firstCoverUpload])).rejects.toThrow(
        'Workshop image upload intent purpose is immutable',
      );
      await expect(database.query<{
        purpose: string;
        normalizer_version: string;
        blur_data_url: string;
      }>(`
        select i.purpose, o.normalizer_version, o.blur_data_url
        from workshop_image_upload_intents i
        join workshop_private_image_objects o
          on o.private_object_id = i.private_object_id
        where i.upload_intent_id = $1
      `, [firstCoverUpload], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          purpose: 'cover',
          normalizer_version: WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION,
          blur_data_url: expect.stringMatching(/^data:image\/webp;base64,/u),
        }],
      });

      await expect(inTransaction((transaction) => service.attachImage(
        actor,
        transaction,
        {
          schemaVersion: 2,
          data: {
            draftId,
            uploadIntentId: firstCoverUpload,
            expectedRevision: 0,
            operation: {
              kind: 'create',
              label: 'Wrong target',
              path: 'assets/ordinary.webp',
            },
          },
        },
      ))).rejects.toMatchObject({ code: 'UPLOAD_PURPOSE_MISMATCH' });
      const created = await inTransaction((transaction) => service.attachImage(
        actor,
        transaction,
        {
          schemaVersion: 2,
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
        assetId: `asset_${generatedCoverAssetId}`,
        revision: 1,
      });

      const ordinaryUpload = await prepareReady('asset');
      expect(ordinaryUpload).toBe(secondUploadIntentId);
      await expect(inTransaction((transaction) => service.attachImage(
        actor,
        transaction,
        {
          schemaVersion: 2,
          data: {
            draftId,
            uploadIntentId: ordinaryUpload,
            expectedRevision: 1,
            operation: { kind: 'replace', assetId: created.data.assetId },
          },
        },
      ))).rejects.toMatchObject({ code: 'UPLOAD_PURPOSE_MISMATCH' });

      const replacementUpload = await prepareReady('cover');
      expect(replacementUpload).toBe(thirdUploadIntentId);
      const replaced = await inTransaction((transaction) => service.attachImage(
        actor,
        transaction,
        {
          schemaVersion: 2,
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
      expect(replaced.gcOutboxId).toBe(replacementGcOutboxId);
      const [replacedObject] = (await database.query<{
        reference_count: number;
        unreferenced_at: Date;
        outbox_id: string;
        available_at: Date;
      }>(`
        select o.reference_count, o.unreferenced_at, x.outbox_id, x.available_at
        from workshop_private_image_objects o
        join workshop_cleanup_outbox x on x.aggregate_id = o.private_object_id
        where o.private_object_id = $1 and x.topic = 'asset_gc'
      `, [firstPrivateObjectId], { rowMode: 'object' })).rows;
      expect(replacedObject).toMatchObject({
        reference_count: 0,
        outbox_id: replacementGcOutboxId,
        available_at: new Date(
          replacedObject!.unreferenced_at.getTime() + 24 * 60 * 60 * 1_000,
        ),
      });
      await expect(database.query<{
        private_object_id: string;
      }>(`
        select private_object_id
        from workshop_draft_private_image_references
        where draft_id = $1 and asset_id = $2
      `, [draftId, generatedCoverAssetId], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{ private_object_id: thirdPrivateObjectId }],
      });

      const authoring = createWorkshopAuthoringService(
        createDrizzleAuthoringPersistence(),
      );
      const references = {
        sourcePath: WORKSHOP_COVER_ASSET_PATH,
        readme: '',
        styles: {},
      };
      await expect(inTransaction((transaction) => authoring.deleteAsset(
        actor,
        transaction,
        {
          schemaVersion: 1,
          data: {
            draftId,
            assetId: created.data.assetId,
            expectedRevision: 2,
          },
        },
        references,
      ))).rejects.toMatchObject({ code: 'ASSET_PATH_CONFLICT' });
      await expect(inTransaction((transaction) => authoring.deleteCover(
        actor,
        transaction,
        {
          schemaVersion: 1,
          data: {
            draftId,
            assetId: created.data.assetId,
            expectedRevision: 2,
          },
        },
        references,
      ))).resolves.toMatchObject({
        response: {
          assetId: created.data.assetId,
          revision: 3,
        },
        cleanupOutboxIds: [],
      });
      const loaded = await inTransaction((transaction) => authoring.getDraft(
        actor,
        transaction,
        { schemaVersion: 1, data: { draftId } },
      ));
      expect(loaded.draft.assets).not.toHaveProperty(created.data.assetId);
      await expect(database.query<{
        private_object_id: string;
        reference_count: number;
      }>(`
        select private_object_id, reference_count
        from workshop_private_image_objects
        where private_object_id in ($1, $2)
        order by private_object_id
      `, [firstPrivateObjectId, thirdPrivateObjectId], {
        rowMode: 'object',
      })).resolves.toMatchObject({
        rows: [
          { private_object_id: firstPrivateObjectId, reference_count: 0 },
          { private_object_id: thirdPrivateObjectId, reference_count: 0 },
        ],
      });
    }, 30_000);
});
