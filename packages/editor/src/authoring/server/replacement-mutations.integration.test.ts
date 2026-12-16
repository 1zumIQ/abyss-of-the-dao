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
  createInMemoryWorkshopReplacementOriginalReader,
  listWorkshopReplacementTargets,
  readWorkshopReplacementOriginal,
  type WorkshopReplacementOriginalReader,
} from './replacement-originals';
import { createWorkshopDraftSectionCommands } from './section-commands';
import { createWorkshopDraftReplacement, updateWorkshopDraftReplacement } from './section-mutations';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_slot_1' } as const;
const regexContent = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  scriptName: 'Workshop slot 1',
  disabled: true,
  runOnEdit: false,
  findRegex: '/a/g',
  trimStrings: [],
  replaceString: 'b',
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: false,
  promptOnly: false,
};
const originals = createInMemoryWorkshopReplacementOriginalReader({
  'daoyuan.core': {
    '5.6.0': {
      [target.entryId]: { kind: 'regex', content: regexContent },
      'daoyuan.regex.patched_elsewhere': { replacement: true },
    },
    '5.7.0': {
      [target.entryId]: { kind: 'regex', content: { ...regexContent, replaceString: 'c' } },
    },
  },
}) as WorkshopReplacementOriginalReader<WorkshopDatabaseTransaction>;

const options = { originals, scriptAuthoringEnabled: async () => true };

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

function createCommand(draftId: string, expectedRevision: number, patch: unknown[] = []) {
  return {
    schemaVersion: 1 as const,
    data: {
      draftId, expectedRevision, contentVersion: 4 as const, type: 'regex' as const, target,
      ownerVersion: '5.6.0', patch: patch as never,
    },
  };
}

describe('replacement commands', () => {
  it('create a server-identified replacement without an ordering slot and update its checked patch', async () => {
    const { draftId } = await draft();
    const created = await transaction((tx) => createWorkshopDraftReplacement(actor, tx, createCommand(draftId, 0), {
      ...options,
      generateEntryId: () => '019f7920-0000-7000-8000-0000000000aa',
    }));
    expect(created).toMatchObject({ entryId: 'entry_019f7920-0000-7000-8000-0000000000aa', revision: 1, changed: true });

    const saved = await transaction((tx) => updateWorkshopDraftReplacement(actor, tx, {
      schemaVersion: 1,
      data: {
        draftId, entryId: created.entryId, expectedRevision: 1, contentVersion: 4, target, ownerVersion: '5.6.0',
        patch: [{ op: 'replace', path: '/disabled', value: false }],
      },
    }, options));
    expect(saved).toMatchObject({ revision: 2, changed: true });

    const source = await transaction((tx) => runPromise(readCurrentDraftSource(tx, draftId)));
    expect(source?.draft.entries[created.entryId]).toEqual({
      type: 'regex', operation: 'replace', target, patch: [{ op: 'replace', path: '/disabled', value: false }],
    });
    expect(source?.draft.ordering.regexOrder).toEqual([]);

    const list = await transaction((tx) => readAuthoringEntryList(tx, actor, draftId));
    expect(list?.entries).toEqual([{ entryId: created.entryId, type: 'regex', operation: 'replace', target, order: 0 }]);
    const read = await transaction((tx) => readAuthoringEntry(tx, actor, { draftId, entryId: created.entryId }));
    expect(read?.entry).toMatchObject({ operation: 'replace', target });
  });

  it('check the patch against the exact original the author edited', async () => {
    const { draftId } = await draft();
    await expect(transaction((tx) => createWorkshopDraftReplacement(actor, tx, createCommand(draftId, 0, [
      { op: 'test', path: '/replaceString', value: 'c' },
    ]), options))).rejects.toMatchObject({ code: 'REPLACEMENT_PATCH_INVALID' });
    await expect(transaction((tx) => createWorkshopDraftReplacement(actor, tx, {
      ...createCommand(draftId, 0, [{ op: 'test', path: '/replaceString', value: 'c' }]),
      data: { ...createCommand(draftId, 0).data, ownerVersion: '5.7.0', patch: [{ op: 'test', path: '/replaceString', value: 'c' }] },
    }, options))).resolves.toMatchObject({ revision: 1 });
    await expect(transaction((tx) => createWorkshopDraftReplacement(actor, tx, createCommand(draftId, 1, [
      { op: 'replace', path: '/scriptName', value: 'Renamed' },
    ]), options))).rejects.toMatchObject({ code: 'REPLACEMENT_PATCH_INVALID', check: { reason: 'replacement_identity_changed' } });
  });

  it('reject an unavailable original, another kind and a stale revision', async () => {
    const { draftId } = await draft();
    await expect(transaction((tx) => createWorkshopDraftReplacement(actor, tx, {
      ...createCommand(draftId, 0),
      data: { ...createCommand(draftId, 0).data, ownerVersion: '9.9.9' },
    }, options))).rejects.toMatchObject({ code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE' });
    await expect(transaction((tx) => createWorkshopDraftReplacement(actor, tx, {
      ...createCommand(draftId, 0),
      data: { ...createCommand(draftId, 0).data, target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.patched_elsewhere' } },
    }, options))).rejects.toMatchObject({
      code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE',
      check: { reason: 'replacement_target_is_replacement' },
    });
    await expect(transaction((tx) => createWorkshopDraftReplacement(actor, tx, createCommand(draftId, 3), options)))
      .rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
  });

  it('applies the script authoring switch to a built-in script before saving', async () => {
    const { draftId } = await draft();
    const entryId = 'daoyuan.script.wiki';
    const scripts = createInMemoryWorkshopReplacementOriginalReader({
      'daoyuan.core': { '5.6.0': { [entryId]: { kind: 'script', content: {
        name: 'Wiki', enabled: false, content: 'const x = 1;', info: '', data: {},
        button: { enabled: false, buttons: [] }, export_with: { data: true, button: true },
      } } } },
    });
    const commands = createWorkshopDraftSectionCommands({
      scriptAuthoringEnabled: async () => false, deploymentEnvironment: () => 'preview', replacementOriginals: scripts,
    });
    const command = commands.createReplacement.commandSchema.parse({
      schemaVersion: 1, data: { ...createCommand(draftId, 0).data, type: 'script', target: { packageId: 'daoyuan.core', entryId }, patch: [] },
    });
    await expect(transaction(tx => commands.createReplacement.invoke(actor, tx, command)))
      .rejects.toMatchObject({ code: 'SCRIPT_AUTHORING_UNAVAILABLE' });
  });

  it('fail closed through the section commands until the App connects originals', async () => {
    const { draftId } = await draft();
    const commands = createWorkshopDraftSectionCommands({
      scriptAuthoringEnabled: async () => true,
      deploymentEnvironment: () => 'preview',
    });
    const command = commands.createReplacement.commandSchema.parse(createCommand(draftId, 0));
    await expect(transaction((tx) => commands.createReplacement.invoke(actor, tx, command)))
      .rejects.toMatchObject({ code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE' });
  });
});

describe('replacement original reads', () => {
  it('read one exact original and list the additions an owner version offers', async () => {
    await expect(transaction((tx) => readWorkshopReplacementOriginal(actor, tx, {
      packageId: 'daoyuan.core', entryId: target.entryId, ownerVersion: '5.7.0',
    }, originals))).resolves.toEqual({ target, ownerVersion: '5.7.0', kind: 'regex', content: { ...regexContent, replaceString: 'c' } });
    await expect(transaction((tx) => listWorkshopReplacementTargets(actor, tx, {
      ownerId: 'daoyuan.core', ownerVersion: '5.6.0',
    }, originals))).resolves.toEqual({
      ownerId: 'daoyuan.core',
      ownerVersion: '5.6.0',
      entries: [{ entryId: target.entryId, kind: 'regex', label: 'Workshop slot 1' }],
    });
  });

  it('fail closed on content that is not published content of its kind', async () => {
    const broken = createInMemoryWorkshopReplacementOriginalReader({
      'daoyuan.core': { '5.6.0': { [target.entryId]: { kind: 'regex', content: { scriptName: 'x' } } } },
    });
    await expect(transaction((tx) => readWorkshopReplacementOriginal(actor, tx, {
      packageId: 'daoyuan.core', entryId: target.entryId, ownerVersion: '5.6.0',
    }, broken))).rejects.toMatchObject({ code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE', check: { reason: 'replacement_content_invalid' } });
  });
});
