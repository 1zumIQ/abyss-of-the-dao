import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import { seedWorkshopProfileUsage, seedWorkshopPublisherProfile } from '@daoyuan/database/testing/workshop/fixtures';
import { beforeEach, describe, expect, it } from 'vitest';

import type { DraftEntryEdits } from '@daoyuan/editor/domain/entry-edits';
import { parseTavernJsonImport } from '@daoyuan/editor/domain/tavern-json-import';

import { readCurrentDraftSource } from './current-draft-source';
import { createWorkshopPackageDraft } from './package-create';
import { createWorkshopDraftSectionCommands } from './section-commands';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa', publisherId: `pub_v1_${'a'.repeat(32)}`, status: 'active', roles: [],
};
const unused = () => { throw new Error('Entry edits read no upload and no original'); };
const commands = createWorkshopDraftSectionCommands({
  uploadPatch: unused, scriptAuthoringEnabled: async () => true, deploymentEnvironment: () => 'preview',
  replacementOriginals: { read: unused, listTargets: unused },
});

let testDatabase: WorkshopPGliteTestDatabase;
const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();
const transaction = <Result>(run: (tx: WorkshopDatabaseTransaction) => Promise<Result>) => testDatabase.execute((db) => db.transaction(run));

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  await seedWorkshopPublisherProfile(testDatabase, {
    profileId: actor.profileId, publisherId: actor.publisherId, lastKnownUsername: 'snow', lastKnownDisplayName: 'Snow',
  });
  await seedWorkshopProfileUsage(testDatabase, { profileId: actor.profileId });
});

/** A Draft at revision 1 that holds `count` Worldbook entries. */
async function draftWithEntries(count: number) {
  const { draftId } = await transaction((tx) => createWorkshopPackageDraft(actor, tx, 'mod', {
    schemaVersion: 1, data: { clientRequestId: '01890d57-02d8-7cc1-98a1-123456789aab', displayName: 'Snow', slug: 'snow' },
  }));
  const { entries } = parseTavernJsonImport(JSON.stringify({
    entries: Object.fromEntries(Array.from({ length: count }, (_, uid) => [uid, { uid, comment: `Lore ${uid}`, content: `Original ${uid}` }])),
  }), { mode: 'append', existingEntries: [] });
  await transaction((tx) => commands.importEntries.invoke(actor, tx, {
    schemaVersion: 3, data: { draftId, expectedRevision: 0, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, mode: 'append', entries: [...entries] },
  }));
  const read = async () => (await transaction((tx) => runPromise(readCurrentDraftSource(tx, draftId))))!;
  const edit = (expectedRevision: number, edits: DraftEntryEdits) => transaction((tx) => commands.editEntries.invoke(actor, tx, {
    schemaVersion: 3,
    data: {
      draftId, expectedRevision, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      edits: edits.edits.map(({ entryId, patch }) => ({ entryId, patch: [...patch] })), deletedEntryIds: [...edits.deletedEntryIds],
    },
  }));
  return { entryIds: (await read()).draft.ordering.worldbookOrder, read, edit };
}

const rewrite = (entryId: string, value: string | number) => ({ entryId, patch: [{ op: 'replace' as const, path: '/content/worldbook/content', value }] });

describe('the entry edits command', () => {
  it('saves 62 changes and 50 deletions as one revision', async () => {
    const { entryIds, read, edit } = await draftWithEntries(120);
    const [changed, deleted, kept] = [entryIds.slice(0, 62), entryIds.slice(62, 112), entryIds.slice(112)];
    const before = await read();

    await expect(edit(1, { edits: changed.map((entryId) => rewrite(entryId, 'Rewritten')), deletedEntryIds: deleted }))
      .resolves.toMatchObject({ revision: 2, changed: true, issues: [] });

    const { draft, revision } = await read();
    expect(revision).toBe(2);
    expect(draft.ordering.worldbookOrder).toEqual([...changed, ...kept]);
    expect(new Set(Object.keys(draft.entries))).toEqual(new Set([...changed, ...kept]));
    for (const entryId of changed) expect(draft.entries[entryId]).toMatchObject({ content: { worldbook: { content: 'Rewritten' } } });
    for (const entryId of kept) expect(draft.entries[entryId]).toEqual(before.draft.entries[entryId]);
  });

  it('saves nothing when one entry is refused', async () => {
    const { entryIds: [first, second, third], read, edit } = await draftWithEntries(3);
    const before = await read();

    await expect(edit(1, { edits: [rewrite(first!, 'Rewritten'), rewrite(second!, 5)], deletedEntryIds: [third!] })).resolves.toMatchObject({
      revision: 1, changed: false, issues: [{ entryId: second, pointer: '/content/worldbook/content' }],
    });

    await expect(read()).resolves.toEqual(before);
  });

  it('refuses a revision that another tab replaced', async () => {
    const { entryIds: [first, second], read, edit } = await draftWithEntries(2);
    await edit(1, { edits: [rewrite(first!, 'Another tab')], deletedEntryIds: [] });

    await expect(edit(1, { edits: [rewrite(first!, 'Stale')], deletedEntryIds: [second!] }))
      .rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
    await expect(read()).resolves.toMatchObject({
      revision: 2, draft: { entries: { [first!]: { content: { worldbook: { content: 'Another tab' } } }, [second!]: {} } },
    });
  });
});
