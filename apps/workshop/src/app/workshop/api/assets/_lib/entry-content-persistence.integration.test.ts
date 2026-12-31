import { beforeEach, describe, expect, it } from 'vitest';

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
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { attachWorkshopDraftEntryContent } from '@daoyuan/editor/authoring/server/prepared-entry-content';
import { createWorkshopPackageDraft } from '@daoyuan/editor/authoring/server/package-create';
import { deleteWorkshopUnpublishedPackage } from '@daoyuan/editor/authoring/server/package-mutations';
import {
  importWorkshopDraftEntries,
  type WorkshopDraftImportEntryContent,
} from '@daoyuan/editor/authoring/server/section-mutations';
import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { prepareWorkshopEntryContentResource } from '@daoyuan/editor/domain/entry-content-resource';
import {
  isAuthenticWorkshopImageError,
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
} from '@daoyuan/domain/assets';
import { WORKSHOP_ENTRY_CONTENT_UPLOAD_DEADLINE_MS as UPLOAD_LIFETIME_MS } from '@daoyuan/domain/assets/entry-content';
import { parseTavernJsonImport } from '@daoyuan/editor/domain/tavern-json-import';
import {
  createDrizzleCleanupAdministrationPersistence,
} from '@daoyuan/workshop-administration/server/cleanup/drizzle-persistence';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { v7 as uuidV7 } from 'uuid';

import { workshopCleanupAdministrationCollaborators } from '@/app/workshop/_lib/cleanup-administration-runtime';
import {
  createFixedActorRequestIdentity,
  seedWorkshopAccounts,
  openWorkshopPersistenceDatabasePerTest,
} from '../../../../../../tooling/testing/workshop-persistence-fixture';

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac37001';
const adminProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37021';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37003';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac37004';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37005';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac3700c';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const adminPublisherId = `pub_v1_${'f'.repeat(32)}`;
const actor: WorkshopActor = { profileId, publisherId, status: 'active', roles: [] };
const adminActor: WorkshopActor = {
  profileId: adminProfileId, publisherId: adminPublisherId, status: 'active', roles: ['admin'],
};
const encoder = new TextEncoder();

const testDatabase = openWorkshopPersistenceDatabasePerTest();
const { inTransaction } = testDatabase;

beforeEach(async () => {
  await seedWorkshopAccounts(testDatabase, [
    {
      profileId,
      discordSubjectKey: `dsk_v1_${'c'.repeat(64)}`,
      publisherId,
      lastKnownUsername: 'snow',
      lastKnownDisplayName: 'Snow',
    },
    {
      profileId: adminProfileId,
      discordSubjectKey: `dsk_v1_${'f'.repeat(64)}`,
      publisherId: adminPublisherId,
      lastKnownUsername: 'admin',
      lastKnownDisplayName: 'Admin',
      roleGrants: [{
        roleGrantId: '019b1022-8a8e-7a86-96e8-3d458ac37022',
        role: 'admin',
        grantSource: 'bootstrap',
        grantedByProfileId: null,
      }],
    },
  ]);
  const authoringIds = [packageRecordId, workItemId, draftId][Symbol.iterator]();
  await inTransaction((transaction) => createWorkshopPackageDraft(
    actor,
    transaction,
    'mod',
    { schemaVersion: 1, data: { clientRequestId, displayName: 'Snow', slug: 'snow' } },
    () => authoringIds.next().value!,
  ));
});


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

function nativeScript(content: string, name = 'Script'): Uint8Array {
  return encoder.encode(JSON.stringify({
    type: 'script',
    name,
    enabled: true,
    id: '5d0c2f8e-3c34-4b8e-9d55-6c9b3b7c1a10',
    content,
    info: '',
    button: { enabled: false, buttons: [] },
    data: {},
    export_with: { data: true, button: true },
  }));
}

function createTestOperations(options: Readonly<{
  scriptAuthoringEnabled?: boolean;
  now?: () => Date;
  actor?: WorkshopActor;
  persistence?: ReturnType<typeof createDrizzleWorkshopEntryContentPersistence>;
}> = {}) {
  const operationActor = options.actor ?? actor;
  const blob = createMemoryBlobPlatform();
  const puts: string[] = [];
  const deferredCleanups: string[] = [];
  const privateStore = {
    ...blob.platform.privateStore,
    put: async (input: Parameters<typeof blob.platform.privateStore.put>[0]) => {
      puts.push(input.pathname);
      return blob.platform.privateStore.put(input);
    },
  };
  const requestIdentity = createFixedActorRequestIdentity(operationActor, inTransaction);
  const now = options.now ?? (() => new Date());
  const operations = createWorkshopEntryContentOperations({
    persistence: options.persistence ?? createDrizzleWorkshopEntryContentPersistence(drizzleDraftAdmission),
    applyPreparedContent: attachWorkshopDraftEntryContent,
    requestIdentity,
    blobPlatform: { environment: 'preview', privateStore },
    runTransaction: inTransaction,
    prepareEntryContent: prepareWorkshopEntryContentResource,
    isScriptAuthoringEnabled: async () => options.scriptAuthoringEnabled ?? false,
    deferCleanupOutbox: (outboxId) => {
      deferredCleanups.push(outboxId);
    },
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
    const begun = await operations.beginUpload(request(), { draftId, clientRequestId: uuidV7(), resourceKind, declaredByteLength: bytes.byteLength });
    const uploaded = await operations.uploadContent(request(), { uploadIntentId: begun.data.uploadIntentId }, () => ({ byteLength: bytes.byteLength, readBytes: async () => bytes }));
    return uploaded.data;
  }

  async function attach(
    uploadIntentId: string,
    expectedRevision: number,
    operation: Parameters<typeof operations.attachContent>[1]['operation'],
  ) {
    return (await operations.attachContent(request(), { draftId, uploadIntentId, expectedRevision, operation })).data;
  }

  return { operations, maintenance, upload, attach, puts, deferredCleanups, blob, request };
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
  it('admits only one of two reservations competing for the last private bytes', async () => {
    const test = createTestOperations({ scriptAuthoringEnabled: true });
    const available = 512;
    const stored = WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - available;
    await testDatabase.database.query(`
      update workshop_profile_usage set unpublished_private_blob_bytes = $2 where profile_id = $1
    `, [profileId, stored]);
    const attempts = await Promise.allSettled((['regex', 'script'] as const).map(resourceKind => (
      test.operations.beginUpload(test.request(), { draftId, clientRequestId: uuidV7(), resourceKind, declaredByteLength: available })
    )));
    expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.find(result => result.status === 'rejected')).toMatchObject({
      reason: { code: 'PRIVATE_BLOB_QUOTA_EXCEEDED' },
    });
    expect(await usage()).toEqual({
      unpublished_private_blob_bytes: stored,
      private_blob_reserved_bytes: available,
    });
    expect(test.deferredCleanups).toHaveLength(1);
  });

  it('releases the reservation if canonical content outgrows the remaining allowance', async () => {
    const test = createTestOperations();
    const bytes = nativeRegex('a+');
    const stored = WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - bytes.byteLength;
    await testDatabase.database.query(`
      update workshop_profile_usage set unpublished_private_blob_bytes = $2 where profile_id = $1
    `, [profileId, stored]);
    await expect(errorCode(test.upload(bytes))).resolves.toBe('PRIVATE_BLOB_QUOTA_EXCEEDED');
    expect(await usage()).toEqual({
      unpublished_private_blob_bytes: stored,
      private_blob_reserved_bytes: 0,
    });
    expect(await objects()).toHaveLength(0);
    expect(test.puts).toHaveLength(0);
  });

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

  it('releases a reused upload reservation once when it expires before settlement commits', async () => {
    const live = createTestOperations();
    const first = await live.upload(nativeRegex('r+'));
    const other = await live.operations.beginUpload(live.request(), { draftId, clientRequestId: uuidV7(), resourceKind: 'regex', declaredByteLength: 64 });
    // The locked intent read sees a live deadline; every later clock read in
    // the transaction is a day ahead, so expiry lands before the ready update.
    await testDatabase.database.exec(`
      create schema if not exists expired_clock;
      create or replace function expired_clock.clock_timestamp() returns timestamptz
        language plpgsql as $$
        begin
          if coalesce(current_setting('expired_clock.read', true), '') = '' then
            perform set_config('expired_clock.read', 'yes', true);
            return pg_catalog.clock_timestamp();
          end if;
          return pg_catalog.clock_timestamp() + interval '1 day';
        end
        $$;
    `);
    const persistence = createDrizzleWorkshopEntryContentPersistence(drizzleDraftAdmission);
    const expiring = createTestOperations({
      persistence: {
        ...persistence,
        async resolveContent(transaction, record) {
          await transaction.execute('set local search_path = expired_clock, public, pg_catalog');
          return persistence.resolveContent(transaction, record);
        },
      },
    });
    const body = nativeRegex('r+');
    const begun = await expiring.operations.beginUpload(expiring.request(), { draftId, clientRequestId: uuidV7(), resourceKind: 'regex', declaredByteLength: body.byteLength });
    await expect(errorCode(expiring.operations.uploadContent(expiring.request(), { uploadIntentId: begun.data.uploadIntentId }, () => ({ byteLength: body.byteLength, readBytes: async () => body })))).resolves.toBe('UPLOAD_INTENT_EXPIRED');

    expect(await intent(begun.data.uploadIntentId)).toMatchObject({
      state: 'failed',
      reserved_bytes: 0,
      resolved_private_object_id: null,
    });
    expect(await intent(other.data.uploadIntentId)).toMatchObject({ state: 'reserved', reserved_bytes: 64 });
    expect(await usage()).toEqual({
      unpublished_private_blob_bytes: first.byteLength,
      private_blob_reserved_bytes: 64,
    });
    expect(await objects()).toEqual([expect.objectContaining({ state: 'active', reference_count: 0 })]);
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

    // The original single attachment still replays its recorded revision.
    await expect(test.attach(first.uploadIntentId, 0, {
      kind: 'create', name: first.seed.name, enabled: first.seed.enabled, localId: first.seed.localId,
    })).resolves.toEqual(created);
  });

  it('lets an admin upload, attach and replace a script while charging and auditing its MOD owner', async () => {
    const author = createTestOperations();
    const admin = createTestOperations({ actor: adminActor, scriptAuthoringEnabled: true });
    const initial = await author.upload(nativeRegex('initial+'));
    const created = await author.attach(initial.uploadIntentId, 0, {
      kind: 'create', name: initial.seed.name, enabled: initial.seed.enabled, localId: initial.seed.localId,
    });
    const initialScript = await admin.upload(nativeScript('return 1;', 'Admin script'), 'script');
    const scriptCreated = await admin.attach(initialScript.uploadIntentId, created.revision, {
      kind: 'create', name: initialScript.seed.name, enabled: initialScript.seed.enabled, localId: null,
    });
    expect(scriptCreated).toMatchObject({ status: 'attached', revision: 2 });

    const replacement = await admin.upload(nativeScript('return 2;', 'Ignored replacement name'), 'script');
    const replaceCommand = {
      kind: 'replace' as const,
      entryId: scriptCreated.entryId,
    };
    const replaced = await admin.attach(replacement.uploadIntentId, scriptCreated.revision, replaceCommand);
    expect(replaced).toMatchObject({ status: 'attached', revision: 3, entryId: scriptCreated.entryId });
    await expect(admin.attach(replacement.uploadIntentId, scriptCreated.revision, replaceCommand))
      .resolves.toEqual(replaced);

    const [resourceRow] = (await testDatabase.database.query<{
      owner_profile_id: string;
      attached_entry_id: string;
      original_reference_count: number;
      replacement_reference_count: number;
      owner_bytes: number;
      admin_bytes: number;
      admin_reserved: number;
      created_by_profile_id: string;
      updated_by_profile_id: string;
    }>(`
      select replacement.owner_profile_id, replacement.attached_entry_id,
        original_object.reference_count as original_reference_count,
        replacement_object.reference_count as replacement_reference_count,
        owner_usage.unpublished_private_blob_bytes as owner_bytes,
        admin_usage.unpublished_private_blob_bytes as admin_bytes,
        admin_usage.private_blob_reserved_bytes as admin_reserved,
        draft.created_by_profile_id, draft.updated_by_profile_id
      from workshop_image_upload_intents replacement
      join workshop_image_upload_intents original on original.upload_intent_id = $1
      join workshop_private_image_objects original_object on original_object.private_object_id = original.resolved_private_object_id
      join workshop_private_image_objects replacement_object on replacement_object.private_object_id = replacement.resolved_private_object_id
      join workshop_profile_usage owner_usage on owner_usage.profile_id = replacement.owner_profile_id
      join workshop_profile_usage admin_usage on admin_usage.profile_id = $2
      join workshop_authoring_drafts draft on draft.draft_id = replacement.draft_id
      where replacement.upload_intent_id = $3
    `, [initialScript.uploadIntentId, adminProfileId, replacement.uploadIntentId])).rows;
    expect(resourceRow).toMatchObject({
      owner_profile_id: profileId,
      attached_entry_id: scriptCreated.entryId.slice('entry_'.length),
      original_reference_count: 0,
      replacement_reference_count: 1,
      owner_bytes: initial.byteLength + initialScript.byteLength + replacement.byteLength,
      admin_bytes: 0,
      admin_reserved: 0,
      created_by_profile_id: profileId,
      updated_by_profile_id: adminProfileId,
    });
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

  it('keeps an upload attachable for as long as a large import takes', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const uploaded = await test.upload(nativeRegex('i+'));
    currentTime = new Date(currentTime.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS + 60 * 1000);
    await expect(test.attach(uploaded.uploadIntentId, 0, {
      kind: 'create', name: 'Late', enabled: true, localId: null,
    })).resolves.toMatchObject({ status: 'attached' });
  });

  it('expires a deduplicated ready upload without touching the shared object', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const first = await test.upload(nativeRegex('a+'));
    await test.attach(first.uploadIntentId, 0, { kind: 'create', name: 'Kept', enabled: true, localId: null });
    const duplicate = await test.upload(nativeRegex('a+'));
    currentTime = new Date(currentTime.getTime() + UPLOAD_LIFETIME_MS * 4 / 3);
    await expect(test.maintenance.runExpiryCleanup(duplicate.uploadIntentId)).resolves.toEqual({ status: 'completed' });
    expect(await intent(duplicate.uploadIntentId)).toMatchObject({ state: 'expired', reserved_bytes: 0 });
    expect(await objects()).toEqual([expect.objectContaining({ state: 'active', reference_count: 1 })]);
  });

  it('keeps an unattached object another ready upload reused until the last holder expires', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const first = await test.upload(nativeRegex('e+'));
    currentTime = new Date(currentTime.getTime() + UPLOAD_LIFETIME_MS * 2 / 3);
    const reused = await test.upload(nativeRegex('e+'));
    expect(reused).toMatchObject({ reused: true });

    currentTime = new Date(currentTime.getTime() + UPLOAD_LIFETIME_MS * 2 / 3);
    await test.maintenance.runExpiryCleanup(first.uploadIntentId);
    expect(await intent(first.uploadIntentId)).toMatchObject({ state: 'expired' });
    expect(await objects()).toEqual([expect.objectContaining({ state: 'active', reference_count: 0 })]);

    await expect(test.attach(reused.uploadIntentId, 0, {
      kind: 'create', name: 'Kept', enabled: true, localId: null,
    })).resolves.toMatchObject({ status: 'attached', revision: 1 });
    expect(await objects()).toEqual([expect.objectContaining({ state: 'active', reference_count: 1 })]);
  });

  it('keeps cleanup administration from collecting an object a ready upload still holds', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const first = await test.upload(nativeRegex('h+'));
    const created = await test.attach(first.uploadIntentId, 0, {
      kind: 'create', name: 'First', enabled: true, localId: null,
    });
    const holder = await test.upload(nativeRegex('h+'));
    expect(holder).toMatchObject({ reused: true });
    const replacement = await test.upload(nativeRegex('i+'));
    await test.attach(replacement.uploadIntentId, 1, { kind: 'replace', entryId: created.entryId });
    const [held] = await objects();
    expect(held).toMatchObject({ state: 'active', reference_count: 0 });

    const administration = createDrizzleCleanupAdministrationPersistence(workshopCleanupAdministrationCollaborators);
    const overdueObjects = () => inTransaction(async (transaction) => (
      await administration.listPrivateObjectCleanup(transaction, 'preview', currentTime, { cursor: null, limit: 30 })
    ).items.map((item) => item.privateObjectId));
    const reprocess = () => inTransaction((transaction) => (
      administration.reprocessPrivateObjectCleanup(transaction, held!.private_object_id, {
        actor: adminActor,
        clientRequestId: uuidV7(),
        outboxId: uuidV7(),
        environment: 'preview',
        now: currentTime,
      })
    ));
    currentTime = new Date(currentTime.getTime() + 60_000);
    await expect(overdueObjects()).resolves.toEqual([]);
    await expect(reprocess()).rejects.toMatchObject({ code: 'CLEANUP_STATE_CONFLICT' });
    await expect(test.attach(holder.uploadIntentId, 2, {
      kind: 'create', name: 'Second', enabled: true, localId: null,
    })).resolves.toMatchObject({ status: 'attached' });
    expect((await objects())[0]).toMatchObject({ state: 'active', reference_count: 1 });
  });

  it('collects every object of a deleted package, including one a ready upload reused', async () => {
    const test = createTestOperations();
    await test.upload(nativeRegex('j+'));
    expect(await test.upload(nativeRegex('j+'))).toMatchObject({ reused: true });
    await inTransaction((transaction) => deleteWorkshopUnpublishedPackage(actor, transaction, {
      schemaVersion: 1, data: { packageRecordId },
    }));
    expect(await objects()).toEqual([expect.objectContaining({ state: 'pending_delete', reference_count: 0 })]);
  });

  it('collects a reused object when the reusing upload is the last holder to expire', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const first = await test.upload(nativeRegex('f+'));
    currentTime = new Date(currentTime.getTime() + UPLOAD_LIFETIME_MS * 2 / 3);
    const reused = await test.upload(nativeRegex('f+'));

    currentTime = new Date(currentTime.getTime() + UPLOAD_LIFETIME_MS * 2 / 3);
    await test.maintenance.runExpiryCleanup(first.uploadIntentId);
    currentTime = new Date(currentTime.getTime() + UPLOAD_LIFETIME_MS * 2 / 3);
    await test.maintenance.runExpiryCleanup(reused.uploadIntentId);
    expect(await intent(reused.uploadIntentId)).toMatchObject({ state: 'expired' });
    expect(await objects()).toEqual([expect.objectContaining({ state: 'pending_delete', reference_count: 0 })]);
  });

  it('collects an unattached object, reports busy while deletion owns it and stores it again afterwards', async () => {
    let currentTime = new Date();
    const test = createTestOperations({ now: () => currentTime });
    const abandoned = await test.upload(nativeRegex('d+'));
    currentTime = new Date(currentTime.getTime() + UPLOAD_LIFETIME_MS * 4 / 3);
    await test.maintenance.runExpiryCleanup(abandoned.uploadIntentId);
    const [pending] = await objects();
    expect(pending).toMatchObject({ state: 'pending_delete', reference_count: 0 });

    await expect(errorCode(test.upload(nativeRegex('d+')))).resolves.toBe('PRIVATE_RESOURCE_BUSY');
    expect(await usage()).toMatchObject({ private_blob_reserved_bytes: 0 });
    // The busy upload hurries the deletion that blocks it.
    const [gc] = (await testDatabase.database.query<{ outbox_id: string }>(
      "select outbox_id from workshop_cleanup_outbox where topic = 'asset_gc' and aggregate_id = $1",
      [pending!.private_object_id],
    )).rows;
    expect(test.deferredCleanups).toContain(gc!.outbox_id);

    await expect(test.maintenance.runGcCleanup(pending!.private_object_id)).resolves.toEqual({ status: 'completed' });
    expect(await usage()).toEqual({ unpublished_private_blob_bytes: 0, private_blob_reserved_bytes: 0 });

    const again = await test.upload(nativeRegex('d+'));
    expect(again).toMatchObject({ reused: false, blobId: abandoned.blobId });
    expect((await objects()).map((object) => object.state)).toEqual(['deleted', 'active']);
    expect(test.puts).toHaveLength(2);
  });

  it('enforces the script flag and keeps image normalization away from JSON intents', async () => {
    const closed = createTestOperations({ scriptAuthoringEnabled: false });
    await expect(errorCode(closed.operations.beginUpload(closed.request(), { draftId, clientRequestId: uuidV7(), resourceKind: 'script', declaredByteLength: 10 }))).resolves.toBe('SCRIPT_AUTHORING_UNAVAILABLE');

    const begun = await closed.operations.beginUpload(closed.request(), { draftId, clientRequestId: uuidV7(), resourceKind: 'regex', declaredByteLength: 10 });
    expect(await usage()).toMatchObject({ private_blob_reserved_bytes: 10 });
    const normalization = createDrizzleWorkshopImageNormalizationPersistence(drizzleDraftAdmission);
    await expect(inTransaction((transaction) => normalization.authorizeNormalization(transaction, {
      actor,
      environment: 'preview',
      uploadIntentId: begun.data.uploadIntentId,
      authorizedAt: new Date(),
    }))).resolves.toEqual({ ok: false, code: 'UPLOAD_INTENT_NOT_FOUND' });
  });
});

describe('Tavern import with entry-content uploads', () => {
  const [worldbook] = parseTavernJsonImport(JSON.stringify({
    entries: { 7: { uid: 7, comment: 'North', content: 'Snow lore' } },
  }), { mode: 'replace', existingEntries: [] }).entries;

  async function draftState() {
    const draft = await testDatabase.database.query<{ revision: number; payload_bytes: number }>(
      'select revision, payload_bytes from workshop_authoring_drafts where draft_id = $1',
      [draftId],
    );
    const references = await testDatabase.database.query<{ entry_id: string }>(
      'select entry_id from workshop_draft_entry_content_references where draft_id = $1 order by entry_id',
      [draftId],
    );
    return {
      revision: draft.rows[0]!.revision,
      payloadBytes: draft.rows[0]!.payload_bytes,
      resourceEntryIds: references.rows.map((row) => `entry_${row.entry_id}`),
    };
  }

  async function attachedIntent(uploadIntentId: string) {
    const result = await testDatabase.database.query<{
      state: string;
      attached_draft_revision: number | null;
      attached_entry_id: string | null;
    }>(`select state, attached_draft_revision, attached_entry_id
        from workshop_image_upload_intents where upload_intent_id = $1`, [uploadIntentId]);
    return result.rows[0]!;
  }

  function importCommand(
    expectedRevision: number,
    resourceAttachments: readonly Readonly<{
      uploadIntentId: string;
      name: string;
      enabled: boolean;
      localId: string | null;
    }>[],
  ) {
    return {
      schemaVersion: 3 as const,
      data: {
        draftId,
        expectedRevision,
        contentVersion: 2 as const,
        mode: 'replace' as const,
        entries: [worldbook],
        resourceAttachments: [...resourceAttachments],
      },
    } as unknown as Parameters<typeof importWorkshopDraftEntries>[2];
  }

  const entryContent = (now = () => new Date()) => async (): Promise<WorkshopDraftImportEntryContent> => ({
    environment: 'preview',
    scriptAuthoringEnabled: false,
    now,
  });

  function runImport(command: Parameters<typeof importWorkshopDraftEntries>[2], now?: () => Date) {
    return inTransaction((transaction) => importWorkshopDraftEntries(actor, transaction, command, {
      entryContent: entryContent(now),
    }));
  }

  async function seededDraft(test: ReturnType<typeof createTestOperations>) {
    const old = await test.upload(nativeRegex('old+', 'Old'));
    const created = await test.attach(old.uploadIntentId, 0, {
      kind: 'create', name: 'Old', enabled: true, localId: old.seed.localId,
    });
    return created.entryId;
  }

  it('replaces the old entries and attaches every upload in one Draft revision', async () => {
    const test = createTestOperations();
    const oldEntryId = await seededDraft(test);
    const first = await test.upload(nativeRegex('a+', 'First'));
    const second = await test.upload(nativeRegex('b+', 'Second'));

    const saved = await runImport(importCommand(1, [
      { uploadIntentId: first.uploadIntentId, ...first.seed },
      { uploadIntentId: second.uploadIntentId, ...second.seed, localId: null },
    ]));

    expect(saved).toMatchObject({ draftId, revision: 2, changed: true });
    const state = await draftState();
    expect(state.revision).toBe(2);
    expect(state.resourceEntryIds).toHaveLength(2);
    expect(state.resourceEntryIds).not.toContain(oldEntryId);
    for (const upload of [first, second]) {
      expect(await attachedIntent(upload.uploadIntentId)).toMatchObject({ state: 'attached', attached_draft_revision: 2 });
    }
    // The old resource lost its only reference; both new ones are bound once.
    expect((await objects()).map((object) => object.reference_count)).toEqual([0, 1, 1]);
  });

  it('leaves the Draft and its old entries untouched when one upload has expired', async () => {
    const startedAt = Date.now();
    let currentTime = new Date(startedAt);
    const test = createTestOperations({ now: () => currentTime });
    const oldEntryId = await seededDraft(test);
    const before = await draftState();
    const expired = await test.upload(nativeRegex('b+', 'Expired'));
    currentTime = new Date(startedAt + UPLOAD_LIFETIME_MS / 2);
    const fresh = await test.upload(nativeRegex('a+', 'Fresh'));
    // Past the first upload's deadline, within the second's.
    const attachedAt = new Date(startedAt + UPLOAD_LIFETIME_MS + 1);

    const failure = await runImport(importCommand(1, [
      { uploadIntentId: fresh.uploadIntentId, ...fresh.seed },
      { uploadIntentId: expired.uploadIntentId, ...expired.seed, localId: null },
    ]), () => attachedAt).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopAuthoringError);
    expect(failure).toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });
    expect(await draftState()).toEqual(before);
    expect(before.resourceEntryIds).toEqual([oldEntryId]);
    expect(await attachedIntent(fresh.uploadIntentId)).toMatchObject({ state: 'ready', attached_draft_revision: null });
    expect((await objects()).map((object) => object.reference_count)).toEqual([1, 0, 0]);
    expect(await attachedIntent(expired.uploadIntentId)).toMatchObject({ state: 'ready' });
  });

  it('refuses an upload of another Draft state without changing the Draft', async () => {
    const test = createTestOperations();
    await seededDraft(test);
    const before = await draftState();
    const upload = await test.upload(nativeRegex('a+', 'Fresh'));

    await expect(runImport(importCommand(1, [
      { uploadIntentId: upload.uploadIntentId, ...upload.seed },
      { uploadIntentId: uuidV7(), name: 'Missing', enabled: true, localId: null },
    ]))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_NOT_FOUND' });
    expect(await draftState()).toEqual(before);
    expect(await attachedIntent(upload.uploadIntentId)).toMatchObject({ state: 'ready' });
  });

  it('replays a committed import instead of attaching again', async () => {
    const test = createTestOperations();
    await seededDraft(test);
    const upload = await test.upload(nativeRegex('a+', 'Once'));
    const command = importCommand(1, [{ uploadIntentId: upload.uploadIntentId, ...upload.seed }]);

    const saved = await runImport(command);
    const after = await draftState();
    await expect(runImport(command)).resolves.toEqual(saved);
    expect(await draftState()).toEqual(after);
    expect(await attachedIntent(upload.uploadIntentId)).toMatchObject({ state: 'attached', attached_draft_revision: saved.revision });

    // A different command naming the attached upload is refused.
    await expect(runImport(importCommand(saved.revision, [{ uploadIntentId: upload.uploadIntentId, ...upload.seed, enabled: false }])))
      .rejects.toMatchObject({ code: 'UPLOAD_INTENT_STATE_CONFLICT' });
    expect(await draftState()).toEqual(after);

    const next = await test.upload(nativeRegex('b+', 'Next'));
    await test.attach(next.uploadIntentId, saved.revision, { kind: 'replace', entryId: after.resourceEntryIds[0]! });
    const current = await draftState();
    // Unlike single attachment, import replay is only valid at the saved revision.
    await expect(runImport(command)).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
    expect(await draftState()).toEqual(current);
  });
});
