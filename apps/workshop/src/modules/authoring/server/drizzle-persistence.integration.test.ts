import {
  WorkshopAuthoringError,
  type CreatedPackageDraft,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleAuthoringPersistence } from './drizzle-persistence';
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
  const generatedIds = [packageRecordId, workItemId, draftId][Symbol.iterator]();
  service = createWorkshopAuthoringService(
    createDrizzleAuthoringPersistence(),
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
