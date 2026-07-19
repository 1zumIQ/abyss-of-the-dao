import { describe, expect, it } from '@jest/globals';

import { createBlankAuthoringDraft } from './blank-draft';
import {
  convertDraftEntry,
  convertDraftEntryCommandSchemaV1,
  createDraftEntry,
  createDraftEntryCommandSchemaV1,
  createPortraitVariant,
  deleteDraftEntry,
  deletePortraitVariant,
  reorderDraftEntries,
  updateDraftEntry,
  type DraftEntryIdentityFactory,
} from './entry-mutations';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const worldbookId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const characterId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abf';
const regexId = '01890d57-02d8-4cc1-98a1-123456789abc';
const variantId = 'variant_01890d57-02d8-7cc1-98a1-123456789ac0';

function identities(entryIds: readonly string[]): DraftEntryIdentityFactory {
  let index = 0;
  return {
    entryId: () => entryIds[index++] ?? worldbookId,
    regexId: () => regexId,
    variantId: () => variantId,
  };
}

describe('Draft entry mutation contracts', () => {
  it('uses versioned browser commands without platform identities', () => {
    expect(createDraftEntryCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 0, type: 'worldbook', label: '雪境' },
    }).success).toBe(true);
    expect(createDraftEntryCommandSchemaV1.parse({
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
    expect(createDraftEntryCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { draftId, expectedRevision: 0, type: 'worldbook', label: '雪境' },
    }).success).toBe(false);
  });

  it('creates all entry types with stable server identities and exact ordering', () => {
    const factory = identities([worldbookId, characterId, regexEntryId]);
    const worldbook = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      factory,
    );
    const character = createDraftEntry(
      worldbook.draft,
      { type: 'character', label: 'Xiaoguang' },
      factory,
    );
    const regex = createDraftEntry(
      character.draft,
      { type: 'regex', label: 'Status' },
      factory,
    );

    expect(worldbook.draft.entries[worldbookId]).toMatchObject({
      type: 'worldbook',
      content: { id: 0, comment: 'Lore' },
    });
    expect(character.draft.entries[characterId]).toMatchObject({
      type: 'character',
      content: { worldbook: { id: 1 }, displayName: 'Xiaoguang' },
    });
    expect(regex.draft.entries[regexEntryId]).toMatchObject({
      type: 'regex',
      content: { id: regexId, scriptName: 'Status' },
    });
    expect(regex.draft.ordering).toMatchObject({
      worldbookOrder: [worldbookId, characterId],
      regexOrder: [regexEntryId],
    });
  });

  it('updates author fields but rejects platform identity changes', () => {
    const created = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      identities([worldbookId]),
    );
    const entry = created.draft.entries[worldbookId];
    if (!entry || entry.type !== 'worldbook') throw new Error('Expected Worldbook fixture');

    expect(updateDraftEntry(created.draft, worldbookId, {
      ...entry,
      content: { ...entry.content, content: 'Updated' },
    }).entries[worldbookId]).toMatchObject({ content: { id: 0, content: 'Updated' } });
    expect(() => updateDraftEntry(created.draft, worldbookId, {
      ...entry,
      content: { ...entry.content, id: 9 },
    })).toThrow(expect.objectContaining({ code: 'ENTRY_IDENTITY_CHANGED' }));
    expect(() => updateDraftEntry(created.draft, worldbookId, {
      type: 'character',
      content: {
        displayName: 'Lore',
        worldbook: entry.content,
        portrait: null,
        portraitVariants: [],
      },
    })).toThrow(expect.objectContaining({ code: 'ENTRY_IDENTITY_CHANGED' }));
  });

  it('converts Worldbook and Character representations without changing stable identity', () => {
    const created = createDraftEntry(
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
        displayName: 'Xiaoguang',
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
      displayName: 'Xiaoguang',
    });
    expect(character.entries[worldbookId]).toMatchObject({
      type: 'character',
      content: {
        displayName: 'Xiaoguang',
        worldbook: { id: 0, comment: 'Lore' },
        portrait: null,
        portraitVariants: [],
      },
    });
    expect(character.ordering.worldbookOrder).toEqual([worldbookId]);

    const withVariant = createPortraitVariant(
      character,
      worldbookId,
      'Winter',
      identities([]),
    );
    const worldbook = convertDraftEntry(
      withVariant.draft,
      worldbookId,
      { targetType: 'worldbook' },
    );
    expect(worldbook.entries[worldbookId]).toMatchObject({
      type: 'worldbook',
      content: { id: 0, comment: 'Lore' },
    });
    expect(() => convertDraftEntry(worldbook, worldbookId, {
      targetType: 'worldbook',
    })).toThrow(expect.objectContaining({ code: 'ENTRY_CONVERSION_INVALID' }));
  });

  it('deletes entries without leaving stale ordering and validates reorders', () => {
    const factory = identities([worldbookId, characterId]);
    const first = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'One' },
      factory,
    );
    const second = createDraftEntry(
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

    const deleted = deleteDraftEntry(reordered, worldbookId);
    expect(deleted.entries).not.toHaveProperty(worldbookId);
    expect(deleted.ordering.worldbookOrder).toEqual([characterId]);
  });

  it('creates and deletes Character portrait variants with server IDs', () => {
    const created = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'character', label: 'Xiaoguang' },
      identities([characterId]),
    );
    const withVariant = createPortraitVariant(
      created.draft,
      characterId,
      'Winter',
      identities([]),
    );
    expect(withVariant.draft.entries[characterId]).toMatchObject({
      type: 'character',
      content: { portraitVariants: [{ id: variantId, label: 'Winter', image: null }] },
    });
    expect(deletePortraitVariant(
      withVariant.draft,
      characterId,
      variantId,
    ).entries[characterId]).toMatchObject({
      type: 'character',
      content: { portraitVariants: [] },
    });
  });

  it('rejects colliding numeric and Regex identities across a Draft', () => {
    const entryFactory = identities([worldbookId, characterId]);
    const first = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'One' },
      entryFactory,
    );
    const second = createDraftEntry(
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
    const regexOne = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'regex', label: 'One' },
      regexFactory,
    );
    expect(() => createDraftEntry(
      regexOne.draft,
      { type: 'regex', label: 'Two' },
      regexFactory,
    )).toThrow();
  });
});
