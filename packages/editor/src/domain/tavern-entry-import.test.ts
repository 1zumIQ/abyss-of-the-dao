import { describe, expect, it } from 'vitest';

import { authoringDraftDataSchemaV3 } from '@daoyuan/domain/mod-content';

import { createBlankAuthoringDraft } from './blank-draft';
import {
  createDraftEntry,
  importDraftEntries,
  importDraftEntriesCommandSchema,
  type DraftEntryIdentityFactory,
} from './entry-mutations';
import {
  parseTavernJsonImport,
  type TavernJsonImportEntryCandidateV2,
} from './tavern-json-import';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const existingWorldbookEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const existingRegexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
const importedEntryA = 'entry_01890d57-02d8-7cc1-98a1-123456789abf';
const importedEntryB = 'entry_01890d57-02d8-7cc1-98a1-123456789ac0';
const existingRegexId = '123e4567-e89b-42d3-a456-426614174000';
const reassignedRegexId = '123e4567-e89b-42d3-a456-426614174001';

function identities(
  entryIds: readonly string[],
  regexIds: readonly string[] = [reassignedRegexId],
): DraftEntryIdentityFactory {
  let entryIndex = 0;
  let regexIndex = 0;
  return {
    entryId: () => entryIds[entryIndex++] ?? importedEntryA,
    regexId: () => regexIds[regexIndex++] ?? reassignedRegexId,
  };
}

function importCandidates(source: unknown): readonly TavernJsonImportEntryCandidateV2[] {
  const preview = parseTavernJsonImport(JSON.stringify(source), {
    mode: 'replace',
    existingEntries: [],
  });
  if (!preview.canImport) throw new Error('Expected valid Tavern import fixture');
  return preview.entries;
}

function currentDraft() {
  const worldbook = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Existing lore' },
    identities([existingWorldbookEntryId]),
  );
  const regex = createDraftEntry(
    worldbook.draft,
    { type: 'regex', label: 'Existing regex' },
    identities([existingRegexEntryId], [existingRegexId]),
  );
  return authoringDraftDataSchemaV3.parse({
    ...regex.draft,
    readme: '# Keep me',
    styles: { 'assets/winter.css': '.snow {}' },
    ordering: {
      ...regex.draft.ordering,
      styleOrder: ['assets/winter.css'],
    },
  });
}

describe('Tavern entry import mutation', () => {
  it('defines one bounded versioned command without accepting platform entry IDs', () => {
    const candidate = importCandidates({
      id: existingRegexId,
      scriptName: 'Imported',
      findRegex: 'snow',
      placement: [2],
    })[0];
    if (!candidate) throw new Error('Expected Regex candidate');

    expect(importDraftEntriesCommandSchema.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 4,
        mode: 'append',
        entries: [{ ...candidate, entryId: importedEntryA }],
      },
    }).success).toBe(false);
    expect(importDraftEntriesCommandSchema.parse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 4,
        mode: 'append',
        entries: [candidate],
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 4,
        mode: 'append',
        entries: [candidate],
      },
    });
    expect(importDraftEntriesCommandSchema.safeParse({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 4, mode: 'append', entries: [] },
    }).success).toBe(false);
  });

  it('appends in source order, preserves free UIDs, and reassigns collisions', () => {
    const current = currentDraft();
    const candidates = importCandidates({
      entries: {
        0: { uid: 0, comment: 'Conflicting', content: 'A' },
        7: { uid: 7, comment: 'Stable', content: 'B' },
      },
    });

    const imported = importDraftEntries(
      current,
      { mode: 'append', entries: candidates },
      identities([importedEntryA, importedEntryB]),
    );

    expect(imported.createdEntryIds).toEqual([importedEntryA, importedEntryB]);
    expect(imported.deletedEntryIds).toEqual([]);
    expect(imported.draft.ordering.worldbookOrder).toEqual([
      existingWorldbookEntryId,
      importedEntryA,
      importedEntryB,
    ]);
    expect(imported.draft.entries[importedEntryA]).toMatchObject({
      type: 'worldbook',
      content: { worldbook: { id: 1, comment: 'Conflicting' } },
    });
    expect(imported.draft.entries[importedEntryB]).toMatchObject({
      type: 'worldbook',
      content: { worldbook: { id: 7, comment: 'Stable' } },
    });
    expect(imported.draft.readme).toBe('# Keep me');
    expect(imported.draft.styles).toEqual({ 'assets/winter.css': '.snow {}' });
  });

  it('allows another entry after importing the largest supported Tavern UID', () => {
    const imported = importDraftEntries(
      currentDraft(),
      {
        mode: 'append',
        entries: importCandidates({
          entries: {
            [Number.MAX_SAFE_INTEGER]: {
              uid: Number.MAX_SAFE_INTEGER,
              comment: 'Imported lore',
              content: 'Keep this imported content.',
            },
          },
        }),
      },
      identities([importedEntryA]),
    );
    expect(authoringDraftDataSchemaV3.safeParse(imported.draft).success).toBe(true);

    const created = createDraftEntry(
      imported.draft,
      { type: 'worldbook', label: 'New lore' },
      identities([importedEntryB]),
    );

    expect(authoringDraftDataSchemaV3.safeParse(created.draft).success).toBe(true);
    expect(created.draft.entries[importedEntryA]).toEqual(imported.draft.entries[importedEntryA]);
    expect(created.draft.entries[importedEntryB]).toMatchObject({
      content: { worldbook: { id: 1 } },
    });
    expect(created.draft.ordering.worldbookOrder).toEqual([
      existingWorldbookEntryId, importedEntryA, importedEntryB,
    ]);
  });

  it('keeps Tavern memo whitespace without producing an invalid Draft display name', () => {
    const current = createBlankAuthoringDraft('Snow');
    const candidates = importCandidates({
      entries: {
        51: {
          uid: 51,
          comment: '人物详情: 楚瑶 ',
          content: '人物设定',
        },
      },
    });

    const imported = importDraftEntries(
      current,
      { mode: 'append', entries: candidates },
      identities([importedEntryA]),
    );

    expect(imported.draft.entries[importedEntryA]).toMatchObject({
      type: 'worldbook',
      content: {
        displayName: '人物详情: 楚瑶',
        worldbook: { comment: '人物详情: 楚瑶 ' },
      },
    });
    expect(authoringDraftDataSchemaV3.safeParse(imported.draft).success).toBe(true);
  });

  it('replaces only entries and ordering while resolving duplicate Regex IDs', () => {
    const current = currentDraft();
    const candidates = importCandidates([
      {
        id: existingRegexId,
        scriptName: 'First',
        findRegex: 'a',
        placement: [2],
      },
      {
        id: existingRegexId,
        scriptName: 'Second',
        findRegex: 'b',
        placement: [3],
      },
    ]);

    const imported = importDraftEntries(
      current,
      { mode: 'replace', entries: candidates },
      identities([importedEntryA, importedEntryB], [reassignedRegexId]),
    );

    expect(imported.deletedEntryIds).toEqual([
      existingWorldbookEntryId,
      existingRegexEntryId,
    ]);
    expect(imported.createdEntryIds).toEqual([importedEntryA, importedEntryB]);
    expect(imported.draft.ordering).toEqual({
      openingPresetOrder: [],
      worldbookOrder: [],
      regexOrder: [importedEntryA, importedEntryB],
      styleOrder: ['assets/winter.css'],
      scriptOrder: [],
    });
    expect(imported.draft.entries[importedEntryA]).toMatchObject({
      type: 'regex',
      content: { id: existingRegexId, scriptName: 'First' },
    });
    expect(imported.draft.entries[importedEntryB]).toMatchObject({
      type: 'regex',
      content: { id: reassignedRegexId, scriptName: 'Second' },
    });
    expect(imported.draft.readme).toBe('# Keep me');
    expect(imported.draft.styles).toEqual({ 'assets/winter.css': '.snow {}' });
  });

  it('fails before exposing a partial Draft when a generated identity collides', () => {
    const current = currentDraft();
    const before = structuredClone(current);
    const candidates = importCandidates({
      entries: { 4: { uid: 4, comment: 'Imported', content: 'Lore' } },
    });

    expect(() => importDraftEntries(
      current,
      { mode: 'append', entries: candidates },
      identities([existingWorldbookEntryId]),
    )).toThrow(expect.objectContaining({ code: 'ENTRY_IDENTITY_CHANGED' }));
    expect(current).toEqual(before);
  });
});
