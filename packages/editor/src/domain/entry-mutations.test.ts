import { attachCreatedResourceEntry } from './entry-resource-mutations';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { describe, expect, it } from 'vitest';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';

import { createBlankAuthoringDraft } from './blank-draft';
import {
  convertDraftEntry,
  convertDraftEntryCommandSchemaV1,
  createDraftEntry,
  updateDraftEntryMetadata,
  updateDraftEntryMetadataBodySchemaV3,
  createDraftEntryCommandSchema,
  deleteDraftEntries,
  disableDraftEntryRecursion,
  disableEntryRecursionCommandSchemaV1,
  reorderDraftEntries,
  updateDraftEntry,
  withEntryRecursionDisabled,
} from './entry-mutations';
import { type DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const worldbookId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const characterId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abf';
const regexId = '01890d57-02d8-4cc1-98a1-123456789abc';

function identities(entryIds: readonly string[]): DraftEntryIdentityFactory {
  let index = 0;
  return {
    entryId: () => entryIds[index++] ?? worldbookId,
    regexId: () => regexId,
  };
}


/** Inline entries come from their templates; Regex/script entries from an attached resource. */
function createTestEntry(
  current: Parameters<typeof createDraftEntry>[0],
  input: Parameters<typeof createDraftEntry>[1],
  factory: Parameters<typeof createDraftEntry>[2],
) {
  if (!isWorkshopEntryResourceKind(input.type)) return createDraftEntry(current, input, factory);
  return attachCreatedResourceEntry(current, {
    type: input.type,
    metadata: { name: input.label, enabled: true, localId: null },
    source: {
      kind: 'draft_private',
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789aff',
      blobId: `sha256:${'b'.repeat(64)}`,
      byteLength: 64,
    },
  }, factory);
}

describe('Draft entry mutation contracts', () => {
  it('rejects inline Regex/script bodies in every entry command version', () => {
    const draft = createBlankAuthoringDraft('Snow');
    const factory = identities([regexEntryId]);
    expect(() => createDraftEntry(draft, { type: 'regex', label: 'Status' }, factory))
      .toThrow(expect.objectContaining({ code: 'ENTRY_CONTENT_RESOURCE_REQUIRED' }));
    expect(() => createDraftEntry(draft, { type: 'script', label: 'Counter' }, factory))
      .toThrow(expect.objectContaining({ code: 'ENTRY_CONTENT_RESOURCE_REQUIRED' }));
    const withRegex = createTestEntry(draft, { type: 'regex', label: 'Status' }, factory).draft;
    expect(() => updateDraftEntryMetadata(withRegex, regexEntryId, { enabled: false })).not.toThrow();
    expect(updateDraftEntryMetadata(withRegex, regexEntryId, { name: 'Renamed' }).entries[regexEntryId])
      .toMatchObject({ name: 'Renamed', source: { blobId: `sha256:${'b'.repeat(64)}` } });
  });

  it('uses versioned browser commands without platform identities', () => {
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0, type: 'worldbook', label: '雪境' },
    }).success).toBe(true);
    expect(createDraftEntryCommandSchema.parse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'worldbook',
        label: '雪境',
        entryId: worldbookId,
      },
    })).toEqual({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0, type: 'worldbook', label: '雪境' },
    });
    // V1 keeps its meaning and cannot name a script; V2 names a script at entry-content 2.
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0, type: 'script', label: '状态栏' },
    }).success).toBe(false);
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 2,
      data: { draftId, expectedRevision: 0, contentVersion: 2, type: 'script', label: '状态栏' },
    }).success).toBe(true);
    for (const contentVersion of [undefined, 1, 4]) {
      expect(createDraftEntryCommandSchema.safeParse({
        schemaVersion: 2,
        data: { draftId, expectedRevision: 0, contentVersion, type: 'script', label: '状态栏' },
      }).success).toBe(false);
    }
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 2,
      data: {
        draftId,
        expectedRevision: 0,
        contentVersion: 2,
        type: 'character',
        label: 'c'.repeat(IMAGE_NAME_MAX_LENGTH + 1),
      },
    }).success).toBe(false);
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 3,
      data: { draftId, expectedRevision: 0, type: 'worldbook', label: '雪境' },
    }).success).toBe(false);
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'character',
        label: 'c'.repeat(IMAGE_NAME_MAX_LENGTH + 1),
      },
    }).success).toBe(false);
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'regex',
        label: 'r'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH),
      },
    }).success).toBe(true);
    expect(createDraftEntryCommandSchema.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'regex',
        label: 'r'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH + 1),
      },
    }).success).toBe(false);
  });

  it('creates all entry types with stable server identities and exact ordering', () => {
    const factory = identities([worldbookId, characterId, regexEntryId]);
    const worldbook = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      factory,
    );
    const character = createTestEntry(
      worldbook.draft,
      { type: 'character', label: 'Xiaoguang' },
      factory,
    );
    const regex = createTestEntry(
      character.draft,
      { type: 'regex', label: 'Status' },
      factory,
    );

    expect(worldbook.draft.entries[worldbookId]).toMatchObject({
      type: 'worldbook',
      content: {
        displayName: 'Lore',
        images: [],
        worldbook: {
          id: 0,
          comment: 'Lore',
          keys: [],
          extensions: {
            exclude_recursion: true,
            prevent_recursion: true,
          },
        },
      },
    });
    expect(character.draft.entries[characterId]).toMatchObject({
      type: 'character',
      content: {
        worldbook: {
          id: 1,
          keys: ['Xiaoguang'],
          extensions: {
            exclude_recursion: true,
            prevent_recursion: true,
          },
        },
        displayName: 'Xiaoguang',
        images: [],
      },
    });
    // A Regex entry is a reference; its server-owned local ID lives on it.
    expect(regex.draft.entries[regexEntryId]).toMatchObject({
      type: 'regex',
      localId: regexId,
      name: 'Status',
    });
    expect(regex.draft.ordering).toMatchObject({
      worldbookOrder: [worldbookId, characterId],
      regexOrder: [regexEntryId],
    });
  });

  it('deduplicates character defaults on conversion without changing other worldbook fields', () => {
    const created = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: '雪' },
      identities([worldbookId]),
    );
    const entry = created.draft.entries[worldbookId];
    if (!entry || entry.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
    const worldbook = {
      ...entry.content.worldbook,
      keys: ['Snow', '雪', 'snow', '雪', 'Snow'],
      secondary_keys: ['冬季'],
      content: '角色说明',
    };
    const draft = updateDraftEntry(created.draft, worldbookId, {
      ...entry, content: { ...entry.content, worldbook },
    });

    const converted = convertDraftEntry(draft, worldbookId, { targetType: 'character' });

    expect(converted.entries[worldbookId]).toEqual({
      type: 'character',
      content: {
        ...entry.content,
        worldbook: { ...worldbook, keys: ['Snow', '雪', 'snow'] },
      },
    });
    expect(draft.entries[worldbookId]).toMatchObject({ content: { worldbook } });
    const restored = convertDraftEntry(converted, worldbookId, { targetType: 'worldbook' });
    expect(convertDraftEntry(restored, worldbookId, { targetType: 'character' }))
      .toEqual(converted);
  });

  it('omits empty name defaults and preserves keywords when the list reaches its validation limit', () => {
    const created = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: '雪' },
      identities([worldbookId]),
    );
    const entry = created.draft.entries[worldbookId];
    if (!entry || entry.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
    const keys = Array.from({ length: 256 }, (_, index) => `关键词${index}`);
    for (const name of ['', '雪']) {
      const draft = updateDraftEntry(created.draft, worldbookId, {
        ...entry,
        content: {
          ...entry.content,
          displayName: name,
          worldbook: { ...entry.content.worldbook, keys },
        },
      });
      expect(convertDraftEntry(draft, worldbookId, { targetType: 'character' }).entries[worldbookId])
        .toMatchObject({ content: { worldbook: { keys: name ? [...keys, name] : keys } } });
    }
  });

  it('updates author fields but rejects platform identity changes', () => {
    const created = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      identities([worldbookId]),
    );
    const entry = created.draft.entries[worldbookId];
    if (!entry || entry.type !== 'worldbook') throw new Error('Expected Worldbook fixture');

    expect(updateDraftEntry(created.draft, worldbookId, {
      ...entry,
      content: {
        ...entry.content,
        worldbook: { ...entry.content.worldbook, content: 'Updated' },
      },
    }).entries[worldbookId]).toMatchObject({
      content: { worldbook: { id: 0, content: 'Updated' } },
    });
    expect(() => updateDraftEntry(created.draft, worldbookId, {
      ...entry,
      content: {
        ...entry.content,
        worldbook: { ...entry.content.worldbook, id: 9 },
      },
    })).toThrow(expect.objectContaining({ code: 'ENTRY_IDENTITY_CHANGED' }));
    expect(() => updateDraftEntry(created.draft, worldbookId, {
      type: 'character',
      content: {
        ...entry.content,
      },
    })).toThrow(expect.objectContaining({ code: 'ENTRY_IDENTITY_CHANGED' }));
  });

  it('converts Worldbook and Character representations without changing stable identity', () => {
    const created = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      identities([worldbookId]),
    );
    expect(convertDraftEntryCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        entryId: worldbookId,
        targetType: 'character',
      },
    }).success).toBe(true);
    expect(convertDraftEntryCommandSchemaV1.parse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        entryId: worldbookId,
        targetType: 'worldbook',
        displayName: 'not allowed',
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        entryId: worldbookId,
        targetType: 'worldbook',
      },
    });
    expect(convertDraftEntryCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: {
        draftId,
        expectedRevision: 0,
        entryId: worldbookId,
        targetType: 'worldbook',
      },
    }).success).toBe(false);

    const character = convertDraftEntry(created.draft, worldbookId, {
      targetType: 'character',
    });
    expect(character.entries[worldbookId]).toMatchObject({
      type: 'character',
      content: {
        displayName: 'Lore',
        worldbook: { id: 0, comment: 'Lore', keys: ['Lore'] },
        images: [],
      },
    });
    expect(character.ordering.worldbookOrder).toEqual([worldbookId]);

    const worldbook = convertDraftEntry(
      character,
      worldbookId,
      { targetType: 'worldbook' },
    );
    expect(worldbook.entries[worldbookId]).toMatchObject({
      type: 'worldbook',
      content: {
        displayName: 'Lore',
        images: [],
        worldbook: { id: 0, comment: 'Lore' },
      },
    });
    expect(() => convertDraftEntry(worldbook, worldbookId, {
      targetType: 'worldbook',
    })).toThrow(expect.objectContaining({ code: 'ENTRY_CONVERSION_INVALID' }));
  });

  it('deletes entries without leaving stale ordering and validates reorders', () => {
    const factory = identities([worldbookId, characterId]);
    const first = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'One' },
      factory,
    );
    const second = createTestEntry(
      first.draft,
      { type: 'character', label: 'Two' },
      factory,
    );
    const reordered = reorderDraftEntries(second.draft, {
      worldbookOrder: [characterId, worldbookId],
      regexOrder: [],
    });
    expect(reordered.ordering.worldbookOrder).toEqual([characterId, worldbookId]);
    expect(() => reorderDraftEntries(second.draft, {
      worldbookOrder: [worldbookId],
      regexOrder: [],
    })).toThrow(expect.objectContaining({ code: 'ENTRY_ORDER_INVALID' }));

    const deleted = deleteDraftEntries(reordered, [worldbookId]);
    expect(deleted.entries).not.toHaveProperty(worldbookId);
    expect(deleted.ordering.worldbookOrder).toEqual([characterId]);
  });

  it('preserves complete image metadata while converting between entity kinds', () => {
    const created = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'character', label: 'Xiaoguang' },
      identities([characterId]),
    );
    const character = created.draft.entries[characterId];
    if (!character || character.type !== 'character') throw new Error('Expected Character');
    const images = [{
      assetId: null,
      theme: 'winter',
      tags: ['snow', 'night'],
      comment: 'Winter costume',
    }];
    const withImage = updateDraftEntry(created.draft, characterId, {
      ...character,
      content: {
        ...character.content,
        images,
      },
    });
    const converted = convertDraftEntry(withImage, characterId, { targetType: 'worldbook' });
    expect(converted.entries[characterId]).toMatchObject({
      type: 'worldbook',
      content: {
        displayName: 'Xiaoguang',
        images,
      },
    });
    expect(convertDraftEntry(converted, characterId, { targetType: 'character' }).entries[characterId]).toEqual({
      type: 'character',
      content: { ...character.content, images },
    });
  });

  it('deletes selected entry types together and preserves survivor content and order', () => {
    const survivorId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac0';
    const lastSurvivorId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
    const factory = identities([
      worldbookId, survivorId, characterId, lastSurvivorId, regexEntryId,
    ]);
    let draft = createBlankAuthoringDraft('Snow');
    for (const type of ['worldbook', 'worldbook', 'character', 'worldbook', 'regex'] as const) {
      draft = createTestEntry(draft, { type, label: 'Snow entry' }, factory).draft;
    }
    const before = structuredClone(draft);

    const deleted = deleteDraftEntries(draft, [characterId, worldbookId, regexEntryId]);

    expect(deleted.entries).toEqual({
      [survivorId]: before.entries[survivorId],
      [lastSurvivorId]: before.entries[lastSurvivorId],
    });
    expect(deleted.ordering.worldbookOrder).toEqual([survivorId, lastSurvivorId]);
    expect(deleted.ordering.regexOrder).toEqual([]);
    expect(draft).toEqual(before);
  });

  it('rejects the complete deletion when any selected entry is missing', () => {
    const { draft } = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      identities([worldbookId]),
    );
    const before = structuredClone(draft);

    expect(() => deleteDraftEntries(draft, [worldbookId, characterId])).toThrow(
      expect.objectContaining({ code: 'ENTRY_NOT_FOUND' }),
    );
    expect(draft).toEqual(before);
  });

  it('closes recursion activation entry by entry without touching Regex entries', () => {
    const factory = identities([worldbookId, characterId, regexEntryId]);
    const worldbook = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      factory,
    );
    const character = createTestEntry(
      worldbook.draft,
      { type: 'character', label: 'Xiaoguang' },
      factory,
    );
    const regex = createTestEntry(
      character.draft,
      { type: 'regex', label: 'Status' },
      factory,
    );
    const openEntry = regex.draft.entries[worldbookId];
    if (!openEntry || openEntry.type !== 'worldbook') throw new Error('Expected Worldbook');
    const openCharacter = regex.draft.entries[characterId];
    if (!openCharacter || openCharacter.type !== 'character') throw new Error('Expected Character');
    const opened = updateDraftEntry(
      updateDraftEntry(regex.draft, worldbookId, {
        ...openEntry,
        content: {
          ...openEntry.content,
          worldbook: {
            ...openEntry.content.worldbook,
            extensions: {
              ...openEntry.content.worldbook.extensions,
              exclude_recursion: false,
            },
          },
        },
      }),
      characterId,
      {
        ...openCharacter,
        content: {
          ...openCharacter.content,
          worldbook: {
            ...openCharacter.content.worldbook,
            extensions: {
              ...openCharacter.content.worldbook.extensions,
              prevent_recursion: false,
            },
          },
        },
      },
    );

    const closed = withEntryRecursionDisabled(opened.entries[worldbookId]!);
    expect(closed).toMatchObject({
      content: {
        worldbook: {
          extensions: { exclude_recursion: true, prevent_recursion: true },
        },
      },
    });
    const closedCharacter = withEntryRecursionDisabled(opened.entries[characterId]!);
    expect(closedCharacter).toMatchObject({
      content: {
        worldbook: {
          extensions: { exclude_recursion: true, prevent_recursion: true },
        },
      },
    });
    expect(withEntryRecursionDisabled(closed)).toBe(closed);
    expect(withEntryRecursionDisabled(opened.entries[regexEntryId]!))
      .toBe(opened.entries[regexEntryId]);

    const result = disableDraftEntryRecursion(opened);
    expect(result.affectedEntryIds).toEqual([worldbookId, characterId]);
    expect(result.draft.entries[worldbookId]).toMatchObject({
      content: {
        worldbook: {
          extensions: { exclude_recursion: true, prevent_recursion: true },
        },
      },
    });
    expect(result.draft.entries[characterId]).toMatchObject({
      content: {
        worldbook: {
          extensions: { exclude_recursion: true, prevent_recursion: true },
        },
      },
    });
    expect(result.draft.entries[regexEntryId]).toBe(opened.entries[regexEntryId]);

    const alreadyClosed = disableDraftEntryRecursion(result.draft);
    expect(alreadyClosed.affectedEntryIds).toEqual([]);
    expect(alreadyClosed.draft).toBe(result.draft);
  });

  it('accepts versioned recursion-closure commands without entry identities', () => {
    expect(disableEntryRecursionCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0 },
    }).success).toBe(true);
    expect(disableEntryRecursionCommandSchemaV1.parse({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0, entryIds: [worldbookId] },
    })).toEqual({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0 },
    });
    expect(disableEntryRecursionCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { draftId, expectedRevision: 0 },
    }).success).toBe(false);
  });

  it('rejects colliding numeric and Regex identities across a Draft', () => {
    const entryFactory = identities([worldbookId, characterId]);
    const first = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'One' },
      entryFactory,
    );
    const second = createTestEntry(
      first.draft,
      { type: 'character', label: 'Two' },
      entryFactory,
    );
    const character = second.draft.entries[characterId];
    if (!character || character.type !== 'character') throw new Error('Expected Character');
    expect(() => updateDraftEntry(second.draft, characterId, {
      ...character,
      content: {
        ...character.content,
        worldbook: { ...character.content.worldbook, id: 0 },
      },
    })).toThrow();

    const regexFactory = identities([worldbookId, regexEntryId]);
    const regexOne = createTestEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'regex', label: 'One' },
      regexFactory,
    );
    expect(() => createTestEntry(
      regexOne.draft,
      { type: 'regex', label: 'Two' },
      regexFactory,
    )).toThrow();
  });
});

describe('Regex/script metadata names', () => {
  const body = (name: string) => ({
    schemaVersion: 3,
    data: { expectedRevision: 1, name, enabled: true },
  });

  it('admits every name a Draft reference admits, so an imported name still saves', () => {
    expect(updateDraftEntryMetadataBodySchemaV3.safeParse(body('')).success).toBe(true);
    expect(updateDraftEntryMetadataBodySchemaV3.safeParse(body(' Snow ')).success).toBe(true);
  });
});
