import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createMemoryBlobPlatform } from '@daoyuan/assets/testing/memory-blob-platform';
import {
  createDrizzleWorkshopEntryContentPersistence,
} from '@daoyuan/assets/server/drizzle-entry-content-persistence';
import {
  createDrizzleWorkshopImageMaintenancePersistence,
} from '@daoyuan/assets/server/drizzle-maintenance-persistence';
import {
  createDrizzleWorkshopImageNormalizationPersistence,
} from '@daoyuan/assets/server/drizzle-normalization-persistence';
import { createWorkshopEntryContentOperations } from '@daoyuan/assets/server/entry-content-operations';
import { createWorkshopImageAssetMaintenanceOperations } from '@daoyuan/assets/server/maintenance-operations';
import { applyDraftUpdate } from '@daoyuan/editor/authoring/server/drizzle-draft-write';
import { createWorkshopPackageDraft } from '@daoyuan/editor/authoring/server/package-create';
import { prepareWorkshopEntryContentResource } from '@daoyuan/editor/domain/entry-content-resource';
import {
  attachCreatedResourceEntry,
  replaceResourceEntrySource,
} from '@daoyuan/editor/domain/entry-resource-mutations';
import { isAuthenticWorkshopImageError } from '@daoyuan/domain/assets';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import { v7 as uuidV7 } from 'uuid';

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37001';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37003';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37004';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37005';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac3700c';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const actor: WorkshopActor = { profileId, publisherId, status: 'active', roles: [] };
const encoder = new TextEncoder();

let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await testDatabase.database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values (
      '${profileId}', 'dsk_v1_${'c'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
    );
    insert into workshop_profile_usage (profile_id) values ('${profileId}');
  `);
  const authoringIds = [packageRecordId, workItemId, draftId][Symbol.iterator]();
  await inTransaction((transaction) => createWorkshopPackageDraft(
    actor,
    transaction,
    'mod',
    { schemaVersion: 1, data: { clientRequestId, displayName: 'Snow', slug: 'snow' } },
    () => authoringIds.next().value!,
  ));
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((db) => db.transaction(operation));
}

function nativeRegex(findRegex: string, scriptName = 'Trim'): Uint8Array {
  return encoder.encode(JSON.stringify({
    id: '123e4567-e89b-42d3-a456-426614174000',
    scriptName,
    findRegex,
    replaceString: '',
    trimStrings: [],
    placement: [2],
    disabled: false,
    markdownOnly: false,
    promptOnly: false,
    runOnEdit: false,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  }));
}

function createTestOperations(options: Readonly<{ scriptAuthoringEnabled?: boolean; now?: () => Date }> = {}) {
  const blob = createMemoryBlobPlatform();
  const puts: string[] = [];
  const privateStore = {
    ...blob.platform.privateStore,
    put: async (input: Parameters<typeof blob.platform.privateStore.put>[0]) => {
      puts.push(input.pathname);
      return blob.platform.privateStore.put(input);
    },
  };
  const requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
    readActor: async () => actor,
    async withExistingActor(_request, callback) {
      const result = await inTransaction(transaction => callback(actor, transaction));
      return { actor, created: false, lookupKeyRotated: false, result };
    },
    async withMutationActor(_request, mutation) {
      const decision = await inTransaction(transaction => mutation(actor, transaction));
      if (decision.status === 'rollback') throw decision.error;
      return { actor, created: false, lookupKeyRotated: false, result: decision.value };
    },
  };
  const now = options.now ?? (() => new Date());
  const operations = createWorkshopEntryContentOperations({
    persistence: createDrizzleWorkshopEntryContentPersistence(
      { apply: applyDraftUpdate },
      { create: attachCreatedResourceEntry, replace: replaceResourceEntrySource },
    ),
    requestIdentity,
    blobPlatform: { environment: 'preview', privateStore },
    runTransaction: inTransaction,
    prepareEntryContent: prepareWorkshopEntryContentResource,
    isScriptAuthoringEnabled: async () => options.scriptAuthoringEnabled ?? false,
    now,
  });
  const maintenance = createWorkshopImageAssetMaintenanceOperations({
    persistence: createDrizzleWorkshopImageMaintenancePersistence(),
    privateStore,
    environment: 'preview',
    runTransaction: inTransaction,
    now,
  });
  const request = () => new Request('https://workshop.example/workshop/api/assets/entry-content');

  async function upload(bytes: Uint8Array, resourceKind: 'regex' | 'script' = 'regex') {
    const begun = await operations.beginUpload(request(), {
      schemaVersion: 1,
      data: { draftId, clientRequestId: uuidV7(), resourceKind, declaredByteLength: bytes.byteLength },
    });
    const uploaded = await operations.uploadContent(request(), {
      schemaVersion: 1,
      data: { uploadIntentId: begun.data.uploadIntentId },
    }, () => ({ byteLength: bytes.byteLength, readBytes: async () => bytes }));
    return uploaded.data;
  }

  async function attach(
    uploadIntentId: string,
    expectedRevision: number,
    operation: Parameters<typeof operations.attachContent>[1]['data']['operation'],
  ) {
    return (await operations.attachContent(request(), {
      schemaVersion: 1,
      data: { draftId, uploadIntentId, expectedRevision, operation },
    })).data;
  }

  return { operations, maintenance, upload, attach, puts, blob, request };
}

async function usage() {
  const result = await testDatabase.database.query<{
    unpublished_private_blob_bytes: number;
    private_blob_reserved_bytes: number;
  }>(`select unpublished_private_blob_bytes, private_blob_reserved_bytes
      from workshop_profile_usage where profile_id = $1`, [profileId]);
  return result.rows[0]!;
}

async function objects() {
  const result = await testDatabase.database.query<{
    private_object_id: string;
    state: string;
    reference_count: number;
    byte_length: number;
  }>(`select private_object_id, state, reference_count, byte_length
      from workshop_private_image_objects where resource_kind <> 'image' order by created_at`);
  return result.rows;
}

async function intent(uploadIntentId: string) {
  const result = await testDatabase.database.query<{
    state: string;
    reserved_bytes: number;
    private_object_id: string;
    resolved_private_object_id: string | null;
  }>(`select state, reserved_bytes, private_object_id, resolved_private_object_id
      from workshop_image_upload_intents where upload_intent_id = $1`, [uploadIntentId]);
  return result.rows[0]!;
}

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (isAuthenticWorkshopImageError(error)) return error.code;
    if (error instanceof Error && 'code' in error) return String(error.code);
    throw error;
  }
  throw new Error('Expected a rejection');
}

describe('Regex/script entry-content resources on the asset lifecycle', () => {
  it('stores fresh content once and reuses an equal object without another write or charge', async () => {
    const test = createTestOperations();
    const first = await test.upload(nativeRegex('a+'));
    expect(first).toMatchObject({ status: 'ready', resourceKind: 'regex', reused: false });
    expect(test.puts).toHaveLength(1);
    expect(await usage()).toEqual({
      unpublished_private_blob_bytes: first.byteLength,
      private_blob_reserved_bytes: 0,
    });
    const [object] = await objects();
    expect(await intent(first.uploadIntentId)).toMatchObject({
      state: 'ready',
      reserved_bytes: 0,
      resolved_private_object_id: object!.private_object_id,
    });

    const second = await test.upload(nativeRegex('a+'));
    expect(second).toMatchObject({ reused: true, blobId: first.blobId });
    expect(test.puts).toHaveLength(1);
    expect(await usage()).toEqual({
      unpublished_private_blob_bytes: first.byteLength,
      private_blob_reserved_bytes: 0,
    });
    expect(await objects()).toHaveLength(1);
    expect(await intent(second.uploadIntentId)).toMatchObject({
      state: 'ready',
      resolved_private_object_id: object!.private_object_id,
    });
  });

  it('creates entries sharing one object, replaces keeping identity and leaves equal replacements unchanged', async () => {
    const test = createTestOperations();
    const first = await test.upload(nativeRegex('a+', 'First'));
    const created = await test.attach(first.uploadIntentId, 0, {
      kind: 'create', name: first.seed.name, enabled: first.seed.enabled, localId: first.seed.localId,
    });
    expect(created).toMatchObject({ status: 'attached', revision: 1 });
    const shared = await test.upload(nativeRegex('a+', 'First'));
    const second = await test.attach(shared.uploadIntentId, created.revision, {
      kind: 'create', name: 'Second', enabled: true, localId: shared.seed.localId,
    });
    expect(second.entryId).not.toBe(created.entryId);
    expect((await objects())[0]).toMatchObject({ state: 'active', reference_count: 2 });

    const replacement = await test.upload(nativeRegex('b+', 'Ignored name'));
    const replaced = await test.attach(replacement.uploadIntentId, second.revision, {
      kind: 'replace', entryId: created.entryId,
    });
    expect(replaced).toMatchObject({ status: 'attached', entryId: created.entryId, revision: second.revision + 1 });
    const draft = await testDatabase.database.query<{ entries: Record<string, unknown> }>(`
      select coalesce(
        (select value_envelope #> '{data,value}' from workshop_authoring_draft_slices
          where draft_id = $1 and kind = 'entry' and item_key = $2),
        content_envelope #> array['data', 'entries', $2]
      ) as entries
      from workshop_authoring_drafts where draft_id = $1
    `, [draftId, created.entryId]);
    expect(draft.rows[0]!.entries).toMatchObject({ type: 'regex', name: 'First', enabled: true });
    expect((await objects()).map((object) => object.reference_count)).toEqual([1, 1]);

    const same = await test.upload(nativeRegex('b+', 'Ignored name'));
    await expect(test.attach(same.uploadIntentId, replaced.revision, { kind: 'replace', entryId: created.entryId }))
      .resolves.toMatchObject({ status: 'unchanged', revision: replaced.revision });
    expect(await intent(same.uploadIntentId)).toMatchObject({ state: 'ready' });
  });

  it('keeps the previous reference when attachment loses its Draft revision', async () => {
    const test = createTestOperations();
    const first = await test.upload(nativeRegex('a+'));
    const created = await test.attach(first.uploadIntentId, 0, {
      kind: 'create', name: 'Kept', enabled: true, localId: null,
    });
    const replacement = await test.upload(nativeRegex('c+'));
    await expect(errorCode(test.attach(replacement.uploadIntentId, 0, {
      kind: 'replace', entryId: created.entryId,
    }))).resolves.toBe('DRAFT_REVISION_CONFLICT');
    expect((await objects()).map((object) => object.reference_count)).toEqual([1, 0]);
    expect(await intent(replacement.uploadIntentId)).toMatchObject({ state: 'ready' });
  });

  it('expires a deduplicated ready upload without touching the shared object', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const first = await test.upload(nativeRegex('a+'));
    await test.attach(first.uploadIntentId, 0, { kind: 'create', name: 'Kept', enabled: true, localId: null });
    const duplicate = await test.upload(nativeRegex('a+'));
    currentTime = new Date(currentTime.getTime() + 4 * 60 * 1000);
    await expect(test.maintenance.runExpiryCleanup(duplicate.uploadIntentId)).resolves.toEqual({ status: 'completed' });
    expect(await intent(duplicate.uploadIntentId)).toMatchObject({ state: 'expired', reserved_bytes: 0 });
    expect(await objects()).toEqual([expect.objectContaining({ state: 'active', reference_count: 1 })]);
  });

  it('collects an unattached object, reports busy while deletion owns it and stores it again afterwards', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const abandoned = await test.upload(nativeRegex('d+'));
    currentTime = new Date(currentTime.getTime() + 4 * 60 * 1000);
    await test.maintenance.runExpiryCleanup(abandoned.uploadIntentId);
    const [pending] = await objects();
    expect(pending).toMatchObject({ state: 'pending_delete', reference_count: 0 });

    await expect(errorCode(test.upload(nativeRegex('d+')))).resolves.toBe('PRIVATE_RESOURCE_BUSY');
    expect(await usage()).toMatchObject({ private_blob_reserved_bytes: 0 });

    await expect(test.maintenance.runGcCleanup(pending!.private_object_id)).resolves.toEqual({ status: 'completed' });
    expect(await usage()).toEqual({ unpublished_private_blob_bytes: 0, private_blob_reserved_bytes: 0 });

    const again = await test.upload(nativeRegex('d+'));
    expect(again).toMatchObject({ reused: false, blobId: abandoned.blobId });
    expect((await objects()).map((object) => object.state)).toEqual(['deleted', 'active']);
    expect(test.puts).toHaveLength(2);
  });

  it('enforces the script flag and keeps image normalization away from JSON intents', async () => {
    const closed = createTestOperations({ scriptAuthoringEnabled: false });
    await expect(errorCode(closed.operations.beginUpload(closed.request(), {
      schemaVersion: 1,
      data: { draftId, clientRequestId: uuidV7(), resourceKind: 'script', declaredByteLength: 10 },
    }))).resolves.toBe('SCRIPT_AUTHORING_UNAVAILABLE');

    const begun = await closed.operations.beginUpload(closed.request(), {
      schemaVersion: 1,
      data: { draftId, clientRequestId: uuidV7(), resourceKind: 'regex', declaredByteLength: 10 },
    });
    expect(await usage()).toMatchObject({ private_blob_reserved_bytes: 10 });
    const normalization = createDrizzleWorkshopImageNormalizationPersistence();
    await expect(inTransaction((transaction) => normalization.authorizeNormalization(transaction, {
      actor,
      environment: 'preview',
      uploadIntentId: begun.data.uploadIntentId,
      authorizedAt: new Date(),
    }))).resolves.toEqual({ ok: false, code: 'UPLOAD_INTENT_NOT_FOUND' });
  });
});
