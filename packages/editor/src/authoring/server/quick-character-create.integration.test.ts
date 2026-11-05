import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { loadPublishedWorkshopRegistryCardCatalog, type WorkshopRegistryCardCatalogLoader } from '@daoyuan/registry/server/card-catalog';
import { workshopPackages, workshopPackageEntryIdentities } from '@daoyuan/database/workshop/schema';
import { workshopProfileUsage } from '@daoyuan/database/workshop/schema';
import { createWorkshopPGliteTestDatabase, type WorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

import { createWorkshopQuickCharacterDraft } from './quick-character-create';
import { createWorkshopPackageDraft } from './package-create';
import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { readAuthoringEditorPageBundle } from './editor-query';
import { readCurrentDraftSource } from './current-draft-source';
import { updateWorkshopDraftRelations } from './relation-mutation';
import {
  convertWorkshopDraftEntry,
  createWorkshopDraftEntry,
  deleteWorkshopDraftEntry,
  updateWorkshopDraftEntry,
  updateWorkshopDraftReadme,
} from './section-mutations';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const command = {
  schemaVersion: 1 as const,
  data: { clientRequestId: '01890d57-02d8-7cc1-98a1-123456789aab', characterName: '白雪' },
};
let testDatabase: WorkshopPGliteTestDatabase;

function transaction<Result>(run: (tx: WorkshopDatabaseTransaction) => Promise<Result>) {
  return testDatabase.execute((db) => db.transaction(run));
}

function catalog(versions: readonly string[] = ['1.0.0', '3.0.0', '2.0.0']) {
  return vi.fn<WorkshopRegistryCardCatalogLoader>(async () => {
    const snapshots = await loadPublishedWorkshopRegistryCardCatalog();
    const source = snapshots.find(({ manifest }) => manifest.components.some(({ id }) => (
      id === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop
    )));
    if (!source) throw new Error('Expected a published character injection fixture');
    return versions.map((coreVersion) => ({
      ...source,
      manifest: { ...source.manifest, coreVersion },
    }));
  });
}

async function create(loadCardCatalog = catalog()) {
  return transaction((tx) => createWorkshopQuickCharacterDraft(actor, tx, command, { loadCardCatalog }));
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await testDatabase.database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id, last_known_username, last_known_display_name
    ) values ('${actor.profileId}', 'dsk_v1_${'b'.repeat(64)}', '${actor.publisherId}', 'snow', 'Snow');
    insert into workshop_profile_usage (profile_id) values ('${actor.profileId}');
  `);
});
afterEach(async () => { await testDatabase.close(); });

describe('quick character creation persistence', () => {
  it('allows administrator relation maintenance through the normal single-character write path', async () => {
    const created = await create();
    const admin: WorkshopActor = {
      profileId: '01890d57-02d8-7cc1-98a1-123456789aac',
      publisherId: `pub_v1_${'c'.repeat(32)}`,
      status: 'active',
      roles: ['admin'],
    };
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id, last_known_username, last_known_display_name
      ) values ($1, $2, $3, 'admin', 'Admin')
    `, [admin.profileId, `dsk_v1_${'c'.repeat(64)}`, admin.publisherId]);
    const relations = {
      schemaVersion: 1 as const,
      data: {
        draftId: created.draftId, expectedRevision: 0,
        dependencies: { [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop]: '^4.0.0' },
        conflicts: { 'dlc:daoyuan.snow': '*' },
      },
    };
    const options = { relationCatalog: { areAvailableTargets: async () => true } };
    await expect(transaction((tx) => updateWorkshopDraftRelations(actor, tx, relations, options)))
      .rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(transaction((tx) => updateWorkshopDraftRelations(admin, tx, relations, options)))
      .resolves.toMatchObject({ revision: 1, changed: true });
    const bundle = await transaction((tx) => readAuthoringEditorPageBundle(
      tx, admin, created.draftId, { section: 'relations' },
      { validationCatalog: createDrizzleWorkshopValidationCatalogPort(() => 'quick-character-test') },
    ));
    expect(bundle).toMatchObject({ authoringMode: 'single_character', canManageRelations: true, editable: true });
    const source = await transaction((tx) => readCurrentDraftSource(tx, created.draftId));
    expect(source?.draft).toMatchObject({ dependencies: relations.data.dependencies, conflicts: relations.data.conflicts });
    await expect(transaction((tx) => createWorkshopDraftEntry(admin, tx, {
      schemaVersion: 1,
      data: { draftId: created.draftId, expectedRevision: 1, type: 'character', label: 'Extra' },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
  });

  it('resolves the default published catalog by the containing manifest core version', async () => {
    const created = await transaction((tx) => createWorkshopQuickCharacterDraft(actor, tx, command));
    const source = await transaction((tx) => readCurrentDraftSource(tx, created.draftId));
    const manifests = await loadPublishedWorkshopRegistryCardCatalog();
    const componentId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    const range = source!.draft.dependencies[componentId]!;
    const manifest = manifests.find(({ manifest: candidate }) => `^${candidate.coreVersion}` === range);
    expect(manifest?.manifest.components.some(({ id }) => id === componentId)).toBe(true);
  });
  it('persists the mode and entry identity, and replays the original draft without catalog access', async () => {
    const created = await create();
    const source = await transaction((tx) => readCurrentDraftSource(tx, created.draftId));
    expect(source?.draft.dependencies).toEqual({
      [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop]: '^3.0.0',
    });
    const [entryId, entry] = Object.entries(source!.draft.entries)[0]!;
    if (entry.type !== 'character') throw new Error('Expected character');
    await transaction((tx) => updateWorkshopDraftEntry(actor, tx, {
      schemaVersion: 1,
      data: {
        draftId: created.draftId, entryId, expectedRevision: 0,
        entry: { ...entry, content: {
          ...entry.content, worldbook: { ...entry.content.worldbook, content: '已编辑的角色正文' },
        } },
      },
    }));
    const unavailable = vi.fn<WorkshopRegistryCardCatalogLoader>(async () => { throw new Error('offline'); });
    const usageBefore = await transaction((tx) => tx.select().from(workshopProfileUsage));
    await expect(create(unavailable)).resolves.toEqual(created);
    expect(unavailable).not.toHaveBeenCalled();
    const reread = await transaction((tx) => readCurrentDraftSource(tx, created.draftId));
    expect(reread?.draft.entries[entryId]).toMatchObject({ content: { worldbook: { content: '已编辑的角色正文' } } });
    expect(await transaction((tx) => tx.select().from(workshopProfileUsage))).toEqual(usageBefore);
    const packages = await transaction((tx) => tx.select().from(workshopPackages));
    expect(packages).toHaveLength(1);
    expect(packages[0]).toMatchObject({ authoringMode: 'single_character', type: 'mod' });
    const bundle = await transaction((tx) => readAuthoringEditorPageBundle(tx, actor, created.draftId, { section: 'shell' }, {
      validationCatalog: createDrizzleWorkshopValidationCatalogPort(() => 'quick-character-test'),
    }));
    expect(bundle?.authoringMode).toBe('single_character');
    expect(bundle?.editor.package).not.toHaveProperty('authoringMode');
    const identities = await transaction((tx) => tx.select().from(workshopPackageEntryIdentities));
    expect(identities).toMatchObject([{ entryId: entryId.slice('entry_'.length), packageRecordId: created.packageRecordId }]);
  });

  it('rolls back unavailable initialization and accepts a later retry with the same request', async () => {
    await expect(create(catalog([]))).rejects.toMatchObject({ code: 'RELATION_TARGET_UNAVAILABLE' });
    expect(await transaction((tx) => tx.select().from(workshopPackages))).toHaveLength(0);
    const offline = vi.fn<WorkshopRegistryCardCatalogLoader>(async () => { throw new Error('offline'); });
    await expect(create(offline)).rejects.toThrow('offline');
    expect(await transaction((tx) => tx.select().from(workshopPackages))).toHaveLength(0);
    await expect(create()).resolves.toMatchObject({ revision: 0 });
  });

  it('accepts an uppercase request UUID and replays it with lowercase spelling', async () => {
    const created = await transaction((tx) => createWorkshopQuickCharacterDraft(actor, tx, {
      ...command,
      data: { ...command.data, clientRequestId: command.data.clientRequestId.toUpperCase() },
    }, { loadCardCatalog: catalog() }));
    await expect(create()).resolves.toEqual(created);
    expect(await transaction((tx) => tx.select().from(workshopPackages))).toHaveLength(1);
  });

  it('checks the current actor capability even when an earlier creation can be replayed', async () => {
    await create();
    await expect(transaction((tx) => createWorkshopQuickCharacterDraft(
      { ...actor, status: 'banned' }, tx, command,
    ))).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
  });

  it('rejects reuse for changed names or the ordinary creation command', async () => {
    await create();
    await expect(transaction((tx) => createWorkshopQuickCharacterDraft(actor, tx, {
      ...command, data: { ...command.data, characterName: '霜月' },
    }, { loadCardCatalog: catalog() }))).rejects.toMatchObject({ code: 'CREATE_REQUEST_CONFLICT' });
    await expect(transaction((tx) => createWorkshopPackageDraft(actor, tx, 'mod', {
      schemaVersion: 1,
      data: { clientRequestId: command.data.clientRequestId, displayName: '白雪', slug: 'snow' },
    }))).rejects.toMatchObject({ code: 'CREATE_REQUEST_CONFLICT' });
  });

  it('preserves the only character when callers try collection mutations through ordinary APIs', async () => {
    const created = await create();
    const source = await transaction((tx) => readCurrentDraftSource(tx, created.draftId));
    const entryId = Object.keys(source!.draft.entries)[0]!;
    const address = { draftId: created.draftId, expectedRevision: 0 };
    await expect(transaction((tx) => createWorkshopDraftEntry(actor, tx, {
      schemaVersion: 1, data: { ...address, type: 'character', label: '第二个角色' },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(transaction((tx) => deleteWorkshopDraftEntry(actor, tx, {
      schemaVersion: 1, data: { ...address, entryId },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(transaction((tx) => convertWorkshopDraftEntry(actor, tx, {
      schemaVersion: 1, data: { ...address, entryId, targetType: 'worldbook' },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(transaction((tx) => updateWorkshopDraftReadme(actor, tx, {
      schemaVersion: 1, data: { ...address, readme: '隐藏页面不能绕过精简编辑约束' },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    expect((await transaction((tx) => readCurrentDraftSource(tx, created.draftId)))?.revision).toBe(0);
  });

  it('keeps ordinary creation in full authoring mode', async () => {
    await transaction((tx) => createWorkshopPackageDraft(actor, tx, 'mod', {
      schemaVersion: 1,
      data: { clientRequestId: command.data.clientRequestId, displayName: 'Snow', slug: 'snow' },
    }));
    const [created] = await transaction((tx) => tx.select().from(workshopPackages));
    expect(created?.authoringMode).toBe('full');
  });
});
