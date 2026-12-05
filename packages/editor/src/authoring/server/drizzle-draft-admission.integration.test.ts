import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';

import { drizzleDraftAdmission as drafts } from './drizzle-draft-admission';

const ownerProfileId = '019b1022-8a8e-7a86-96e8-3d458ac3b001';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const fixtureId = (index: number) => `019b1022-8a8e-7a86-96e8-${index.toString(16).padStart(12, '0')}`;
const editable = { packageRecordId: fixtureId(0x10), workItemId: fixtureId(0x11), draftId: fixtureId(0x12) };
const other = { packageRecordId: fixtureId(0x20), workItemId: fixtureId(0x21), draftId: fixtureId(0x22) };
const draftData = authoringDraftDataSchema.parse({
  contentVersion: dymodTestContentVersion,
  openingPresets: {},
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'A small Workshop test package.',
  tags: [],
  dependencies: {},
  conflicts: {},
  entries: {},
  ordering: { openingPresetOrder: [], worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [] },
  readme: null,
  styles: {},
  assets: {},
});
const stored = encodeAuthoringDraftForStorage(draftData);

let testDatabase: WorkshopPGliteTestDatabase;

function transaction<T>(operation: (tx: WorkshopDatabaseTransaction) => Promise<T>) {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function seedDraft(target: typeof editable, slug: string) {
  await transaction(async (tx) => {
    await tx.insert(workshopPackages).values({
      packageRecordId: target.packageRecordId, type: 'mod', slug,
      ownerProfileId, publisherId, createdByProfileId: ownerProfileId,
    });
    await tx.insert(workshopPackageVersionWorkflows).values({
      workItemId: target.workItemId, packageRecordId: target.packageRecordId,
      status: 'draft', createdByProfileId: ownerProfileId,
    });
    await tx.insert(workshopAuthoringDrafts).values({
      draftId: target.draftId, workItemId: target.workItemId, revision: 3,
      contentEnvelope: stored.envelope, contentHash: stored.contentHash, payloadBytes: stored.payloadBytes,
      baseContentHash: stored.contentHash, basePayloadBytes: stored.payloadBytes,
      createdByProfileId: ownerProfileId, updatedByProfileId: ownerProfileId,
    });
  });
}

function freeze(target: typeof editable, change: Partial<{ revision: number; contentHash: string }> = {}) {
  return transaction((tx) => drafts.freezeDraft(tx, {
    draftId: target.draftId, revision: 3, contentHash: stored.contentHash, ...change,
  }));
}

/**
 * The database never moves a workflow out of draft without freezing its
 * Draft; with the workflow guards off, this builds that state anyway.
 */
async function leaveDraftWorkflow(target: typeof editable) {
  await testDatabase.database.exec(`
    alter table workshop_package_version_workflows disable trigger user;
    update workshop_package_version_workflows set status = 'awaiting_review'
    where work_item_id = '${target.workItemId}';
    alter table workshop_package_version_workflows enable trigger user;
  `);
}

/**
 * Soft-deletes the package as deleting a published package does; with the
 * package guards off, it need not be published first.
 */
async function deletePackage(target: typeof editable) {
  await testDatabase.database.exec(`
    alter table workshop_packages disable trigger user;
    update workshop_packages
    set first_published_at = now(), availability_revision = 1, availability_updated_at = now(),
      deleted_at = now(), deleted_by_profile_id = '${ownerProfileId}', updated_at = now()
    where package_record_id = '${target.packageRecordId}';
    alter table workshop_packages enable trigger user;
  `);
}

/**
 * Each way to lock an editable Draft after its package: from the located
 * Draft, or from the Draft and package an upload recorded.
 */
const editableLocks = {
  async lockEditableDraftWorkItem(
    tx: WorkshopDatabaseTransaction,
    target: typeof editable,
    packageRecordId = target.packageRecordId,
  ) {
    const located = await drafts.locateDraft(tx, target.draftId);
    const lockedPackage = await drafts.lockDraftPackage(tx, { packageRecordId });
    if (!located || !lockedPackage) throw new Error('Expected the Draft and its package');
    return drafts.lockEditableDraftWorkItem(tx, located, lockedPackage);
  },
  async lockEditableDraftOfPackage(
    tx: WorkshopDatabaseTransaction,
    target: typeof editable,
    packageRecordId = target.packageRecordId,
  ) {
    if (!await drafts.lockDraftPackage(tx, { packageRecordId })) throw new Error('Expected the package');
    return drafts.lockEditableDraftOfPackage(tx, { draftId: target.draftId, packageRecordId });
  },
};
const editableLockNames = Object.keys(editableLocks) as (keyof typeof editableLocks)[];

/**
 * Holds the Draft's row lock in a prepared transaction, which keeps it after
 * this single-connection database moves on, as another transaction would.
 */
async function holdDraftLock(target: typeof editable) {
  await testDatabase.database.exec(`
    begin;
    select draft_id from workshop_authoring_drafts
    where draft_id = '${target.draftId}' for update;
    prepare transaction 'held_draft';
  `);
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase({ preparedTransactions: true });
  await transaction((tx) => tx.insert(workshopPublisherProfiles).values({
    profileId: ownerProfileId, discordSubjectKey: `dsk_v1_${'1'.repeat(64)}`, publisherId,
    lastKnownUsername: 'owner', lastKnownDisplayName: 'Owner', publicDisplayName: 'Owner',
  }));
  await seedDraft(editable, 'snow');
  await seedDraft(other, 'frost');
});

afterEach(async () => { await testDatabase.close(); });

describe('Draft admission', () => {
  it('locks a located Draft under its package and reports its workflow and content', async () => {
    const locked = await transaction(async (tx) => {
      const located = await drafts.locateDraft(tx, editable.draftId);
      if (!located) throw new Error('Expected the Draft to be found');
      const lockedPackage = await drafts.lockDraftPackage(tx, located);
      if (!lockedPackage) throw new Error('Expected the package to be locked');
      return drafts.lockDraftWorkItem(tx, located, lockedPackage);
    });
    expect(locked).toMatchObject({
      workflow: { workItemId: editable.workItemId, status: 'draft', baseReleaseId: null },
      draft: { draftId: editable.draftId, revision: 3, contentHash: stored.contentHash, frozen: false },
    });
  });

  it('finds no Draft for an unknown identifier', async () => {
    await expect(transaction((tx) => drafts.locateDraft(tx, fixtureId(0x99)))).resolves.toBeNull();
  });

  it("reads the Draft's package", async () => {
    await expect(transaction((tx) => drafts.readDraftPackage(tx, editable.draftId))).resolves.toEqual({
      packageRecordId: editable.packageRecordId, packageType: 'mod', ownerProfileId,
    });
  });

  it.each([
    {
      operation: 'readDraftPackage',
      read: (tx: WorkshopDatabaseTransaction) => drafts.readDraftPackage(tx, editable.draftId),
    },
    {
      operation: 'lockDraftPackage',
      read: (tx: WorkshopDatabaseTransaction) => drafts.lockDraftPackage(tx, editable),
    },
  ])('$operation passes over a deleted package', async ({ read }) => {
    await deletePackage(editable);
    await expect(transaction(read)).resolves.toBeNull();
  });

  it.each(editableLockNames)('%s locks an editable Draft until its transaction ends', async (operation) => {
    await transaction(async (tx) => {
      expect(await editableLocks[operation](tx, editable)).toBe(true);
      // A prepared transaction keeps its locks after this single-connection database moves on.
      await tx.execute(sql`prepare transaction 'editable_lock'`);
    });
    try {
      await expect(transaction((tx) => drafts.tryLockEditableDrafts(tx, [editable.draftId])))
        .resolves.toEqual(new Set());
    } finally {
      await testDatabase.database.exec("rollback prepared 'editable_lock'");
    }
  });

  it.each([
    { state: 'a Submission froze it', change: (target: typeof editable) => freeze(target) },
    { state: 'its workflow left draft', change: leaveDraftWorkflow },
  ].flatMap((setup) => editableLockNames.map((operation) => ({ ...setup, operation }))))(
    '$operation passes over a Draft once $state',
    async ({ change, operation }) => {
      await change(editable);
      await expect(transaction((tx) => editableLocks[operation](tx, editable))).resolves.toBe(false);
    },
  );

  it.each(editableLockNames)('%s passes over a Draft under another package', async (operation) => {
    await expect(transaction((tx) => editableLocks[operation](tx, editable, other.packageRecordId)))
      .resolves.toBe(false);
  });

  it('materializes the current Draft content', async () => {
    const materialized = await transaction((tx) => drafts.readMaterializedDraft(tx, editable.draftId));
    expect(materialized.data).toMatchObject({ displayName: 'Snow', version: '1.0.0' });
  });

  it('freezes the Draft once at the revision and content it was admitted with', async () => {
    await expect(freeze(editable)).resolves.toBe(true);
    await expect(transaction((tx) => drafts.readDraftState(tx, editable.draftId))).resolves.toMatchObject({
      revision: 3, frozen: true,
    });
    await expect(freeze(editable)).resolves.toBe(false);
  });

  it.each([
    { change: 'a newer revision', stale: { revision: 2 } },
    { change: 'other content', stale: { contentHash: 'f'.repeat(64) } },
  ])('leaves the Draft editable when it was admitted at $change', async ({ stale }) => {
    await expect(freeze(editable, stale)).resolves.toBe(false);
    await expect(transaction((tx) => drafts.readDraftState(tx, editable.draftId))).resolves.toMatchObject({
      frozen: false,
    });
  });

  it.each([
    { state: 'a Submission froze it', change: (target: typeof editable) => freeze(target) },
    { state: 'its workflow left draft', change: leaveDraftWorkflow },
  ].flatMap((setup) => (['readEditableDraftIds', 'tryLockEditableDrafts'] as const).map((operation) => ({
    ...setup, operation,
  }))))('$operation passes over a Draft once $state', async ({ change, operation }) => {
    await change(other);
    await expect(transaction((tx) => drafts[operation](
      tx, [editable.draftId, other.draftId, fixtureId(0x99)],
    ))).resolves.toEqual(new Set([editable.draftId]));
  });

  it('skips an editable Draft another transaction holds', async () => {
    await holdDraftLock(other);
    try {
      await expect(transaction((tx) => drafts.tryLockEditableDrafts(
        tx, [editable.draftId, other.draftId],
      ))).resolves.toEqual(new Set([editable.draftId]));
    } finally {
      await testDatabase.database.exec("rollback prepared 'held_draft'");
    }
  });
});
