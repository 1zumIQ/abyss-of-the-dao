import {
  WorkshopAuthoringError,
  type CreatedPackageDraft,
} from '@/modules/authoring/domain';
import type { DraftEntryV1 } from '@/modules/content/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleAuthoringPersistence } from './drizzle-persistence';
import type { MutateAuthoringDraftRecord } from './persistence';
import {
  createWorkshopAuthoringService,
  type WorkshopAuthoringService,
} from './service';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const otherProfileId = '01890d57-02d8-7cc1-98a1-123456789abb';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const dlcPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const dlcWorkItemId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const dlcDraftId = '01890d57-02d8-7cc1-98a1-123456789ac2';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac3';
const otherEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac4';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'c'.repeat(32)}`;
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
const createCommand = {
  schemaVersion: 1,
  data: { displayName: 'Snow', slug: 'snow' },
};

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];
let service: WorkshopAuthoringService<WorkshopDatabaseTransaction>;
let persistence: ReturnType<typeof createDrizzleAuthoringPersistence>;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values
      (
        '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
      ),
      (
        '${otherProfileId}', 'dsk_v1_${'d'.repeat(64)}', '${otherPublisherId}',
        'rain', 'Rain'
      );
    insert into workshop_profile_usage (profile_id) values
      ('${profileId}'), ('${otherProfileId}');
  `);
  const generatedIds = [
    packageRecordId,
    workItemId,
    draftId,
    entryId.slice('entry_'.length),
  ][Symbol.iterator]();
  persistence = createDrizzleAuthoringPersistence();
  service = createWorkshopAuthoringService(
    persistence,
    () => generatedIds.next().value!,
  );
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((db) => db.transaction(operation));
}

async function createInitialDraft(): Promise<CreatedPackageDraft> {
  return inTransaction((transaction) => service.createMod(actor, transaction, createCommand));
}

async function readDraft() {
  return inTransaction((transaction) => service.getDraft(actor, transaction, {
    schemaVersion: 1,
    data: { draftId },
  }));
}

function mutateDraft<Result>(record: MutateAuthoringDraftRecord<Result>) {
  const mutation = persistence.mutateDraft;
  if (!mutation) throw new Error('Drizzle authoring persistence must support trusted mutations');
  return inTransaction((transaction) => mutation(transaction, record));
}

function createRegexDraftEntry(): DraftEntryV1 {
  return {
    type: 'regex',
    content: {
      id: '550e8400-e29b-41d4-a716-446655440000',
      scriptName: 'Snow',
      disabled: false,
      runOnEdit: false,
      findRegex: '/snow/gi',
      trimStrings: [],
      replaceString: 'Snow',
      placement: [1],
      substituteRegex: 0,
      minDepth: null,
      maxDepth: null,
      markdownOnly: false,
      promptOnly: false,
    },
  };
}

describe('Drizzle Workshop authoring persistence', () => {
  it('creates the actor-owned package, workflow, blank Draft and quota atomically', async () => {
    await expect(createInitialDraft()).resolves.toEqual({
      packageRecordId,
      packageId: `mod:${publisherId}.snow`,
      workItemId,
      draftId,
      revision: 0,
    });
    await expect(readDraft()).resolves.toMatchObject({
      packageRecordId,
      revision: 0,
      migrated: false,
      draft: { version: '1.0.0', displayName: 'Snow' },
    });
    const usage = await database.query<{ mutable_draft_bytes: bigint }>(
      'select mutable_draft_bytes from workshop_profile_usage where profile_id = $1',
      [profileId],
      { rowMode: 'object' },
    );
    expect(Number(usage.rows[0]?.mutable_draft_bytes)).toBeGreaterThan(0);
  });

  it('lists only owned MODs while current admins also see DLC drafts', async () => {
    await createInitialDraft();
    const dlcIds = [dlcPackageRecordId, dlcWorkItemId, dlcDraftId][Symbol.iterator]();
    const dlcService = createWorkshopAuthoringService(
      createDrizzleAuthoringPersistence(),
      () => dlcIds.next().value!,
    );
    await inTransaction((transaction) => dlcService.createDlc(
      { ...actor, roles: ['admin'] },
      transaction,
      { schemaVersion: 1, data: { displayName: 'Official', slug: 'official' } },
    ));

    await expect(inTransaction((transaction) => service.listPackages(actor, transaction, {
      schemaVersion: 1,
      data: {},
    }))).resolves.toHaveLength(1);
    await expect(inTransaction((transaction) => service.listPackages(
      { ...actor, roles: ['admin'] },
      transaction,
      { schemaVersion: 1, data: {} },
    ))).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ packageType: 'mod', displayName: 'Snow' }),
      expect.objectContaining({ packageType: 'dlc', displayName: 'Official' }),
    ]));
  });

  it('updates content and quota with one revision CAS', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    const saved = await inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: { ...loaded.draft, summary: 'Updated' },
      },
    }));
    expect(saved).toMatchObject({ draftId, revision: 1, changed: true });

    const current = await readDraft();
    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: current.draft,
      },
    }))).rejects.toMatchObject({
      code: 'DRAFT_REVISION_CONFLICT',
    } satisfies Partial<WorkshopAuthoringError>);

    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: { ...loaded.draft, summary: 'Stale' },
      },
    }))).rejects.toMatchObject({
      code: 'DRAFT_REVISION_CONFLICT',
    } satisfies Partial<WorkshopAuthoringError>);
  });

  it('invokes a trusted reducer only after the locked revision matches', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    await inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: { ...loaded.draft, summary: 'Advance the revision' },
      },
    }));

    let reducerCalls = 0;
    await expect(mutateDraft({
      actor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        reducerCalls += 1;
        return {
          draft: currentDraft,
          identityDelta: { createdEntryIds: [], deletedEntryIds: [] },
          result: undefined,
        };
      },
    })).resolves.toEqual({ ok: false, code: 'DRAFT_REVISION_CONFLICT' });
    expect(reducerCalls).toBe(0);
  });

  it('creates and deletes entry content with atomic identity, quota and revision updates', async () => {
    await createInitialDraft();
    const initialUsage = await database.query<{ mutable_draft_bytes: bigint }>(
      'select mutable_draft_bytes from workshop_profile_usage where profile_id = $1',
      [profileId],
      { rowMode: 'object' },
    );

    const created = await mutateDraft({
      actor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        return {
          draft: {
            ...currentDraft,
            entries: { ...currentDraft.entries, [entryId]: createRegexDraftEntry() },
            ordering: {
              ...currentDraft.ordering,
              regexOrder: [...currentDraft.ordering.regexOrder, entryId],
            },
          },
          identityDelta: { createdEntryIds: [entryId], deletedEntryIds: [] },
          result: { entryId },
        };
      },
    });
    expect(created).toMatchObject({
      ok: true,
      value: {
        savedDraft: { draftId, revision: 1, changed: true },
        result: { entryId },
      },
    });

    const afterCreate = await database.query<{
      payload_bytes: bigint;
      mutable_draft_bytes: bigint;
    }>(`
      select draft.payload_bytes, usage.mutable_draft_bytes
      from workshop_authoring_drafts draft
      cross join workshop_profile_usage usage
      where draft.draft_id = $1 and usage.profile_id = $2
    `, [draftId, profileId], { rowMode: 'object' });
    expect(Number(afterCreate.rows[0]?.mutable_draft_bytes)).toBe(
      Number(afterCreate.rows[0]?.payload_bytes),
    );
    expect(Number(afterCreate.rows[0]?.mutable_draft_bytes)).toBeGreaterThan(
      Number(initialUsage.rows[0]?.mutable_draft_bytes),
    );
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities where entry_id = $1',
      [entryId.slice('entry_'.length)],
    )).resolves.toMatchObject({ rows: [{ entry_id: entryId.slice('entry_'.length) }] });

    const deleted = await mutateDraft({
      actor,
      draftId,
      expectedRevision: 1,
      reduce(currentDraft) {
        return {
          draft: {
            ...currentDraft,
            entries: Object.fromEntries(
              Object.entries(currentDraft.entries).filter(([currentEntryId]) => (
                currentEntryId !== entryId
              )),
            ),
            ordering: {
              ...currentDraft.ordering,
              regexOrder: currentDraft.ordering.regexOrder.filter((currentEntryId) => (
                currentEntryId !== entryId
              )),
            },
          },
          identityDelta: { createdEntryIds: [], deletedEntryIds: [entryId] },
          result: { deletedEntryId: entryId },
        };
      },
    });
    expect(deleted).toMatchObject({
      ok: true,
      value: {
        savedDraft: { draftId, revision: 2, changed: true },
        result: { deletedEntryId: entryId },
      },
    });

    const afterDelete = await database.query<{
      payload_bytes: bigint;
      mutable_draft_bytes: bigint;
    }>(`
      select draft.payload_bytes, usage.mutable_draft_bytes
      from workshop_authoring_drafts draft
      cross join workshop_profile_usage usage
      where draft.draft_id = $1 and usage.profile_id = $2
    `, [draftId, profileId], { rowMode: 'object' });
    expect(Number(afterDelete.rows[0]?.mutable_draft_bytes)).toBe(
      Number(afterDelete.rows[0]?.payload_bytes),
    );
    expect(Number(afterDelete.rows[0]?.mutable_draft_bytes)).toBe(
      Number(initialUsage.rows[0]?.mutable_draft_bytes),
    );
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities where entry_id = $1',
      [entryId.slice('entry_'.length)],
    )).resolves.toMatchObject({ rows: [{ entry_id: entryId.slice('entry_'.length) }] });
  });

  it('rolls back when a trusted mutation omits its entry identity delta', async () => {
    await createInitialDraft();
    await expect(mutateDraft({
      actor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        return {
          draft: {
            ...currentDraft,
            entries: { ...currentDraft.entries, [entryId]: createRegexDraftEntry() },
            ordering: { ...currentDraft.ordering, regexOrder: [entryId] },
          },
          identityDelta: { createdEntryIds: [], deletedEntryIds: [] },
          result: undefined,
        };
      },
    })).rejects.toThrow('entry identity delta does not match');
    await expect(readDraft()).resolves.toMatchObject({ revision: 0, draft: { entries: {} } });
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities',
    )).resolves.toMatchObject({ rows: [] });
  });

  it('rejects generic entry identity additions and deletions', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: {
          ...loaded.draft,
          entries: { ...loaded.draft.entries, [otherEntryId]: createRegexDraftEntry() },
          ordering: {
            ...loaded.draft.ordering,
            regexOrder: [otherEntryId],
          },
        },
      },
    }))).rejects.toMatchObject({ code: 'SERVER_OWNED_DRAFT_FIELD_CHANGED' });

    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: {
          ...loaded.draft,
          dependencies: { 'daoyuan.core': '^5.2.0' },
        },
      },
    }))).rejects.toMatchObject({ code: 'SERVER_OWNED_DRAFT_FIELD_CHANGED' });

    await mutateDraft({
      actor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        return {
          draft: {
            ...currentDraft,
            entries: { ...currentDraft.entries, [entryId]: createRegexDraftEntry() },
            ordering: { ...currentDraft.ordering, regexOrder: [entryId] },
          },
          identityDelta: { createdEntryIds: [entryId], deletedEntryIds: [] },
          result: undefined,
        };
      },
    });
    const withEntry = await readDraft();
    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        draft: {
          ...withEntry.draft,
          entries: {},
          ordering: { ...withEntry.draft.ordering, regexOrder: [] },
        },
      },
    }))).rejects.toMatchObject({ code: 'SERVER_OWNED_DRAFT_FIELD_CHANGED' });
  });

  it('allows only the dedicated mutation to convert Worldbook and Character entries', async () => {
    await createInitialDraft();
    await inTransaction((transaction) => service.createEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'worldbook',
        label: 'Lore',
      },
    }));
    const loaded = await readDraft();
    const worldbook = loaded.draft.entries[entryId];
    if (!worldbook || worldbook.type !== 'worldbook') throw new Error('Expected Worldbook');

    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        draft: {
          ...loaded.draft,
          entries: {
            ...loaded.draft.entries,
            [entryId]: {
              type: 'character',
              content: {
                displayName: 'Xiaoguang',
                worldbook: worldbook.content,
                portrait: null,
                portraitVariants: [],
              },
            },
          },
        },
      },
    }))).rejects.toMatchObject({ code: 'SERVER_OWNED_DRAFT_FIELD_CHANGED' });

    await expect(inTransaction((transaction) => service.convertEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        entryId,
        targetType: 'character',
        displayName: 'Xiaoguang',
      },
    }))).resolves.toMatchObject({ revision: 2, changed: true });
    await expect(readDraft()).resolves.toMatchObject({
      revision: 2,
      draft: {
        entries: {
          [entryId]: {
            type: 'character',
            content: { displayName: 'Xiaoguang', worldbook: { id: 0 } },
          },
        },
      },
    });

    await expect(inTransaction((transaction) => service.convertEntry(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, expectedRevision: 2, entryId, targetType: 'worldbook' },
    }))).resolves.toMatchObject({ revision: 3, changed: true });
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities where entry_id = $1',
      [entryId.slice('entry_'.length)],
    )).resolves.toMatchObject({ rows: [{ entry_id: entryId.slice('entry_'.length) }] });
  });

  it('does not disclose or mutate another publisher\'s Draft', async () => {
    await createInitialDraft();
    await expect(inTransaction((transaction) => service.getDraft(otherActor, transaction, {
      schemaVersion: 1,
      data: { draftId },
    }))).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });

    const loaded = await readDraft();
    await expect(inTransaction((transaction) => service.saveDraft(otherActor, transaction, {
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0, draft: loaded.draft },
    }))).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });

    let reducerCalls = 0;
    await expect(mutateDraft({
      actor: otherActor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        reducerCalls += 1;
        return {
          draft: currentDraft,
          identityDelta: { createdEntryIds: [], deletedEntryIds: [] },
          result: undefined,
        };
      },
    })).resolves.toEqual({ ok: false, code: 'DRAFT_NOT_FOUND' });
    expect(reducerCalls).toBe(0);
  });

  it('rejects generic writes to server-owned asset bindings', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
    const blobId = `sha256:${'f'.repeat(64)}`;
    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: {
          ...loaded.draft,
          assets: {
            [assetId]: {
              label: 'Snow',
              path: 'assets/snow.webp',
              blobId,
              source: {
                kind: 'draft_private',
                privateObjectId: '01890d57-02d8-7cc1-98a1-123456789aba',
                blobId,
              },
            },
          },
        },
      },
    }))).rejects.toMatchObject({ code: 'SERVER_OWNED_DRAFT_FIELD_CHANGED' });
  });

  it('rolls back an over-quota save without advancing revision', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    await expect(inTransaction((transaction) => service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        draft: { ...loaded.draft, readme: 'x'.repeat(8 * 1024 * 1024) },
      },
    }))).rejects.toMatchObject({ code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED' });

    const result = await database.query<{ revision: bigint; summary: string }>(`
      select revision, content_envelope -> 'data' ->> 'summary' as summary
      from workshop_authoring_drafts where draft_id = $1
    `, [draftId], { rowMode: 'object' });
    expect(Number(result.rows[0]?.revision)).toBe(0);
    expect(result.rows[0]?.summary).toBe('');
  });

  it('hard-deletes an unpublished aggregate, reclaims quota and releases the slug', async () => {
    await createInitialDraft();
    const before = await readDraft();
    await expect(inTransaction((transaction) => service.deleteUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
    ))).resolves.toEqual({
      packageRecordId,
      releasedSlug: true,
      reclaimedDraftBytes: expect.any(Number),
    });
    await expect(database.query('select 1 from workshop_packages')).resolves.toMatchObject({
      rows: [],
    });
    const usage = await database.query<{ mutable_draft_bytes: bigint }>(
      'select mutable_draft_bytes from workshop_profile_usage where profile_id = $1',
      [profileId],
      { rowMode: 'object' },
    );
    expect(Number(usage.rows[0]?.mutable_draft_bytes)).toBe(0);

    const replacementIds = [packageRecordId, workItemId, draftId][Symbol.iterator]();
    const replacement = createWorkshopAuthoringService(
      createDrizzleAuthoringPersistence(),
      () => replacementIds.next().value!,
    );
    await expect(inTransaction((transaction) => replacement.createMod(
      actor,
      transaction,
      createCommand,
    ))).resolves.toMatchObject({ packageId: before.packageId });
  });

  it('refuses to hard-delete a package once first publication is recorded', async () => {
    await createInitialDraft();
    await database.exec(`
      update workshop_packages
      set first_published_at = '2026-07-18T00:00:00Z'
      where package_record_id = '${packageRecordId}';
    `);
    await expect(inTransaction((transaction) => service.deleteUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
    ))).rejects.toMatchObject({ code: 'PACKAGE_ALREADY_PUBLISHED' });
    const packages = await database.query<{ count: bigint }>(
      'select count(*)::bigint as count from workshop_packages',
      [],
      { rowMode: 'object' },
    );
    expect(Number(packages.rows[0]?.count)).toBe(1);
  });
});
