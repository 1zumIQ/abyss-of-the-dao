import { beforeEach, describe, expect, it } from 'vitest';

import { updateDraftEntryBodySchema } from '@daoyuan/editor/domain/entry-mutations';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopPackages, workshopPackageEntryIdentities } from '@daoyuan/database/workshop/schema';
import { workshopProfileUsage } from '@daoyuan/database/workshop/schema';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import { inLoggedTransaction, type QueryLogEntry } from '@daoyuan/database/testing/workshop/query-log';
import {
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
} from '@daoyuan/database/testing/workshop/fixtures';

import { createWorkshopQuickCharacterDraft } from './quick-character-create';
import { createWorkshopPackageDraft } from './package-create';
import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { readAuthoringEditorPageBundle, readAuthoringEditorPages } from './editor-query';
import { readCurrentDraftSource } from './current-draft-source';
import { updateWorkshopDraftRelations } from './relation-mutation';
import {
  convertWorkshopDraftEntry,
  createWorkshopDraftEntry,
  deleteWorkshopDraftEntry,
  updateWorkshopDraftEntry,
  updateWorkshopDraftReadme,
} from './section-mutations';
import { runPromise } from '@daoyuan/effect-kit/run';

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

function create() {
  return transaction((tx) => createWorkshopQuickCharacterDraft(actor, tx, command));
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  await seedWorkshopPublisherProfile(testDatabase, {
    profileId: actor.profileId, publisherId: actor.publisherId,
    lastKnownUsername: 'snow', lastKnownDisplayName: 'Snow',
  });
  await seedWorkshopProfileUsage(testDatabase, { profileId: actor.profileId });
});
describe('quick character creation persistence', () => {
  it('allows administrator relation maintenance through the normal single-character write path', async () => {
    const created = await create();
    const admin: WorkshopActor = {
      profileId: '01890d57-02d8-7cc1-98a1-123456789aac',
      publisherId: `pub_v1_${'c'.repeat(32)}`,
      status: 'active',
      roles: ['admin'],
    };
    await seedWorkshopPublisherProfile(testDatabase, {
      profileId: admin.profileId, publisherId: admin.publisherId,
      lastKnownUsername: 'admin', lastKnownDisplayName: 'Admin',
    });
    const relations = {
      schemaVersion: 1 as const,
      data: {
        draftId: created.draftId, expectedRevision: 0,
        dependencies: { [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId]: '^5.6.0' },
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
    expect(bundle).toMatchObject({ authoringMode: 'single_character', redirectSection: null, editable: true });
    const ownerBundle = await transaction((tx) => readAuthoringEditorPageBundle(
      tx, actor, created.draftId, { section: 'relations' },
      { validationCatalog: createDrizzleWorkshopValidationCatalogPort(() => 'quick-character-test') },
    ));
    expect(ownerBundle).toMatchObject({ section: 'relations', redirectSection: 'basic' });
    const source = await transaction((tx) => runPromise(readCurrentDraftSource(tx, created.draftId)));
    expect(source?.draft).toMatchObject({ dependencies: relations.data.dependencies, conflicts: relations.data.conflicts });
    await expect(transaction((tx) => createWorkshopDraftEntry(admin, tx, {
      schemaVersion: 1,
      data: { draftId: created.draftId, expectedRevision: 1, type: 'character', label: 'Extra' },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
  });

  it.each(['entries', 'readme', 'assets', 'relations', 'opening-presets'] as const)(
    'redirects the hidden %s section to basic without reading its content',
    async (section) => {
      const created = await create();
      const entries: QueryLogEntry[] = [];
      const bundle = await inLoggedTransaction(testDatabase.database, entries, (tx) => (
        readAuthoringEditorPageBundle(tx, actor, created.draftId, { section }, {
          validationCatalog: createDrizzleWorkshopValidationCatalogPort(() => 'quick-character-test'),
        })
      ));
      expect(bundle).toEqual({ section, authoringMode: 'single_character', redirectSection: 'basic' });
      expect(entries.filter(({ query }) => query.includes('workshop_authoring_draft_slices'))).toEqual([]);
    },
  );

  it('reads the Draft once for the shell and the selected section in one snapshot', async () => {
    const { draftId } = await create();
    const entries: QueryLogEntry[] = [];
    const pages = await inLoggedTransaction(testDatabase.database, entries, (tx) => readAuthoringEditorPages(
      tx, actor, draftId, [{ section: 'shell' }, { section: 'basic' }],
      { validationCatalog: createDrizzleWorkshopValidationCatalogPort(() => 'quick-character-test') },
    ));
    expect(pages).toMatchObject([{ section: 'shell', editor: { draft: { draftId } } }, { section: 'basic', editable: true }]);
    expect(entries.filter(({ query }) => query.includes('from "workshop_authoring_drafts"')
      && query.includes('join "workshop_packages"'))).toHaveLength(1);
  });

  it('persists the mode and entry identity, and replays the edited draft', async () => {
    const created = await create();
    const source = await transaction((tx) => runPromise(readCurrentDraftSource(tx, created.draftId)));
    expect(source?.draft.dependencies).toEqual({});
    const [entryId, entry] = Object.entries(source!.draft.entries)[0]!;
    if (entry.type !== 'character' || entry.operation !== 'add') throw new Error('Expected character addition');
    const edit = updateDraftEntryBodySchema.parse({
      schemaVersion: 3,
      data: {
        expectedRevision: 0, contentVersion: 5,
        entry: { ...entry, content: {
          ...entry.content, mvuScope: 'plot', injection: { beautyRankings: false }, worldbook: { ...entry.content.worldbook, content: '已编辑的角色正文' },
        } },
      },
    });
    await transaction((tx) => updateWorkshopDraftEntry(actor, tx, {
      ...edit, data: { ...edit.data, draftId: created.draftId, entryId },
    }));
    const usageBefore = await transaction((tx) => tx.select().from(workshopProfileUsage));
    await expect(create()).resolves.toEqual(created);
    const reread = await transaction((tx) => runPromise(readCurrentDraftSource(tx, created.draftId)));
    expect(reread?.draft.entries[entryId]).toMatchObject({ content: {
      displayName: '白雪', mvuScope: 'plot', injection: { beautyRankings: false }, worldbook: { keys: ['白雪'], content: '已编辑的角色正文' },
    } });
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

  it('accepts an uppercase request UUID and replays it with lowercase spelling', async () => {
    const created = await transaction((tx) => createWorkshopQuickCharacterDraft(actor, tx, {
      ...command,
      data: { ...command.data, clientRequestId: command.data.clientRequestId.toUpperCase() },
    }));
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
    }))).rejects.toMatchObject({ code: 'CREATE_REQUEST_CONFLICT' });
    await expect(transaction((tx) => createWorkshopPackageDraft(actor, tx, 'mod', {
      schemaVersion: 1,
      data: { clientRequestId: command.data.clientRequestId, displayName: '白雪', slug: 'snow' },
    }))).rejects.toMatchObject({ code: 'CREATE_REQUEST_CONFLICT' });
  });

  it('preserves the only character when callers try collection mutations through ordinary APIs', async () => {
    const created = await create();
    const source = await transaction((tx) => runPromise(readCurrentDraftSource(tx, created.draftId)));
    const entryId = Object.keys(source!.draft.entries)[0]!;
    const address = { draftId: created.draftId, expectedRevision: 0 };
    await expect(transaction((tx) => createWorkshopDraftEntry(actor, tx, {
      schemaVersion: 1, data: { ...address, type: 'character', label: '第二个角色' },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(transaction((tx) => runPromise(deleteWorkshopDraftEntry(actor, tx, {
      schemaVersion: 1, data: { ...address, entryId },
    })))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(transaction((tx) => runPromise(convertWorkshopDraftEntry(actor, tx, {
      schemaVersion: 1, data: { ...address, entryId, targetType: 'worldbook' },
    })))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(transaction((tx) => updateWorkshopDraftReadme(actor, tx, {
      schemaVersion: 1, data: { ...address, readme: '隐藏页面不能绕过精简编辑约束' },
    }))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    expect((await transaction((tx) => runPromise(readCurrentDraftSource(tx, created.draftId))))?.revision).toBe(0);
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
