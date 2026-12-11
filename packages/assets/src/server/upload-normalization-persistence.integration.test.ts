import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { createMemoryBlobPlatform } from '../../testing/memory-blob-platform';
import { createMemoryDraftPort } from '../../testing/memory-draft-port';
import sharp from 'sharp';

import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  isAuthenticWorkshopImageError,
  type BeginImageUploadCommandV1,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopProfileUsage,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import { authoringDraftCodec } from '@daoyuan/domain/mod-content/draft';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { isExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  buildPrivateEntryContentBlobPathname,
  buildPrivateImageBlobPathname,
  type WorkshopBlobPlatformPort,
} from '@daoyuan/blob/workshop';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  createDrizzleWorkshopImageNormalizationPersistence,
} from './drizzle-normalization-persistence';
import {
  createDrizzleWorkshopImageMaintenancePersistence,
} from './drizzle-maintenance-persistence';
import {
  createDrizzleWorkshopImageUploadPersistence,
} from './drizzle-upload-persistence';
import { createDrizzleWorkshopImageAttachmentPersistence } from './drizzle-attachment-persistence';
import {
  lockAttachableEntryContents,
  markEntryContentsAttached,
  readEntryContentAttachmentReplay,
} from './drizzle-entry-content-attachment';
import { createDrizzleWorkshopEntryContentPersistence } from './drizzle-entry-content-persistence';
import { normalizeWorkshopImage } from './image-normalizer';
import { createWorkshopImageNormalizationOperations } from './normalization-operations';
import { unwrapImagePersistenceResult } from './operation-primitives';
import { createWorkshopImageUploadOperations } from './upload-operations';

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37001';
const otherProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37002';
const thirdProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37020';
const adminProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37021';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37003';
const otherPackageId = '019b1022-8a8e-7a86-96e8-3d458ac37138';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37004';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37005';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37006';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37007';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac3700c';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'b'.repeat(32)}`;
const thirdPublisherId = `pub_v1_${'e'.repeat(32)}`;
const adminPublisherId = `pub_v1_${'f'.repeat(32)}`;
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
const adminActor: WorkshopActor = {
  profileId: adminProfileId,
  publisherId: adminPublisherId,
  status: 'active',
  roles: ['admin'],
};

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];
let drafts: ReturnType<typeof createMemoryDraftPort>;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  drafts = createMemoryDraftPort();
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
      ),
      (
        '${adminProfileId}', 'dsk_v1_${'f'.repeat(64)}', '${adminPublisherId}',
        'admin', 'Admin'
      );
    insert into workshop_profile_usage (profile_id) values
      ('${profileId}'), ('${otherProfileId}'), ('${thirdProfileId}'), ('${adminProfileId}');
  `);
  await seedUploadDraft({ actor, packageRecordId, workItemId, draftId, displayName: 'Snow', slug: 'snow' });
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((db) => db.transaction(operation));
}

async function seedReservedIntent(resourceKind: 'image' | 'regex_entry', intentPackageId: string | null) {
  const now = new Date();
  const reservedBytes = resourceKind === 'image' ? 1 + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES : 1;
  await inTransaction(async transaction => {
    if (intentPackageId === otherPackageId) {
      await transaction.insert(workshopPackages).values({
        packageRecordId: otherPackageId, type: 'mod', slug: 'other',
        ownerProfileId: profileId, publisherId, createdByProfileId: profileId,
      });
    }
    await transaction.insert(workshopImageUploadIntents).values({
      uploadIntentId, clientRequestId, ownerProfileId: profileId,
      packageRecordId: intentPackageId, draftId, environment: 'preview', resourceKind,
      declaredByteLength: 1, declaredMediaType: resourceKind === 'image' ? 'image/png' : 'application/json',
      reservedBytes, privateObjectId,
      uploadDeadlineAt: new Date(now.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS),
      createdAt: now, updatedAt: now,
    });
    await transaction.update(workshopProfileUsage).set({ privateBlobReservedBytes: reservedBytes })
      .where(eq(workshopProfileUsage.profileId, profileId));
  });
  return now;
}

// Upload/normalization needs an existing editable Draft. Editor creation and
// attachment transactions remain covered by the Workshop integration suites.
async function seedUploadDraft(input: Readonly<{
  actor: WorkshopActor;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  displayName: string;
  slug: string;
}>): Promise<void> {
  const envelope = authoringDraftCodec.encode({
    contentVersion: dymodTestContentVersion,
    version: '1.0.0', displayName: input.displayName, summary: '', tags: [],
    dependencies: {}, conflicts: {}, entries: {}, openingPresets: {},
    ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
    readme: null, styles: {}, assets: {},
  });
  const identity = canonicalJsonIdentity(envelope);
  await inTransaction(async (transaction) => {
    await transaction.insert(workshopPackages).values({
      packageRecordId: input.packageRecordId, type: 'mod', slug: input.slug,
      ownerProfileId: input.actor.profileId, publisherId: input.actor.publisherId,
      createdByProfileId: input.actor.profileId,
    });
    await transaction.insert(workshopPackageVersionWorkflows).values({
      workItemId: input.workItemId, packageRecordId: input.packageRecordId,
      createdByProfileId: input.actor.profileId,
    });
    await transaction.insert(workshopAuthoringDrafts).values({
      draftId: input.draftId, workItemId: input.workItemId,
      contentEnvelope: envelope, contentHash: identity.sha256, payloadBytes: identity.payloadBytes,
      baseContentHash: identity.sha256, basePayloadBytes: identity.payloadBytes,
      createdByProfileId: input.actor.profileId, updatedByProfileId: input.actor.profileId,
    });
    await transaction.insert(workshopUnpublishedQuotaAllocations).values({
      packageRecordId: input.packageRecordId, workItemId: input.workItemId,
      contentOwnerProfileId: input.actor.profileId, contentBytes: identity.payloadBytes,
    });
  });
  drafts.add({
    draftId: input.draftId, workItemId: input.workItemId, packageRecordId: input.packageRecordId,
    packageType: 'mod', ownerProfileId: input.actor.profileId,
  });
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
    [adminActor.profileId, adminActor],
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
  const uploadPersistence = createDrizzleWorkshopImageUploadPersistence(drafts.port);
  const normalizationPersistence = createDrizzleWorkshopImageNormalizationPersistence(drafts.port);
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
    normalizeImage: normalizeWorkshopImage,
  });
  return Object.freeze({
    normalizationPersistence,
    async beginUpload(uploadActor: WorkshopActor, command: BeginImageUploadCommandV1) {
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
    deferredCleanupOutboxIds,
  });
}

describe('Drizzle Workshop image upload and normalization persistence', () => {
  const cancelUpload: ReturnType<typeof createDrizzleWorkshopImageAttachmentPersistence>['cancelUpload'] = (
    transaction,
    record,
  ) => createDrizzleWorkshopImageAttachmentPersistence(drafts.port, {
    async apply() { throw new Error('Cancelling an upload cannot update the draft'); },
  }).cancelUpload(transaction, record);

  it.each([
    { scenario: 'inaccessible draft', stage: 'authorize', mismatched: false, expected: true },
    { scenario: 'cross-package intent', stage: 'authorize', mismatched: true, expected: false },
    { scenario: 'cross-package intent', stage: 'reject', mismatched: true, expected: false },
  ] as const)('classifies $scenario at the $stage stage', async ({ stage, mismatched, expected }) => {
    const now = await seedReservedIntent('image', mismatched ? otherPackageId : packageRecordId);

    const persistence = createDrizzleWorkshopImageNormalizationPersistence(drafts.port);
    const record = { actor: mismatched ? actor : otherActor, uploadIntentId, environment: 'preview' as const };
    const attempt = stage === 'authorize'
      ? inTransaction(tx => persistence.authorizeNormalization(tx, { ...record, authorizedAt: now }))
        .then(unwrapImagePersistenceResult)
      : inTransaction(tx => persistence.rejectNormalization(tx, {
        ...record, rejectedAt: now, gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37139',
      })).then(unwrapImagePersistenceResult);
    const error: unknown = await attempt.catch(cause => cause);
    expect(error).toMatchObject({ code: 'DRAFT_NOT_EDITABLE' });
    expect(isExpectedRejection(error)).toBe(expected);
  });

  it('releases the source bytes an intent begun before the output-only reservation held', async () => {
    const claimedAt = await seedReservedIntent('image', packageRecordId);
    const claim = await inTransaction(tx => createDrizzleWorkshopImageNormalizationPersistence(drafts.port)
      .claimNormalization(tx, {
        actor,
        environment: 'preview',
        uploadIntentId,
        claimedAt,
        receivedByteLength: 1,
        receivedMediaType: 'image/png',
      })).then(unwrapImagePersistenceResult);
    expect(claim.kind).toBe('claimed');
    await expect(database.query(`
      select i.reserved_bytes, u.private_blob_reserved_bytes as usage_reserved
      from workshop_image_upload_intents i
      join workshop_profile_usage u on u.profile_id = i.owner_profile_id
      where i.upload_intent_id = $1
    `, [uploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        reserved_bytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
        usage_reserved: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      }],
    });
  });

  it('returns an expected missing-intent rejection when normalization cleanup loses the intent', async () => {
    const result = await inTransaction(tx => createDrizzleWorkshopImageNormalizationPersistence(drafts.port).rejectNormalization(tx, {
      actor, uploadIntentId, environment: 'preview', rejectedAt: new Date(),
      gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37139',
    }));
    expect(result).toEqual({ ok: false, code: 'UPLOAD_INTENT_NOT_FOUND' });
    expect(isExpectedRejection(result)).toBe(true);
  });

  describe.each(['image', 'regex_entry'] as const)('cancelling a %s upload', resourceKind => {
    it.each([
      { scenario: 'inaccessible draft', intentPackageId: packageRecordId, caller: otherActor, expected: true },
      { scenario: 'cross-package intent', intentPackageId: otherPackageId, caller: actor, expected: false },
    ])('classifies $scenario', async ({ intentPackageId, caller, expected }) => {
      const now = await seedReservedIntent(resourceKind, intentPackageId);
      const record = {
        actor: caller, uploadIntentId, environment: 'preview' as const,
        gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37139',
      };
      const result = await inTransaction(async tx => {
        if (resourceKind === 'image') return cancelUpload(tx, { ...record, cancelledAt: now });
        return createDrizzleWorkshopEntryContentPersistence(drafts.port).rejectContent(tx, {
          ...record, resourceKind: 'regex', rejectedAt: now,
        });
      });
      expect(result).toEqual({ ok: false, code: 'UPLOAD_INTENT_NOT_FOUND' });
      expect(isExpectedRejection(result)).toBe(expected);
    });
  });

  describe.each(['image', 'regex_entry'] as const)('%s attachment', resourceKind => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37139';

    function attach(attachedAt: Date) {
      return inTransaction(async tx => {
        const record = { draftId, environment: 'preview' as const, attachedAt };
        if (resourceKind === 'regex_entry') return lockAttachableEntryContents(tx, {
          ...record, uploadIntentIds: [uploadIntentId], ownerProfileId: profileId,
          packageRecordId, scriptAuthoringEnabled: false,
        });
        const persistence = createDrizzleWorkshopImageAttachmentPersistence(drafts.port, {
          async apply(transaction, input, propose) {
            const [draft] = await transaction.select().from(workshopAuthoringDrafts)
              .where(eq(workshopAuthoringDrafts.draftId, input.draftId)).for('update');
            await propose({ transaction, lockedDraft: {
              packageRecordId, packageType: 'mod', ownerProfileId: profileId,
              draft: authoringDraftCodec.decode(draft!.contentEnvelope).data,
            } });
            throw new Error('The upload should be rejected before the draft write');
          },
        });
        return persistence.attachImage(tx, {
          ...record, actor, uploadIntentId, expectedRevision: 0,
          operation: { kind: 'replace', assetId: `asset_${privateObjectId}` },
          mutationFingerprint: 'a'.repeat(64), gcOutboxId,
        });
      });
    }

    it.each([otherPackageId, null])('keeps a mismatched stored package (%s) traceable', async intentPackageId => {
      const now = await seedReservedIntent(resourceKind, intentPackageId);
      const error: unknown = await attach(now).catch(cause => cause);
      expect(error).toMatchObject({ code: 'UPLOAD_INTENT_NOT_FOUND' });
      expect(isExpectedRejection(error)).toBe(false);
    });

    it.each(['reserved', 'expired'] as const)('classifies the %s state at attachment', async state => {
      const createdAt = await seedReservedIntent(resourceKind, packageRecordId);
      const deadline = new Date(createdAt.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
      if (state === 'expired') {
        await expect(inTransaction(tx => createDrizzleWorkshopImageMaintenancePersistence().expireUpload(tx, {
          uploadIntentId, environment: 'preview', now: deadline, gcOutboxId,
        }))).resolves.toMatchObject({ status: 'completed' });
      }
      const error: unknown = await attach(deadline).catch(cause => cause);
      expect(error).toMatchObject({ code: 'UPLOAD_INTENT_STATE_CONFLICT' });
      expect(isExpectedRejection(error)).toBe(state === 'expired');
    });
  });

  it('returns an unmarked draft error for an entry-content intent with a live draft and no package', async () => {
    const authorizedAt = await seedReservedIntent('regex_entry', null);
    const result = await inTransaction(tx => createDrizzleWorkshopEntryContentPersistence(drafts.port).authorizeContent(tx, {
      actor, uploadIntentId, environment: 'preview', authorizedAt,
    }));
    expect(result).toEqual({ ok: false, code: 'DRAFT_NOT_EDITABLE' });
    expect(isExpectedRejection(result)).toBe(false);
  });

  it('charges and releases a cross-author admin upload to the MOD owner', async () => {
    const currentTime = new Date('2029-01-01T00:00:00.000Z');
    const ids = [
      '019b1022-8a8e-7a86-96e8-3d458ac37131',
      '019b1022-8a8e-7a86-96e8-3d458ac37132',
      '019b1022-8a8e-7a86-96e8-3d458ac37133',
    ][Symbol.iterator]();
    const service = createAssetTestOperations({
      blobPlatform: createMemoryBlobPlatform().platform,
      generateId: () => ids.next().value!,
      now: () => new Date(currentTime),
    });
    const command = {
      schemaVersion: 1 as const,
      data: {
        draftId,
        clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37134',
        declaredByteLength: 1_024,
        declaredMediaType: 'image/png' as const,
      },
    };

    const begun = await service.beginUpload(adminActor, command);
    await expect(service.beginUpload(otherActor, {
      ...command,
      data: { ...command.data, clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37135' },
    })).rejects.toMatchObject({ code: 'DRAFT_NOT_EDITABLE' });
    await expect(database.query(`
      select i.owner_profile_id, owner.private_blob_reserved_bytes as owner_reserved,
        admin.private_blob_reserved_bytes as admin_reserved
      from workshop_image_upload_intents i
      join workshop_profile_usage owner on owner.profile_id = i.owner_profile_id
      join workshop_profile_usage admin on admin.profile_id = $2
      where i.upload_intent_id = $1
    `, [begun.data.uploadIntentId, adminProfileId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        owner_profile_id: profileId,
        owner_reserved: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
        admin_reserved: 0,
      }],
    });

    await expect(inTransaction(transaction => cancelUpload(transaction, {
      actor: adminActor,
      environment: 'preview',
      uploadIntentId: begun.data.uploadIntentId,
      cancelledAt: currentTime,
      gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37136',
    }))).resolves.toMatchObject({ ok: true });
    await expect(database.query(`
      select private_blob_reserved_bytes from workshop_profile_usage where profile_id = $1
    `, [profileId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ private_blob_reserved_bytes: 0 }],
    });
  });

  it('reserves only the normalized output for three minutes and authorizes the exact declaration', async () => {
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
      reserved_bytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      upload_deadline_at: uploadDeadlineAt,
      quota_released_at: null,
    });
    const usage = await database.query<{ reserved_bytes: number }>(`
      select private_blob_reserved_bytes as reserved_bytes
      from workshop_profile_usage where profile_id = $1
    `, [profileId], { rowMode: 'object' });
    expect(Number(usage.rows[0]?.reserved_bytes)).toBe(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES);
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

  it('bounds normalization per owner and globally until a processing slot settles',
    async () => {
      const otherPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37111';
      const otherWorkItemId = '019b1022-8a8e-7a86-96e8-3d458ac37112';
      const otherDraftId = '019b1022-8a8e-7a86-96e8-3d458ac37113';
      const thirdPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37114';
      const thirdWorkItemId = '019b1022-8a8e-7a86-96e8-3d458ac37115';
      const thirdDraftId = '019b1022-8a8e-7a86-96e8-3d458ac37116';
      await seedUploadDraft({
        actor: otherActor, packageRecordId: otherPackageRecordId,
        workItemId: otherWorkItemId, draftId: otherDraftId, displayName: 'Rain', slug: 'rain',
      });
      await seedUploadDraft({
        actor: thirdActor, packageRecordId: thirdPackageRecordId,
        workItemId: thirdWorkItemId, draftId: thirdDraftId, displayName: 'Wind', slug: 'wind',
      });

      const firstUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37121';
      const otherUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37124';
      const rejectedUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37127';
      const secondUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac3712a';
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
        secondUploadIntentId,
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
        [actor, draftId, secondUploadIntentId, '019b1022-8a8e-7a86-96e8-3d458ac37134'],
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
      const claim = (uploadActor: WorkshopActor, claimedUploadIntentId: string) => inTransaction(
        (transaction) => service.claimNormalization(
          uploadActor,
          transaction,
          { schemaVersion: 1, data: { uploadIntentId: claimedUploadIntentId } },
          source,
        ),
      );
      const firstClaim = await claim(actor, firstUploadIntentId);
      // The owner's one slot is taken while the global bound still has room.
      await expect(claim(actor, secondUploadIntentId))
        .rejects.toMatchObject({ code: 'NORMALIZATION_CAPACITY_EXCEEDED' });
      await claim(otherActor, otherUploadIntentId);

      // Two processing images across owners fill the global bound.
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

      // Settling the first image frees its owner and global slots.
      const failFirstClaim = (gcOutboxId: string) => inTransaction((transaction) => (
        service.normalizationPersistence.failNormalization(transaction, {
          claim: firstClaim,
          failureCode: 'NORMALIZATION_FAILED',
          failedAt: currentTime,
          gcOutboxId,
        })
      ));
      await expect(failFirstClaim('019b1022-8a8e-7a86-96e8-3d458ac37141'))
        .resolves.toEqual({ ok: true, value: { gcOutboxId: null } });
      await expect(claim(actor, secondUploadIntentId))
        .resolves.toMatchObject({ uploadIntentId: secondUploadIntentId });

      // The settled claim cannot fail the owner's next processing upload.
      await expect(failFirstClaim('019b1022-8a8e-7a86-96e8-3d458ac37142'))
        .resolves.toEqual({ ok: false, code: 'UPLOAD_INTENT_STATE_CONFLICT' });
      await expect(database.query(`
        select upload_intent_id, state, reserved_bytes
        from workshop_image_upload_intents
        where upload_intent_id in ($1, $2)
        order by upload_intent_id
      `, [firstUploadIntentId, secondUploadIntentId], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [
          { upload_intent_id: firstUploadIntentId, state: 'failed', reserved_bytes: 0 },
          {
            upload_intent_id: secondUploadIntentId,
            state: 'processing',
            reserved_bytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
          },
        ],
      });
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

    drafts.freeze(draftId);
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
    }>(`
      select intent.state, intent.failure_code, intent.reserved_bytes,
        intent.quota_released_at, intent.failed_at,
        usage.private_blob_reserved_bytes as profile_reserved,
        usage.unpublished_private_blob_bytes as profile_private
      from workshop_image_upload_intents intent
      join workshop_profile_usage usage
        on usage.profile_id = intent.owner_profile_id
      where intent.upload_intent_id = $1
    `, [claim.uploadIntentId], { rowMode: 'object' });
    expect(settled.rows[0]).toMatchObject({
      state: 'failed',
      failure_code: 'NORMALIZATION_FAILED',
      reserved_bytes: 0,
      quota_released_at: planned ? startedAt : failedAt,
      failed_at: failedAt,
      profile_reserved: 0,
      profile_private: planned ? normalized.metadata.byteLength : 0,
    });

    const cleanup = await database.query<{
      state: string;
      pending_delete_at: Date;
      quota_released_at: Date | null;
      outbox_id: string;
      topic: string;
      aggregate_id: string;
      available_at: Date;
    }>(`
      select object.state, object.pending_delete_at,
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
          quota_released_at: null,
          outbox_id: gcOutboxId,
          topic: 'asset_gc',
          aggregate_id: claim.privateObjectId,
          available_at: failedAt,
        }]
      : []);
  });

  it.each([
    { stage: 'a new upload', expected: 'DRAFT_NOT_EDITABLE' },
    { stage: "the claimed upload's plan", expected: 'UPLOAD_INTENT_STATE_CONFLICT' },
  ] as const)('refuses $stage once the Draft freezes', async ({ stage, expected }) => {
    const source = await sharp({
      create: { width: 2, height: 2, channels: 3, background: '#102040' },
    }).png().toBuffer();
    const ids = [
      '019b1022-8a8e-7a86-96e8-3d458ac37901',
      '019b1022-8a8e-7a86-96e8-3d458ac37902',
      '019b1022-8a8e-7a86-96e8-3d458ac37903',
    ][Symbol.iterator]();
    const startedAt = new Date();
    const service = createAssetTestOperations({
      blobPlatform: createMemoryBlobPlatform().platform,
      generateId: () => ids.next().value!,
      now: () => new Date(startedAt),
    });
    const upload = {
      draftId,
      clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37904',
      declaredByteLength: source.byteLength,
      declaredMediaType: 'image/png' as const,
    };
    const begun = await service.beginUpload(actor, { schemaVersion: 1, data: upload });
    const claim = await inTransaction((transaction) => service.claimNormalization(
      actor,
      transaction,
      { schemaVersion: 1, data: { uploadIntentId: begun.data.uploadIntentId } },
      { bytes: source, mediaType: 'image/png' },
    ));
    const normalized = await normalizeWorkshopImage({ bytes: source, declaredMediaType: 'image/png' });

    drafts.freeze(draftId);
    const attempt = stage === 'a new upload'
      ? service.beginUpload(actor, {
          schemaVersion: 1,
          data: { ...upload, clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37905' },
        })
      : inTransaction((transaction) => service.normalizationPersistence.planNormalizedImage(transaction, {
          claim,
          pathname: buildPrivateImageBlobPathname({
            packageRecordId,
            draftId,
            privateObjectId: claim.privateObjectId,
            sha256: normalized.metadata.sha256,
          }),
          metadata: normalized.metadata,
          plannedAt: startedAt,
        })).then(unwrapImagePersistenceResult);
    await expect(attempt).rejects.toMatchObject({ code: expected });
  });

  it('rejects finalization at the deadline, frees its slot and lets expiry take over the image',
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

      const expired = await inTransaction((transaction) => (
        service.normalizationPersistence.finalizeNormalization(transaction, {
          ...finalization,
          completedAt: uploadDeadlineAt,
        })
      ));
      expect(expired).toEqual({ ok: false, code: 'UPLOAD_INTENT_EXPIRED' });
      expect(isExpectedRejection(expired)).toBe(true);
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
          i.reserved_bytes,
          i.quota_released_at as intent_quota_released_at,
          o.state as object_state,
          o.blob_url,
          o.etag,
          u.private_blob_reserved_bytes,
          u.unpublished_private_blob_bytes
        from workshop_image_upload_intents i
        join workshop_private_image_objects o
          on o.private_object_id = i.private_object_id
        join workshop_profile_usage u
          on u.profile_id = i.owner_profile_id
        where i.upload_intent_id = $1
      `, [staleUploadIntentId], { rowMode: 'object' });
      const beforeCrossingFinalization = await readStaleFinalizationState();
      // The expired upload's claim cannot finalize the owner's processing upload.
      await expect(inTransaction((transaction) => (
        service.normalizationPersistence.finalizeNormalization(transaction, {
          ...finalization,
          completedAt: startedAt,
        })
      ))).resolves.toEqual({ ok: false, code: 'UPLOAD_INTENT_STATE_CONFLICT' });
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
      expect(isExpectedRejection(finalizationError)).toBe(true);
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

      // A processing upload past its deadline no longer holds the owner's slot.
      const nextUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37143';
      const nextIds = [
        nextUploadIntentId,
        '019b1022-8a8e-7a86-96e8-3d458ac37144',
        '019b1022-8a8e-7a86-96e8-3d458ac37145',
      ][Symbol.iterator]();
      const nextService = createAssetTestOperations({
        blobPlatform: blob.platform,
        generateId: () => nextIds.next().value!,
      });
      await nextService.beginUpload(actor, {
        schemaVersion: 1,
        data: {
          draftId,
          clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37146',
          declaredByteLength: source.byteLength,
          declaredMediaType: 'image/png',
        },
      });
      await expect(inTransaction((transaction) => nextService.claimNormalization(
        actor,
        transaction,
        { schemaVersion: 1, data: { uploadIntentId: nextUploadIntentId } },
        { bytes: source, mediaType: 'image/png' },
      ))).resolves.toMatchObject({ uploadIntentId: nextUploadIntentId });
    });

    it('attaches, settles, and replays batched entry-content uploads with uppercase UUIDv7 identifiers', async () => {
      const now = new Date();
      const deadline = new Date(now.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
      const intentA = '019b1022-8a8e-7a86-96e8-3d458ac37201';
      const intentB = '019b1022-8a8e-7a86-96e8-3d458ac37202';
      const objectA = '019b1022-8a8e-7a86-96e8-3d458ac37211';
      const objectB = '019b1022-8a8e-7a86-96e8-3d458ac37212';
      const entryA = 'entry_019b1022-8a8e-7a86-96e8-3d458ac37221';
      const entryB = 'entry_019b1022-8a8e-7a86-96e8-3d458ac37222';
      const fingerprint = 'f'.repeat(64);

      await inTransaction(async (tx) => {
        for (const [id, objId, reqId, hashChar] of [
          [intentA, objectA, '019b1022-8a8e-7a86-96e8-3d458ac37231', '1'],
          [intentB, objectB, '019b1022-8a8e-7a86-96e8-3d458ac37232', '2'],
        ] as const) {
          await tx.insert(workshopImageUploadIntents).values({
            uploadIntentId: id, clientRequestId: reqId, ownerProfileId: profileId,
            packageRecordId, draftId, environment: 'preview', resourceKind: 'regex_entry',
            state: 'reserved', declaredByteLength: 32, declaredMediaType: 'application/json',
            reservedBytes: 32, privateObjectId: objId,
            uploadDeadlineAt: deadline, createdAt: now, updatedAt: now,
          });
          await tx.update(workshopImageUploadIntents).set({
            state: 'processing', updatedAt: now,
          }).where(eq(workshopImageUploadIntents.uploadIntentId, id));
          const sha256 = hashChar.repeat(64);
          const pathname = buildPrivateEntryContentBlobPathname({ packageRecordId, sha256 });
          await tx.insert(workshopPrivateImageObjects).values({
            privateObjectId: objId, sourceUploadIntentId: id, ownerProfileId: profileId,
            packageRecordId, environment: 'preview', resourceKind: 'regex_entry', state: 'planned',
            pathname, blobId: `sha256:${sha256}`,
            sha256, mimeType: 'application/json',
            normalizerVersion: 'entry-content-canonical-json-v1', byteLength: 32,
            entryContentVersion: dymodTestContentVersion, createdAt: now, updatedAt: now,
          });
          await tx.update(workshopImageUploadIntents).set({
            reservedBytes: 0, quotaReleasedAt: now, updatedAt: now,
          }).where(eq(workshopImageUploadIntents.uploadIntentId, id));
          await tx.update(workshopPrivateImageObjects).set({
            state: 'active', blobUrl: `https://blob.example/${pathname}`,
            etag: `"etag-${objId}"`, unreferencedAt: now, updatedAt: now,
          }).where(eq(workshopPrivateImageObjects.privateObjectId, objId));
          await tx.update(workshopImageUploadIntents).set({
            state: 'ready', resolvedPrivateObjectId: objId, readyAt: now, updatedAt: now,
          }).where(eq(workshopImageUploadIntents.uploadIntentId, id));
        }
      });

      const requestedIds = [intentB.toUpperCase(), intentA.toUpperCase()];
      const locked = await inTransaction(async (tx) => {
        const result = await lockAttachableEntryContents(tx, {
          uploadIntentIds: requestedIds,
          ownerProfileId: profileId,
          draftId,
          packageRecordId,
          environment: 'preview',
          attachedAt: now,
          scriptAuthoringEnabled: false,
        });
        await markEntryContentsAttached(tx, {
          attachments: [
            { uploadIntentId: requestedIds[0]!, entryId: entryB },
            { uploadIntentId: requestedIds[1]!, entryId: entryA },
          ],
          attachmentFingerprint: fingerprint,
          draftRevision: 2,
          attachedAt: now,
        });
        return result;
      });

      expect(locked.map((item) => item.uploadIntentId)).toEqual([intentB, intentA]);

      const replay = await inTransaction((tx) => readEntryContentAttachmentReplay(tx, {
        uploadIntentIds: requestedIds,
        ownerProfileId: profileId,
        draftId,
        packageRecordId,
        environment: 'preview',
        attachmentFingerprint: fingerprint,
      }));
      expect(replay).toEqual({ kind: 'replay', revision: 2, entryIds: [entryB, entryA] });
    });

    it('reports an earlier ready intent unavailable object before a later missing intent', async () => {
      const now = new Date();
      const deadline = new Date(now.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
      const earlierIntent = '019b1022-8a8e-7a86-96e8-3d458ac37301';
      const missingIntent = '019b1022-8a8e-7a86-96e8-3d458ac37309';
      const inactiveObject = '019b1022-8a8e-7a86-96e8-3d458ac37311';

      await inTransaction(async (tx) => {
        await tx.insert(workshopImageUploadIntents).values({
          uploadIntentId: earlierIntent, clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37331',
          ownerProfileId: profileId, packageRecordId, draftId, environment: 'preview',
          resourceKind: 'regex_entry', state: 'reserved', declaredByteLength: 32,
          declaredMediaType: 'application/json', reservedBytes: 32,
          privateObjectId: inactiveObject,
          uploadDeadlineAt: deadline, createdAt: now, updatedAt: now,
        });
        await tx.update(workshopImageUploadIntents).set({
          state: 'processing', updatedAt: now,
        }).where(eq(workshopImageUploadIntents.uploadIntentId, earlierIntent));
        const sha256 = '9'.repeat(64);
        const pathname = buildPrivateEntryContentBlobPathname({ packageRecordId, sha256 });
        await tx.insert(workshopPrivateImageObjects).values({
          privateObjectId: inactiveObject, sourceUploadIntentId: earlierIntent,
          ownerProfileId: profileId, packageRecordId, environment: 'preview',
          resourceKind: 'regex_entry', state: 'planned',
          pathname, blobId: `sha256:${sha256}`,
          sha256, mimeType: 'application/json',
          normalizerVersion: 'entry-content-canonical-json-v1', byteLength: 32,
          entryContentVersion: dymodTestContentVersion, createdAt: now, updatedAt: now,
        });
        await tx.update(workshopImageUploadIntents).set({
          reservedBytes: 0, quotaReleasedAt: now, updatedAt: now,
        }).where(eq(workshopImageUploadIntents.uploadIntentId, earlierIntent));
        await tx.update(workshopPrivateImageObjects).set({
          state: 'active', blobUrl: `https://blob.example/${pathname}`,
          etag: `"etag-${inactiveObject}"`, unreferencedAt: now, updatedAt: now,
        }).where(eq(workshopPrivateImageObjects.privateObjectId, inactiveObject));
        await tx.update(workshopImageUploadIntents).set({
          state: 'ready', resolvedPrivateObjectId: inactiveObject, readyAt: now, updatedAt: now,
        }).where(eq(workshopImageUploadIntents.uploadIntentId, earlierIntent));
        await tx.update(workshopPrivateImageObjects).set({
          state: 'pending_delete', pendingDeleteAt: now, updatedAt: now,
        }).where(eq(workshopPrivateImageObjects.privateObjectId, inactiveObject));
      });

      const error: unknown = await inTransaction((tx) => lockAttachableEntryContents(tx, {
        uploadIntentIds: [earlierIntent, missingIntent],
        ownerProfileId: profileId,
        draftId,
        packageRecordId,
        environment: 'preview',
        attachedAt: now,
        scriptAuthoringEnabled: false,
      })).catch((cause) => cause);

      expect(error).toMatchObject({ code: 'PRIVATE_IMAGE_NOT_AVAILABLE' });
    });

});
