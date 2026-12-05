import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import sharp from 'sharp';

import { createMemoryBlobPlatform } from '@daoyuan/assets/testing/memory-blob-platform';

import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { applyDraftUpdate } from '@daoyuan/editor/authoring/server/drizzle-draft-write';
import { createWorkshopPackageDraft } from '@daoyuan/editor/authoring/server/package-create';
import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  type AttachNormalizedImageCommandV1,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopBlobPlatformPort } from '@daoyuan/blob/workshop';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
} from '@daoyuan/database/testing/workshop/pglite';
import { asServerOwnedPathname, buildPrivateImageBlobPathname } from '@daoyuan/blob/workshop';
import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@daoyuan/editor/authoring/server/drizzle-image-preview-persistence';

import {
  createDrizzleWorkshopImageAttachmentPersistence,
} from '@daoyuan/assets/server/drizzle-attachment-persistence';
import {
  createDrizzleWorkshopImageNormalizationPersistence,
} from '@daoyuan/assets/server/drizzle-normalization-persistence';
import {
  createDrizzleWorkshopImageUploadPersistence,
} from '@daoyuan/assets/server/drizzle-upload-persistence';
import { normalizeWorkshopImage } from '@daoyuan/assets/server/image-normalizer';
import { createWorkshopImageNormalizationOperations } from '@daoyuan/assets/server/normalization-operations';
import { unwrapImagePersistenceResult } from '@daoyuan/assets/server/operation-primitives';
import { createWorkshopImageUploadOperations } from '@daoyuan/assets/server/upload-operations';

const draftUpdates = Object.freeze({ apply: applyDraftUpdate });

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37001';
const adminProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37021';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37003';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37004';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37005';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37006';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37007';
const assetId = '019b1022-8a8e-7a86-96e8-3d458ac3700a';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac3700c';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const adminPublisherId = `pub_v1_${'f'.repeat(32)}`;
const actor: WorkshopActor = {
  profileId,
  publisherId,
  status: 'active',
  roles: [],
};
const adminActor: WorkshopActor = {
  profileId: adminProfileId,
  publisherId: adminPublisherId,
  status: 'active',
  roles: ['admin'],
};

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values (
      '${profileId}', 'dsk_v1_${'c'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
    ), (
      '${adminProfileId}', 'dsk_v1_${'f'.repeat(64)}', '${adminPublisherId}', 'admin', 'Admin'
    );
    insert into workshop_profile_usage (profile_id) values ('${profileId}'), ('${adminProfileId}');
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

type AssetTestOperationsOptions = Readonly<{
  blobPlatform: WorkshopBlobPlatformPort;
  generateId: () => string;
  actor?: WorkshopActor;
  now?: () => Date;
}>;

type ImageSourceBytes = Readonly<{
  bytes: Uint8Array;
  mediaType: WorkshopSourceImageMediaType;
}>;
type NormalizeCommand = Readonly<{ schemaVersion: 1; data: { uploadIntentId: string } }>;

function createAssetTestOperations(options: AssetTestOperationsOptions) {
  const now = options.now ?? (() => new Date());
  const operationActor = options.actor ?? actor;
  const requestFor = () => new Request('https://workshop.example/workshop/api/assets/test');
  const requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
    readActor: async () => operationActor,
    async withExistingActor(_request, callback) {
      const result = await inTransaction(transaction => callback(operationActor, transaction));
      return { actor: operationActor, created: false, lookupKeyRotated: false, result };
    },
    async withMutationActor(_request, mutation) {
      const decision = await inTransaction(transaction => mutation(operationActor, transaction));
      if (decision.status === 'rollback') throw decision.error;
      return { actor: operationActor, created: false, lookupKeyRotated: false, result: decision.value };
    },
  };
  const uploadPersistence = createDrizzleWorkshopImageUploadPersistence(drizzleDraftAdmission);
  const normalizationPersistence = createDrizzleWorkshopImageNormalizationPersistence(drizzleDraftAdmission);
  const attachmentPersistence = createDrizzleWorkshopImageAttachmentPersistence(drizzleDraftAdmission, draftUpdates);
  const shared = {
    environment: 'preview' as const,
    generateId: options.generateId,
    now,
    deferCleanupOutbox: () => undefined,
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
    normalizeImage: normalizeWorkshopImage,
  });
  return Object.freeze({
    beginUpload(command: unknown) {
      return upload.beginUpload(requestFor(), command);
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
      command: NormalizeCommand,
      source: ImageSourceBytes,
    ) {
      return normalization.normalizeUpload(
        requestFor(),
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
  });
}

// These cases compose real Editor draft mutations with Assets persistence.
describe('Editor and Assets attachment transactions', () => {
  it('lets an admin replace an author image while charging and auditing the package owner and actor', async () => {
    let generatedId = 0x7162;
    const generateId = () => `019b1022-8a8e-7a86-96e8-3d458ac3${(generatedId++).toString(16).padStart(4, '0')}`;
    const now = () => new Date();
    const blob = createMemoryBlobPlatform();
    const author = createAssetTestOperations({ blobPlatform: blob.platform, generateId, now });
    const admin = createAssetTestOperations({ blobPlatform: blob.platform, generateId, now, actor: adminActor });
    const source = async (color: string) => new Uint8Array(await sharp({
      create: { width: 4, height: 4, channels: 3, background: color },
    }).png().toBuffer());
    const prepareReady = async (service: ReturnType<typeof createAssetTestOperations>, bytes: Uint8Array) => {
      const begun = await service.beginUpload({
        schemaVersion: 1,
        data: { draftId, clientRequestId: generateId(), declaredByteLength: bytes.byteLength, declaredMediaType: 'image/png' },
      });
      const normalized = await service.normalizeUpload(
        { schemaVersion: 1, data: { uploadIntentId: begun.data.uploadIntentId } },
        { bytes, mediaType: 'image/png' },
      );
      return normalized.data;
    };

    const originalUpload = await prepareReady(author, await source('#204010'));
    const created = await inTransaction(transaction => author.attachImage(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId, uploadIntentId: originalUpload.uploadIntentId, expectedRevision: 0,
        operation: { kind: 'create', label: 'Cover', path: WORKSHOP_DYMOD_COVER_ASSET_PATH },
      },
    }));
    const replacementUpload = await prepareReady(admin, await source('#801020'));
    const command: AttachNormalizedImageCommandV1 = {
      schemaVersion: 1,
      data: {
        draftId, uploadIntentId: replacementUpload.uploadIntentId, expectedRevision: 1,
        operation: { kind: 'replace', assetId: created.data.assetId },
      },
    };
    const replaced = await inTransaction(transaction => admin.attachImage(adminActor, transaction, command));
    expect(replaced.data).toMatchObject({ assetId: created.data.assetId, revision: 2, status: 'attached' });
    const replay = await inTransaction(transaction => admin.attachImage(adminActor, transaction, command));
    expect(replay.data).toEqual(replaced.data);
    expect(replay.gcOutboxId).toBeNull();

    const [result] = (await database.query<{
      owner_id: string; owner_bytes: number; admin_bytes: number;
      created_by_profile_id: string; updated_by_profile_id: string;
    }>(`
      select replacement.owner_profile_id as owner_id,
        owner_usage.unpublished_private_blob_bytes as owner_bytes,
        admin_usage.unpublished_private_blob_bytes as admin_bytes,
        draft.created_by_profile_id, draft.updated_by_profile_id
      from workshop_image_upload_intents replacement
      join workshop_profile_usage owner_usage on owner_usage.profile_id = replacement.owner_profile_id
      join workshop_profile_usage admin_usage on admin_usage.profile_id = $1
      join workshop_authoring_drafts draft on draft.draft_id = replacement.draft_id
      where replacement.upload_intent_id = $2
    `, [adminProfileId, replacementUpload.uploadIntentId], { rowMode: 'object' })).rows;
    expect(result).toMatchObject({
      owner_id: profileId,
      owner_bytes: originalUpload.byteLength + replacementUpload.byteLength,
      admin_bytes: 0,
      created_by_profile_id: profileId,
      updated_by_profile_id: adminProfileId,
    });
    await expect(database.query(`
      select count(*)::int as refs from workshop_draft_private_image_references
      where draft_id = $1 and asset_id = $2 and private_object_id = (
        select private_object_id from workshop_image_upload_intents where upload_intent_id = $3
      )
    `, [draftId, created.data.assetId.slice('asset_'.length), replacementUpload.uploadIntentId], { rowMode: 'object' }))
      .resolves.toMatchObject({ rows: [{ refs: 1 }] });
    await expect(database.query(`
      select o.reference_count from workshop_private_image_objects o
      where o.source_upload_intent_id in ($1, $2) order by o.source_upload_intent_id
    `, [originalUpload.uploadIntentId, replacementUpload.uploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ reference_count: 0 }, { reference_count: 1 }],
    });
  }, 30_000);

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
    const begun = await service.beginUpload({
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
        const begun = await service.beginUpload({
          schemaVersion: 1,
          data: {
            draftId,
            clientRequestId,
            declaredByteLength: source.byteLength,
            declaredMediaType: 'image/png',
          },
        });
        await expect(service.normalizeUpload(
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
          normalizer_version: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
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
              path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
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

/** Uploads, normalizes and attaches one image, which writes the Draft's assets slice. */
async function attachDraftImage() {
  const source = new Uint8Array(await sharp({
    create: { width: 8, height: 6, channels: 3, background: '#204010' },
  }).png().toBuffer());
  let generatedId = 0x7701;
  const generateId = () => `019b1022-8a8e-7a86-96e8-3d458ac3${(generatedId++).toString(16).padStart(4, '0')}`;
  const blob = createMemoryBlobPlatform();
  const service = createAssetTestOperations({ blobPlatform: blob.platform, generateId });
  const begun = await service.beginUpload({
    schemaVersion: 1,
    data: { draftId, clientRequestId, declaredByteLength: source.byteLength, declaredMediaType: 'image/png' },
  });
  await service.normalizeUpload(
    { schemaVersion: 1, data: { uploadIntentId: begun.data.uploadIntentId } },
    { bytes: source, mediaType: 'image/png' },
  );
  const attached = await inTransaction((transaction) => service.attachImage(actor, transaction, {
    schemaVersion: 1,
    data: {
      draftId,
      uploadIntentId: begun.data.uploadIntentId,
      expectedRevision: 0,
      operation: { kind: 'create', label: 'Cover', path: 'assets/cover.webp' },
    },
  }));
  const [pathname] = blob.pathnames();
  const stored = pathname ? await blob.platform.privateStore.get(asServerOwnedPathname(pathname)) : null;
  if (!stored) throw new TypeError('Expected the normalized image bytes');
  const bytes = new Uint8Array(await new Response(stored.stream).arrayBuffer());
  return Object.freeze({ assetId: attached.data.assetId, bytes });
}

const frozenDraftNormalization = createDrizzleWorkshopImageNormalizationPersistence(drizzleDraftAdmission);

/**
 * Claims a normalization, planning its object when asked, and then freezes
 * the Draft at a known time, as a Submission would.
 */
async function claimNormalizationBeforeFreeze(planned: boolean) {
  let generatedId = 0x7400;
  const generateId = () => `019b1022-8a8e-7a86-96e8-3d458ac3${(generatedId++).toString(16).padStart(4, '0')}`;
  const startedAt = new Date();
  const frozenAt = new Date(startedAt.getTime() - 1_000);
  const service = createAssetTestOperations({
    blobPlatform: createMemoryBlobPlatform().platform,
    generateId,
    now: () => new Date(startedAt),
  });
  const bytes = await sharp({
    create: { width: 2, height: 2, channels: 3, background: '#204010' },
  }).png().toBuffer();
  const begun = await service.beginUpload({
    schemaVersion: 1,
    data: { draftId, clientRequestId: generateId(), declaredByteLength: bytes.byteLength, declaredMediaType: 'image/png' },
  });
  const claim = await inTransaction((transaction) => frozenDraftNormalization.claimNormalization(transaction, {
    actor,
    environment: 'preview',
    uploadIntentId: begun.data.uploadIntentId,
    claimedAt: startedAt,
    receivedByteLength: bytes.byteLength,
    receivedMediaType: 'image/png',
  })).then(unwrapImagePersistenceResult);
  const normalized = await normalizeWorkshopImage({ bytes, declaredMediaType: 'image/png' });
  const pathname = buildPrivateImageBlobPathname({
    packageRecordId,
    draftId,
    privateObjectId: claim.privateObjectId,
    sha256: normalized.metadata.sha256,
  });
  if (planned) {
    await inTransaction((transaction) => frozenDraftNormalization.planNormalizedImage(transaction, {
      claim,
      pathname,
      metadata: normalized.metadata,
      plannedAt: startedAt,
    })).then(unwrapImagePersistenceResult);
  }
  await database.query(
    'update workshop_authoring_drafts set frozen_at = $2 where draft_id = $1',
    [draftId, frozenAt],
  );
  return Object.freeze({ claim, pathname, metadata: normalized.metadata, startedAt, frozenAt, generateId });
}

async function readSettlement(uploadIntentId: string) {
  const { rows } = await database.query<{ state: string; frozen_at: Date | null }>(`
    select intent.state, draft.frozen_at
    from workshop_image_upload_intents intent
    join workshop_authoring_drafts draft on draft.draft_id = $2
    where intent.upload_intent_id = $1
  `, [uploadIntentId, draftId], { rowMode: 'object' });
  return rows[0];
}

// These cases bind Editor's Draft admission, whose locks decide what a frozen Draft admits.
describe('Image normalization once the Draft freezes', () => {
  it.each([
    { phase: 'before its plan', planned: false },
    { phase: 'after its plan', planned: true },
  ])('settles a failure $phase and leaves the Draft frozen', async ({ planned }) => {
    const { claim, startedAt, frozenAt, generateId } = await claimNormalizationBeforeFreeze(planned);
    const gcOutboxId = generateId();

    await expect(inTransaction((transaction) => frozenDraftNormalization.failNormalization(transaction, {
      claim,
      failureCode: 'NORMALIZATION_FAILED',
      failedAt: new Date(startedAt.getTime() + 1_000),
      gcOutboxId,
    }))).resolves.toEqual({ ok: true, value: { gcOutboxId: planned ? gcOutboxId : null } });
    await expect(readSettlement(claim.uploadIntentId)).resolves.toEqual({ state: 'failed', frozen_at: frozenAt });
  });

  it.each([
    {
      stage: 'plan',
      planned: false,
      attempt: (frozen: Awaited<ReturnType<typeof claimNormalizationBeforeFreeze>>) => inTransaction(
        (transaction) => frozenDraftNormalization.planNormalizedImage(transaction, {
          claim: frozen.claim,
          pathname: frozen.pathname,
          metadata: frozen.metadata,
          plannedAt: frozen.startedAt,
        }),
      ),
    },
    {
      stage: 'finalize',
      planned: true,
      attempt: (frozen: Awaited<ReturnType<typeof claimNormalizationBeforeFreeze>>) => inTransaction(
        (transaction) => frozenDraftNormalization.finalizeNormalization(transaction, {
          claim: frozen.claim,
          pathname: frozen.pathname,
          metadata: frozen.metadata,
          blobUrl: `https://private-blob.example/${frozen.pathname}`,
          etag: 'normalized-etag',
          completedAt: frozen.startedAt,
        }),
      ),
    },
  ])('refuses to $stage a claimed upload', async ({ planned, attempt }) => {
    const frozen = await claimNormalizationBeforeFreeze(planned);

    await expect(attempt(frozen)).resolves.toEqual({ ok: false, code: 'UPLOAD_INTENT_STATE_CONFLICT' });
    await expect(readSettlement(frozen.claim.uploadIntentId)).resolves.toEqual({
      state: 'processing',
      frozen_at: frozen.frozenAt,
    });
  });
});

function readDraftAssetPreview(assetId: string) {
  return inTransaction((transaction) => (
    createDrizzleWorkshopImagePreviewPersistence().getDraftAssetPreviewDescriptor(
      transaction,
      { actor, environment: 'preview', draftId, assetId },
    )
  ));
}

describe('Draft image previews', () => {
  it('previews an attached image from its Draft\'s assets slice alone', async () => {
    const image = await attachDraftImage();
    // The base hash is left stale: a preview reads no other Draft section.
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_authoring_drafts
      set content_envelope = jsonb_set(content_envelope, '{data,readme}', '42'::jsonb)
      where draft_id = $1
    `, [draftId]));

    await expect(readDraftAssetPreview(image.assetId)).resolves.toMatchObject({
      ok: true,
      value: {
        store: 'private',
        sha256: createHash('sha256').update(image.bytes).digest('hex'),
      },
    });
  }, 30_000);

  it('rejects a Draft image preview whose assets slice fails its hash', async () => {
    const image = await attachDraftImage();
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_authoring_draft_slices
      set value_envelope = jsonb_set(
        value_envelope, array['data', 'value', $2::text, 'label'], '"Tampered"'::jsonb
      ) where draft_id = $1 and kind = 'assets'
    `, [draftId, image.assetId]));

    await expect(readDraftAssetPreview(image.assetId))
      .rejects.toMatchObject({ code: 'SLICE_CONTENT_HASH_MISMATCH' });
  }, 30_000);
});
