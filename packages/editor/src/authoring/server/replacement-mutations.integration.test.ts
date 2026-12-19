import { createDymodTestWorldbook, createTestReplacementRegex } from '@daoyuan/domain/mod-content/testing/fixtures';
import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import {
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
} from '@daoyuan/database/testing/workshop/fixtures';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createWorkshopPackageDraft } from './package-create';
import { readCurrentDraftSource } from './current-draft-source';
import { readAuthoringEntry, readAuthoringEntryList } from './section-read-query';
import {
  listWorkshopReplacementTargets,
  readWorkshopReplacementOriginal,
  type WorkshopReplacementOriginalRead,
  type WorkshopReplacementOriginalReader,
} from './replacement-originals';
import { createWorkshopDraftSectionCommands } from './section-commands';
import type { WorkshopEntryPatchOperation } from '@daoyuan/domain/entry-patch';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const { target, regexContent } = createTestReplacementRegex();
const originals: WorkshopReplacementOriginalReader = {
  async read({ ownerVersion, target: requested }): Promise<WorkshopReplacementOriginalRead> {
    if (ownerVersion !== '5.6.0' && ownerVersion !== '5.7.0') return { status: 'unavailable', reason: 'owner-version-unavailable' };
    if (requested.entryId === 'daoyuan.worldbook.snow') {
      return { status: 'available', kind: 'worldbook', content: {
        displayName: 'Snow', images: [], worldbook: { ...createDymodTestWorldbook(), content: 'An empty field.' },
      } };
    }
    if (requested.entryId !== target.entryId) return { status: 'unavailable', reason: 'target-missing' };
    return { status: 'available', kind: 'regex', content: { ...regexContent, replaceString: ownerVersion === '5.7.0' ? 'c' : 'b' } };
  },
  listTargets: async () => ({
    status: 'available', entries: [{ entryId: target.entryId, kind: 'regex', label: regexContent.scriptName }],
  }),
};

const entries = createWorkshopDraftSectionCommands({
  scriptAuthoringEnabled: async () => true, deploymentEnvironment: () => 'preview', replacementOriginals: originals,
});

let testDatabase: WorkshopPGliteTestDatabase;

function transaction<Result>(run: (tx: WorkshopDatabaseTransaction) => Promise<Result>) {
  return testDatabase.execute((db) => db.transaction(run));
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

async function draft() {
  return transaction((tx) => createWorkshopPackageDraft(actor, tx, 'mod', {
    schemaVersion: 1,
    data: { clientRequestId: '01890d57-02d8-7cc1-98a1-123456789aab', displayName: 'Snow', slug: 'snow' },
  }));
}

function createCommand(draftId: string, expectedRevision: number, patch: WorkshopEntryPatchOperation[] = []) {
  return {
    schemaVersion: 3 as const,
    data: {
      draftId, expectedRevision, contentVersion: 4 as const, ownerVersion: '5.6.0',
      entry: { operation: 'replace' as const, type: 'regex' as const, target, patch },
    },
  };
}

const checkAccess = (check: (actor: WorkshopActor, tx: WorkshopDatabaseTransaction) => Promise<void>) =>
  transaction(tx => check(actor, tx));

async function create(command: ReturnType<typeof createCommand>) {
  const save = await entries.createEntry.prepare(entries.createEntry.commandSchema.parse(command), checkAccess);
  return transaction(tx => save(actor, tx));
}

describe('replacement commands', () => {
  it('create a server-identified replacement without an ordering slot and update its checked patch', async () => {
    const { draftId } = await draft();
    const created = await create(createCommand(draftId, 0));
    expect(created).toMatchObject({ entryId: expect.stringMatching(/^entry_/u), revision: 1, changed: true });
    const command = createCommand(draftId, 1, [{ op: 'replace', path: '/disabled', value: false }]);
    const save = await entries.updateEntry.prepare(entries.updateEntry.commandSchema.parse({
      ...command, data: { ...command.data, entryId: created.entryId },
    }), checkAccess);
    const saved = await transaction(tx => save(actor, tx));
    expect(saved).toMatchObject({ revision: 2, changed: true });

    const source = await transaction((tx) => runPromise(readCurrentDraftSource(tx, draftId)));
    expect(source?.draft.entries[created.entryId]).toEqual({
      type: 'regex', operation: 'replace', target, patch: [{ op: 'replace', path: '/disabled', value: false }],
    });
    expect(source?.draft.ordering.regexOrder).toEqual([]);

    const list = await transaction((tx) => readAuthoringEntryList(tx, actor, draftId));
    expect(list?.entries).toEqual([{ entryId: created.entryId, type: 'regex', operation: 'replace', target }]);
    const read = await transaction((tx) => readAuthoringEntry(tx, actor, { draftId, entryId: created.entryId }));
    expect(read?.entry).toMatchObject({ operation: 'replace', target });
  });

  it('keeps a text-only replacement through the Draft slice and rejects a mismatched authoring version', async () => {
    const { draftId } = await draft();
    const entry = {
      type: 'worldbook', operation: 'replace', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' },
      textPatch: {
        baseVersion: '5.6.0',
        baseHash: 'sha256:33854b93dbe38ddffe201c011bcf9344785b10fed1aaf998b4a15a0b1fc7fc96',
        diff: '@@ -0,0 +1 @@\n+Fresh snow.\n',
      },
    };
    const saveAt = async (ownerVersion: string) => {
      const save = await entries.createEntry.prepare(entries.createEntry.commandSchema.parse({
        schemaVersion: 3, data: { draftId, expectedRevision: 0, contentVersion: 5, ownerVersion, entry },
      }), checkAccess);
      return transaction(tx => save(actor, tx));
    };
    await expect(saveAt('5.7.0')).rejects.toMatchObject({ code: 'REPLACEMENT_PATCH_INVALID' });
    const { entryId } = await saveAt('5.6.0');
    const source = await transaction(tx => runPromise(readCurrentDraftSource(tx, draftId)));
    expect(source?.draft.entries[entryId]).toEqual(entry);
  });

  it('checks the patch on the exact original the author edited', async () => {
    const { draftId } = await draft();
    const command = createCommand(draftId, 0, [{ op: 'test', path: '/replaceString', value: 'c' }]);
    await expect(create(command)).rejects.toMatchObject({ code: 'REPLACEMENT_PATCH_INVALID' });
    await expect(create({ ...command, data: { ...command.data, ownerVersion: '5.7.0' } })).resolves.toMatchObject({ revision: 1 });
    await expect(create(createCommand(draftId, 1, [
      { op: 'replace', path: '/scriptName', value: 'Renamed' },
    ]))).rejects.toMatchObject({ code: 'REPLACEMENT_PATCH_INVALID', check: { reason: 'replacement_identity_changed' } });
  });

  it('rejects an unavailable original before the mutation', async () => {
    const { draftId } = await draft();
    const command = createCommand(draftId, 0);
    await expect(create({ ...command, data: { ...command.data, ownerVersion: '9.9.9' } }))
      .rejects.toMatchObject({ code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE' });
  });

  it('rejects a stale replacement before reading external content', async () => {
    const { draftId } = await draft();
    const commands = createWorkshopDraftSectionCommands({
      scriptAuthoringEnabled: async () => true, deploymentEnvironment: () => 'preview',
      replacementOriginals: { ...originals, read: async () => { throw new Error('Unexpected external read'); } },
    });
    await expect(commands.createEntry.prepare(createCommand(draftId, 1), check => transaction(tx => check(actor, tx))))
      .rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
  });

  it('applies the script authoring switch to a built-in script before saving', async () => {
    const { draftId } = await draft();
    const entryId = 'daoyuan.script.wiki';
    const scripts: WorkshopReplacementOriginalReader = {
      ...originals,
      read: async () => ({ status: 'available', kind: 'script', content: {
        name: 'Wiki', enabled: false, content: 'const x = 1;', info: '', data: {},
        button: { enabled: false, buttons: [] }, export_with: { data: true, button: true },
      } }),
    };
    const commands = createWorkshopDraftSectionCommands({
      scriptAuthoringEnabled: async () => false, deploymentEnvironment: () => 'preview', replacementOriginals: scripts,
    });
    const command = commands.createEntry.commandSchema.parse({
      schemaVersion: 3, data: { ...createCommand(draftId, 0).data, entry: { operation: 'replace', type: 'script', target: { packageId: 'daoyuan.core', entryId }, patch: [] } },
    });
    await expect(commands.createEntry.prepare(command, checkAccess))
      .rejects.toMatchObject({ code: 'SCRIPT_AUTHORING_UNAVAILABLE' });
  });

  it('fail closed through the section commands until the App connects originals', async () => {
    const { draftId } = await draft();
    const commands = createWorkshopDraftSectionCommands({
      scriptAuthoringEnabled: async () => true,
      deploymentEnvironment: () => 'preview',
    });
    const command = commands.createEntry.commandSchema.parse(createCommand(draftId, 0));
    await expect(commands.createEntry.prepare(command, checkAccess))
      .rejects.toMatchObject({ code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE' });
  });
});

describe('replacement original reads', () => {
  it('read one exact original and list the additions an owner version offers', async () => {
    await expect(readWorkshopReplacementOriginal(actor, {
      packageId: 'daoyuan.core', entryId: target.entryId, ownerVersion: '5.7.0',
    }, originals)).resolves.toEqual({ target, ownerVersion: '5.7.0', kind: 'regex', content: { ...regexContent, replaceString: 'c' } });
    await expect(listWorkshopReplacementTargets(actor, {
      ownerId: 'daoyuan.core', ownerVersion: '5.6.0',
    }, originals)).resolves.toEqual({
      ownerId: 'daoyuan.core',
      ownerVersion: '5.6.0',
      entries: [{ entryId: target.entryId, kind: 'regex', label: 'Workshop slot 1' }],
    });
  });

  it('reports an invalid published original as unavailable', async () => {
    const broken: WorkshopReplacementOriginalReader = {
      ...originals, read: async () => ({ status: 'unavailable', reason: 'content-invalid' }),
    };
    await expect(readWorkshopReplacementOriginal(actor, {
      packageId: 'daoyuan.core', entryId: target.entryId, ownerVersion: '5.6.0',
    }, broken)).rejects.toMatchObject({ code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE', check: { reason: 'replacement_content_invalid' } });
  });
});
