import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/pglite';

import { applyDraftUpdate } from '@daoyuan/editor/authoring/server/drizzle-draft-write';
import { createWorkshopPackageDraft } from '@daoyuan/editor/authoring/server/package-create';
import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as workshopSchema from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

import {
  createDrizzleWorkshopImageAttachmentPersistence,
} from '@daoyuan/assets/server/drizzle-attachment-persistence';
import { unwrapImagePersistenceResult } from '@daoyuan/assets/server/operation-primitives';

const draftUpdates = Object.freeze({ apply: applyDraftUpdate });

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37101';
const otherProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37104';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37105';
const oldUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37106';
const oldClientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37107';
const oldPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37108';
const oldLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac37109';
const newUploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac3710a';
const newClientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac3710b';
const newPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac3710c';
const newLeaseId = '019b1022-8a8e-7a86-96e8-3d458ac3710d';
const assetRecordId = '019b1022-8a8e-7a86-96e8-3d458ac3710e';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'b'.repeat(32)}`;
const admin: WorkshopActor = {
  profileId,
  publisherId,
  status: 'active',
  roles: ['admin'],
};
const otherAdmin: WorkshopActor = {
  profileId: otherProfileId,
  publisherId: otherPublisherId,
  status: 'active',
  roles: ['admin'],
};
const SOURCE_BYTES = 1_024;
const NORMALIZED_BYTES = 4_096;

type QueryLogEntry = Readonly<{ query: string; params: readonly unknown[] }>;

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
      );
    insert into workshop_profile_usage (profile_id) values
      ('${profileId}'), ('${otherProfileId}');
  `);
  const authoringIds = [packageRecordId, workItemId, draftId][Symbol.iterator]();
  await inTransaction((transaction) => createWorkshopPackageDraft(
    admin,
    transaction,
    'dlc',
    {
      schemaVersion: 1,
      data: {
        clientRequestId: oldClientRequestId,
        displayName: 'Official',
        slug: 'official',
      },
    },
    () => authoringIds.next().value!,
  ));
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => workshopDatabase.transaction(operation));
}

function inLoggedTransaction<Result>(
  entries: QueryLogEntry[],
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  const loggedDatabase = drizzle(database, {
    schema: workshopSchema,
    logger: {
      logQuery(query, params) {
        entries.push({ query, params: [...params] });
      },
    },
  });
  return (loggedDatabase as unknown as WorkshopDatabase).transaction(operation);
}

type UnknownRow = Readonly<Record<string, unknown>>;
type RowTransform = (rows: readonly UnknownRow[]) => readonly UnknownRow[];

function mapSelectRows(queryBuilder: object, transform: RowTransform): object {
  return new Proxy(queryBuilder, {
    get(target, property) {
      if (property === 'then') {
        const then = Reflect.get(target, property, target) as (
          onFulfilled?: (rows: readonly UnknownRow[]) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => unknown;
        return (
          onFulfilled?: (rows: readonly UnknownRow[]) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => then.call(
          target,
          (rows) => onFulfilled?.(transform(rows)),
          onRejected,
        );
      }
      const value = Reflect.get(target, property, target) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: readonly unknown[]) => {
        const next = Reflect.apply(value, target, args) as unknown;
        return typeof next === 'object' && next !== null
          ? mapSelectRows(next, transform)
          : next;
      };
    },
  });
}

/** Simulates a reference-owner change between unlocked discovery and the authoritative lock. */
function withPreliminaryOwnerDrift(
  transaction: WorkshopDatabaseTransaction,
  preliminaryOwnerProfileId: string,
): WorkshopDatabaseTransaction {
  let intercepted = false;
  return new Proxy(transaction, {
    get(target, property) {
      const value = Reflect.get(target, property, target) as unknown;
      if (property !== 'select' || typeof value !== 'function') {
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return (...args: readonly unknown[]) => {
        const fields = args[0];
        const isReferenceOwnerSelection = typeof fields === 'object'
          && fields !== null
          && Object.keys(fields).sort().join(',') === 'ownerProfileId,privateObjectId';
        const queryBuilder = Reflect.apply(value, target, args) as object;
        if (intercepted || !isReferenceOwnerSelection) return queryBuilder;
        intercepted = true;
        return mapSelectRows(queryBuilder, (rows) => rows.map((row) => ({
          ...row,
          ownerProfileId: preliminaryOwnerProfileId,
        })));
      };
    },
  }) as WorkshopDatabaseTransaction;
}

async function seedReadyPrivateImage(input: Readonly<{
  ownerProfileId: string;
  uploadIntentId: string;
  clientRequestId: string;
  privateObjectId: string;
  leaseId: string;
  sha256: string;
  uploadDeadlineAt?: Date;
}>): Promise<void> {
  const peakReservationBytes = SOURCE_BYTES
    + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
  const uploadDeadlineAt = input.uploadDeadlineAt
    ?? new Date(Date.now() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
  const createdAt = new Date(
    uploadDeadlineAt.getTime() - WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  );
  await database.exec(`
    begin;
    update workshop_profile_usage
    set private_blob_reserved_bytes = private_blob_reserved_bytes + ${peakReservationBytes}
    where profile_id = '${input.ownerProfileId}';
    insert into workshop_image_upload_intents (
      upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
      environment, state, declared_byte_length, declared_media_type,
      reserved_bytes, private_object_id, upload_deadline_at, created_at, updated_at
    ) values (
      '${input.uploadIntentId}', '${input.clientRequestId}', '${input.ownerProfileId}',
      '${packageRecordId}', '${draftId}', 'preview', 'reserved',
      ${SOURCE_BYTES}, 'image/png', ${peakReservationBytes}, '${input.privateObjectId}',
      '${uploadDeadlineAt.toISOString()}', '${createdAt.toISOString()}',
      '${createdAt.toISOString()}'
    );
    update workshop_image_upload_intents
    set state = 'processing', reserved_bytes = ${WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES},
        lease_id = '${input.leaseId}', lease_acquired_at = now(), attempt_count = 1,
        updated_at = now()
    where upload_intent_id = '${input.uploadIntentId}';
    update workshop_profile_usage
    set private_blob_reserved_bytes = private_blob_reserved_bytes - ${SOURCE_BYTES}
    where profile_id = '${input.ownerProfileId}';
    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
      environment, pathname, blob_id, sha256, normalizer_version,
      width, height, byte_length, blur_data_url
    ) values (
      '${input.privateObjectId}', '${input.uploadIntentId}', '${input.ownerProfileId}',
      '${packageRecordId}', 'preview',
      'packages/${packageRecordId}/drafts/${draftId}/assets/${input.privateObjectId}/${input.sha256}.webp',
      'sha256:${input.sha256}', '${input.sha256}', 'static-lossless-webp-v3',
      64, 64, ${NORMALIZED_BYTES}, 'data:image/webp;base64,AAAA'
    );
    update workshop_profile_usage
    set private_blob_reserved_bytes = private_blob_reserved_bytes
          - ${WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES},
        unpublished_private_blob_bytes = unpublished_private_blob_bytes + ${NORMALIZED_BYTES}
    where profile_id = '${input.ownerProfileId}';
    update workshop_image_upload_intents
    set reserved_bytes = 0, quota_released_at = now(), updated_at = now()
    where upload_intent_id = '${input.uploadIntentId}';
    update workshop_private_image_objects
    set state = 'active', blob_url = 'https://private.example/${input.privateObjectId}',
        etag = 'image-etag', unreferenced_at = now(), updated_at = now()
    where private_object_id = '${input.privateObjectId}';
    update workshop_image_upload_intents
    set state = 'ready', lease_id = null, lease_acquired_at = null,
        ready_at = now(), updated_at = now()
    where upload_intent_id = '${input.uploadIntentId}';
    commit;
  `);
}

function createImageService(attachedAt: Date) {
  const persistence = createDrizzleWorkshopImageAttachmentPersistence(draftUpdates);
  return Object.freeze({
    async attachImage(
      actor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      command: Readonly<{
        schemaVersion: 1;
        data: Readonly<{
          draftId: string;
          uploadIntentId: string;
          expectedRevision: number;
          operation:
            | Readonly<{ kind: 'create'; label: string; path: string }>
            | Readonly<{ kind: 'replace'; assetId: string }>;
        }>;
      }>,
    ) {
      const operation = command.data.operation.kind === 'create'
        ? { ...command.data.operation, assetId: `asset_${assetRecordId}` }
        : command.data.operation;
      const persisted = unwrapImagePersistenceResult(await persistence.attachImage(
        transaction,
        {
          actor,
          environment: 'preview',
          draftId: command.data.draftId,
          uploadIntentId: command.data.uploadIntentId,
          expectedRevision: command.data.expectedRevision,
          operation,
          mutationFingerprint: createHash('sha256')
            .update(JSON.stringify(command.data))
            .digest('hex'),
          attachedAt: new Date(attachedAt),
          gcOutboxId: assetRecordId,
        },
      ));
      return { schemaVersion: 1 as const, data: persisted.attachment };
    },
  });
}

// Real Editor mutations and Assets references share the transaction and lock order.
describe('Editor and Assets private image attachment transactions', () => {
  it('preserves opening presets and their ordering while attaching a private image', async () => {
    const presetId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac37201';
    const preset = { displayName: '青丘', scope: 'partial' as const, values: { protagonist: { race: '狐族' } } };
    const updated = await inTransaction((transaction) => applyDraftUpdate(transaction, {
      actor: admin, draftId, expectedRevision: 0,
    }, ({ lockedDraft }) => ({
      draft: { ...lockedDraft.draft, openingPresets: { [presetId]: preset }, ordering: { ...lockedDraft.draft.ordering, openingPresetOrder: [presetId] } },
      changedSlices: [{ kind: 'opening_presets', itemKey: '' }, { kind: 'ordering', itemKey: '' }],
      identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
      result: null,
    })));
    expect(updated.ok).toBe(true);
    const readOpeningSlices = () => database.query(`
      select kind, value_envelope, value_hash, value_bytes from workshop_authoring_draft_slices
      where draft_id = $1 and kind in ('opening_presets', 'ordering') order by kind
    `, [draftId], { rowMode: 'object' });
    const before = await readOpeningSlices();
    await seedReadyPrivateImage({ ownerProfileId: profileId, uploadIntentId: newUploadIntentId,
      clientRequestId: newClientRequestId, privateObjectId: newPrivateObjectId, leaseId: newLeaseId, sha256: '2'.repeat(64) });
    const result = await inTransaction((transaction) => createImageService(new Date()).attachImage(admin, transaction, {
      schemaVersion: 1, data: { draftId, uploadIntentId: newUploadIntentId, expectedRevision: 1,
        operation: { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' } },
    }));
    expect(result.data.revision).toBe(2);
    expect(before.rows).toHaveLength(2);
    expect(JSON.stringify(before.rows)).toContain('狐族');
    expect(await readOpeningSlices()).toEqual(before);
  });
  it('rolls back attachment when the database deadline elapsed after its timestamp was captured',
    async () => {
      const attachedAt = new Date();
      const uploadDeadlineAt = new Date(attachedAt.getTime() + 2_000);
      await seedReadyPrivateImage({
        ownerProfileId: profileId,
        uploadIntentId: newUploadIntentId,
        clientRequestId: newClientRequestId,
        privateObjectId: newPrivateObjectId,
        leaseId: newLeaseId,
        sha256: '2'.repeat(64),
        uploadDeadlineAt,
      });
      const readCommittedState = () => database.query(`
        select
          (select revision from workshop_authoring_drafts where draft_id = $1) as revision,
          (select content_hash from workshop_authoring_drafts where draft_id = $1) as content_hash,
          (select state from workshop_image_upload_intents
            where upload_intent_id = $2) as intent_state,
          (select attached_asset_id from workshop_image_upload_intents
            where upload_intent_id = $2) as attached_asset_id,
          (select count(*)::int from workshop_draft_private_image_references
            where draft_id = $1 and asset_id = $3) as reference_count,
          (select reference_count from workshop_private_image_objects
            where private_object_id = $4) as object_reference_count,
          (select count(*)::int from workshop_package_asset_identities
            where package_record_id = $5 and asset_id = $3) as asset_identity_count
      `, [
        draftId,
        newUploadIntentId,
        assetRecordId,
        newPrivateObjectId,
        packageRecordId,
      ], { rowMode: 'object' });
      const before = await readCommittedState();
      expect(before.rows).toMatchObject([{
        revision: 0,
        content_hash: expect.any(String),
        intent_state: 'ready',
        attached_asset_id: null,
        reference_count: 0,
        object_reference_count: 0,
        asset_identity_count: 0,
      }]);
      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.max(0, uploadDeadlineAt.getTime() - Date.now() + 10));
      });

      await expect(inTransaction((transaction) => createImageService(attachedAt).attachImage(
        admin,
        transaction,
        {
          schemaVersion: 1,
          data: {
            draftId,
            uploadIntentId: newUploadIntentId,
            expectedRevision: 0,
            operation: { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' },
          },
        },
      ))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });

      await expect(readCommittedState()).resolves.toEqual(before);
    });

  it('prelocks inverse old/new owners lexically before replacing the reference', async () => {
    await seedReadyPrivateImage({
      ownerProfileId: otherProfileId,
      uploadIntentId: oldUploadIntentId,
      clientRequestId: oldClientRequestId,
      privateObjectId: oldPrivateObjectId,
      leaseId: oldLeaseId,
      sha256: '1'.repeat(64),
    });
    await seedReadyPrivateImage({
      ownerProfileId: profileId,
      uploadIntentId: newUploadIntentId,
      clientRequestId: newClientRequestId,
      privateObjectId: newPrivateObjectId,
      leaseId: newLeaseId,
      sha256: '2'.repeat(64),
    });
    const attachedAt = new Date(Date.now() + 1_000);
    const imageService = createImageService(attachedAt);
    const created = await inTransaction((transaction) => imageService.attachImage(
      otherAdmin,
      transaction,
      {
        schemaVersion: 1,
        data: {
          draftId,
          uploadIntentId: oldUploadIntentId,
          expectedRevision: 0,
          operation: { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' },
        },
      },
    ));

    const queryLog: QueryLogEntry[] = [];
    await expect(inLoggedTransaction(queryLog, (transaction) => imageService.attachImage(
      admin,
      transaction,
      {
        schemaVersion: 1,
        data: {
          draftId,
          uploadIntentId: newUploadIntentId,
          expectedRevision: 1,
          operation: { kind: 'replace', assetId: created.data.assetId },
        },
      },
    ))).resolves.toMatchObject({ data: { revision: 2, assetId: created.data.assetId } });

    const packageLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_packages"/iu.test(query) && /for update/iu.test(query)
    ));
    const ownerUsageLockIndex = queryLog.findIndex(({ query, params }) => (
      /from "workshop_profile_usage"/iu.test(query)
      && /order by "workshop_profile_usage"\."profile_id" asc/iu.test(query)
      && /for update/iu.test(query)
      && params.length === 2
    ));
    const workflowLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_package_version_workflows"/iu.test(query) && /for update/iu.test(query)
    ));
    const draftLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_authoring_drafts"/iu.test(query) && /for update/iu.test(query)
    ));
    const intentLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_image_upload_intents"/iu.test(query) && /for update/iu.test(query)
    ));
    const objectLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_private_image_objects"/iu.test(query) && /for update/iu.test(query)
    ));
    const referenceLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_draft_private_image_references"/iu.test(query) && /for update/iu.test(query)
    ));
    const preliminaryReferenceIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_draft_private_image_references"/iu.test(query) && !/for update/iu.test(query)
    ));
    expect(preliminaryReferenceIndex).toBeGreaterThanOrEqual(0);
    expect(packageLockIndex).toBeGreaterThan(preliminaryReferenceIndex);
    expect(packageLockIndex).toBeGreaterThanOrEqual(0);
    expect(ownerUsageLockIndex).toBeGreaterThan(packageLockIndex);
    expect(workflowLockIndex).toBeGreaterThan(ownerUsageLockIndex);
    expect(draftLockIndex).toBeGreaterThan(workflowLockIndex);
    expect(intentLockIndex).toBeGreaterThan(draftLockIndex);
    expect(objectLockIndex).toBeGreaterThan(intentLockIndex);
    expect(referenceLockIndex).toBeGreaterThan(objectLockIndex);
    expect(queryLog[ownerUsageLockIndex]?.params).toEqual([profileId, otherProfileId]);

    await expect(database.query(`
      select profile_id, unpublished_private_blob_bytes, private_blob_reserved_bytes
      from workshop_profile_usage
      where profile_id in ($1, $2)
      order by profile_id
    `, [profileId, otherProfileId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [
        {
          profile_id: profileId,
          unpublished_private_blob_bytes: NORMALIZED_BYTES,
          private_blob_reserved_bytes: 0,
        },
        {
          profile_id: otherProfileId,
          unpublished_private_blob_bytes: NORMALIZED_BYTES,
          private_blob_reserved_bytes: 0,
        },
      ],
    });
    await expect(database.query(`
      select private_object_id, reference_count, quota_released_at
      from workshop_private_image_objects
      where private_object_id in ($1, $2)
      order by private_object_id
    `, [oldPrivateObjectId, newPrivateObjectId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [
        {
          private_object_id: oldPrivateObjectId,
          reference_count: 0,
          quota_released_at: null,
        },
        {
          private_object_id: newPrivateObjectId,
          reference_count: 1,
          quota_released_at: null,
        },
      ],
    });
    await expect(database.query(`
      select private_object_id from workshop_draft_private_image_references
      where draft_id = $1 and asset_id = $2
    `, [draftId, assetRecordId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ private_object_id: newPrivateObjectId }],
    });
  });

  it('rolls back when the reference owner drifts after preliminary discovery', async () => {
    await seedReadyPrivateImage({
      ownerProfileId: otherProfileId,
      uploadIntentId: oldUploadIntentId,
      clientRequestId: oldClientRequestId,
      privateObjectId: oldPrivateObjectId,
      leaseId: oldLeaseId,
      sha256: '1'.repeat(64),
    });
    await seedReadyPrivateImage({
      ownerProfileId: profileId,
      uploadIntentId: newUploadIntentId,
      clientRequestId: newClientRequestId,
      privateObjectId: newPrivateObjectId,
      leaseId: newLeaseId,
      sha256: '2'.repeat(64),
    });
    const attachedAt = new Date(Date.now() + 1_000);
    const imageService = createImageService(attachedAt);
    const created = await inTransaction((transaction) => imageService.attachImage(
      otherAdmin,
      transaction,
      {
        schemaVersion: 1,
        data: {
          draftId,
          uploadIntentId: oldUploadIntentId,
          expectedRevision: 0,
          operation: { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' },
        },
      },
    ));
    const readCommittedState = () => database.query(`
      select
        (select revision from workshop_authoring_drafts where draft_id = $1) as revision,
        (select content_hash from workshop_authoring_drafts where draft_id = $1) as content_hash,
        (select private_object_id from workshop_draft_private_image_references
          where draft_id = $1 and asset_id = $2) as reference_private_object_id,
        (select state from workshop_image_upload_intents
          where upload_intent_id = $3) as new_intent_state,
        (select attached_asset_id from workshop_image_upload_intents
          where upload_intent_id = $3) as new_attached_asset_id,
        (select reference_count from workshop_private_image_objects
          where private_object_id = $4) as old_reference_count,
        (select reference_count from workshop_private_image_objects
          where private_object_id = $5) as new_reference_count
    `, [draftId, assetRecordId, newUploadIntentId, oldPrivateObjectId, newPrivateObjectId], {
      rowMode: 'object',
    });
    const before = await readCommittedState();
    const queryLog: QueryLogEntry[] = [];

    await expect(inLoggedTransaction(queryLog, (transaction) => imageService.attachImage(
      admin,
      withPreliminaryOwnerDrift(transaction, profileId),
      {
        schemaVersion: 1,
        data: {
          draftId,
          uploadIntentId: newUploadIntentId,
          expectedRevision: 1,
          operation: { kind: 'replace', assetId: created.data.assetId },
        },
      },
    ))).rejects.toMatchObject({ code: 'PRIVATE_IMAGE_NOT_AVAILABLE' });

    const ownerUsageLocks = queryLog.filter(({ query }) => (
      /from "workshop_profile_usage"/iu.test(query)
      && /order by "workshop_profile_usage"\."profile_id" asc/iu.test(query)
      && /for update/iu.test(query)
    ));
    expect(ownerUsageLocks).toHaveLength(1);
    expect(ownerUsageLocks[0]?.params).toEqual([profileId]);
    await expect(readCommittedState()).resolves.toEqual(before);
  });
});
