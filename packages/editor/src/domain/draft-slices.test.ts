import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { createBlankAuthoringDraft } from './blank-draft';
import { createDraftEntry } from './entry-mutations';
import { isWorkshopEntityAddition } from '@daoyuan/domain/entry-content/facts';

import { authoringDraftDataSchema, type AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import {
  applyAuthoringDraftSlices,
  authoringDraftSliceCodec,
  authoringDraftSliceData,
  parseAuthoringDraftSlice,
} from '@daoyuan/domain/mod-content/draft-slices';

describe('authoring draft slice compatibility', () => {
  it('reads frozen v1 slice envelopes and parses the shipped slice values', () => {
    // Frozen bytes of the shipped v1 slice writer; the current reader must
    // keep accepting them and parse their values with the shared field shapes.
    const frozenV1BasicSliceEnvelope = '{"schemaVersion":1,"data":{"present":true,"value":{"version":"1.0.0","displayName":"示例包名","summary":"示例简介","tags":[]}}}';
    const basic = decodeFrozenBytes(authoringDraftSliceCodec, frozenV1BasicSliceEnvelope);
    expect(basic).toEqual({
      schemaVersion: 4,
      data: { present: true, value: { version: '1.0.0', displayName: '示例包名', summary: '示例简介', tags: [] } },
    });
    expect(parseAuthoringDraftSlice({ kind: 'basic', itemKey: '' }, basic.data)).toEqual({
      kind: 'basic',
      itemKey: '',
      present: true,
      value: { version: '1.0.0', displayName: '示例包名', summary: '示例简介', tags: [] },
    });

    const frozenV1OrderingSliceEnvelope = '{"schemaVersion":1,"data":{"present":true,"value":{"worldbookOrder":[],"regexOrder":[],"styleOrder":[]}}}';
    const ordering = decodeFrozenBytes(authoringDraftSliceCodec, frozenV1OrderingSliceEnvelope);
    // Untagged shipped values are entry-content 1.
    expect(parseAuthoringDraftSlice({ kind: 'ordering', itemKey: '' }, ordering.data, 1)).toEqual({
      kind: 'ordering',
      itemKey: '',
      present: true,
      contentVersion: 1,
      value: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
    });
  });
});

describe('tagged entry and ordering slices', () => {
  const entryAddress = { kind: 'entry', itemKey: 'entry_01890d57-02d8-7cc1-98a1-123456789ab1' } as const;
  // A current entry slice holds a script as a resource reference.
  const script = {
    type: 'script',
    name: 'Counter',
    enabled: false,
    source: {
      kind: 'draft_private',
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789ab2',
      blobId: `sha256:${'a'.repeat(64)}`,
      byteLength: 64,
    },
  };

  it('reads each value by its own entry-content tag and keeps the tag for storage', () => {
    const slice = parseAuthoringDraftSlice(entryAddress, { present: true, value: { contentVersion: 2, ...script } });
    expect(slice).toMatchObject({ contentVersion: 2, value: script });
    expect(authoringDraftSliceData(slice)).toEqual({ present: true, value: { contentVersion: 2, ...script } });
    expect(() => parseAuthoringDraftSlice(entryAddress, { present: true, value: { contentVersion: 1, ...script } }))
      .toThrow();
    // Entry-content 4 states the operation, so its untagged-operation form fails closed.
    expect(() => parseAuthoringDraftSlice(entryAddress, { present: true, value: { contentVersion: 4, ...script } }))
      .toThrow();
    const currentScript = { ...script, operation: 'add' };
    const current = parseAuthoringDraftSlice(entryAddress, { present: true, value: { contentVersion: 4, ...currentScript } });
    expect(current).toMatchObject({ contentVersion: 4, value: currentScript });
    expect(authoringDraftSliceData(current)).toEqual({ present: true, value: { contentVersion: 4, ...currentScript } });
    expect(() => parseAuthoringDraftSlice(entryAddress, { present: true, value: { contentVersion: 6, ...currentScript } }))
      .toThrow();
    expect(() => parseAuthoringDraftSlice(entryAddress, { present: true, value: script })).toThrow();
    // A shipped v3 slice with an inline script body fails closed until it moves to a resource.
    expect(() => parseAuthoringDraftSlice(entryAddress, {
      present: true,
      value: {
        contentVersion: 2,
        type: 'script',
        content: {
          name: 'Counter', enabled: false, content: 'export {}', info: '',
          button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
        },
      },
    }, 3)).toThrow();

    const ordering = { kind: 'ordering', itemKey: '' } as const;
    expect(parseAuthoringDraftSlice(ordering, {
      present: true, value: { contentVersion: 1, worldbookOrder: [], regexOrder: [], styleOrder: [] },
    })).toMatchObject({ contentVersion: 1, value: { worldbookOrder: [], regexOrder: [], styleOrder: [] } });
    expect(() => parseAuthoringDraftSlice(ordering, {
      present: true, value: { contentVersion: 1, worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [] },
    })).toThrow();
  });
});

describe('authoring Draft slice overlays', () => {
  it.each([true, false])('applies mixed changes without modifying the base; ordering first=%s', (orderingFirst) => {
    const firstId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab1';
    const deletedId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab2';
    const addedId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab3';
    const oldPresetId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab4';
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab5';
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab6';
    const first = createDraftEntry(createBlankAuthoringDraft('Before'),
      { type: 'worldbook', label: 'First' }, { entryId: () => firstId, regexId: () => '' });
    const second = createDraftEntry(first.draft,
      { type: 'worldbook', label: 'Delete' }, { entryId: () => deletedId, regexId: () => '' });
    const preset = { displayName: '山中人', scope: 'partial' as const, values: { protagonist: { identity: '来自山林' } } };
    const base: AuthoringDraftData = {
      ...second.draft,
      styles: { 'assets/existing.css': 'before', 'assets/obsolete.css': 'remove' },
      openingPresets: { [oldPresetId]: preset },
      ordering: {
        ...second.draft.ordering,
        styleOrder: ['assets/existing.css', 'assets/obsolete.css'],
        openingPresetOrder: [oldPresetId],
      },
    };
    const before = structuredClone(base);
    const firstEntry = base.entries[firstId]!;
    if (!isWorkshopEntityAddition(firstEntry)) throw new Error('Expected a worldbook addition fixture');
    const updatedEntry = { ...firstEntry, content: { ...firstEntry.content, displayName: 'Updated' } };
    const addedEntry = { ...firstEntry, content: { ...firstEntry.content, displayName: 'Added', worldbook: { ...firstEntry.content.worldbook, id: 2 } } };
    // An entry-content 1 value states no operation; the overlay joins it as an addition.
    const { operation: ignoredAddedOperation, ...addedEntryV1 } = addedEntry;
    void ignoredAddedOperation;
    const assets = {
      [assetId]: {
        label: 'Cover', path: 'assets/cover.webp', blobId: `sha256:${'a'.repeat(64)}`,
        source: { kind: 'draft_private' as const, privateObjectId: '01890d57-02d8-7cc1-98a1-123456789ab7', blobId: `sha256:${'a'.repeat(64)}` },
      },
    };
    const ordering = {
      worldbookOrder: [addedId, firstId], regexOrder: [],
      styleOrder: ['assets/new.css', 'assets/existing.css'], scriptOrder: [],
    };
    const orderingSlice = parseAuthoringDraftSlice({ kind: 'ordering', itemKey: '' }, {
      present: true, value: { contentVersion: 2, ...ordering },
    });
    const presetSlice = parseAuthoringDraftSlice({ kind: 'opening_presets', itemKey: '' }, {
      present: true, value: { openingPresets: { [presetId]: preset }, openingPresetOrder: [presetId] },
    });
    const result = applyAuthoringDraftSlices(base, [
      parseAuthoringDraftSlice({ kind: 'entry', itemKey: firstId }, {
        present: true, value: { contentVersion: 4, ...updatedEntry },
      }),
      parseAuthoringDraftSlice({ kind: 'entry', itemKey: addedId }, {
        present: true, value: { contentVersion: 1, ...addedEntryV1 },
      }),
      parseAuthoringDraftSlice({ kind: 'entry', itemKey: deletedId }, { present: false }),
      parseAuthoringDraftSlice({ kind: 'style', itemKey: 'assets/existing.css' }, { present: true, value: 'after' }),
      parseAuthoringDraftSlice({ kind: 'style', itemKey: 'assets/new.css' }, { present: true, value: 'new' }),
      parseAuthoringDraftSlice({ kind: 'style', itemKey: 'assets/obsolete.css' }, { present: false }),
      parseAuthoringDraftSlice({ kind: 'basic', itemKey: '' }, {
        present: true, value: { version: '1.1.0', displayName: 'After', summary: 'Changed', tags: ['story'] },
      }),
      parseAuthoringDraftSlice({ kind: 'relations', itemKey: '' }, {
        present: true, value: { dependencies: { 'daoyuan.core': '^1.0.0' }, conflicts: { 'daoyuan.legacy': '*' } },
      }),
      parseAuthoringDraftSlice({ kind: 'readme', itemKey: '' }, { present: true, value: 'New README' }),
      parseAuthoringDraftSlice({ kind: 'assets', itemKey: '' }, { present: true, value: assets }),
      ...(orderingFirst ? [orderingSlice, presetSlice] : [presetSlice, orderingSlice]),
    ]);

    expect(authoringDraftDataSchema.parse(result)).toEqual({
      ...base,
      version: '1.1.0', displayName: 'After', summary: 'Changed', tags: ['story'],
      dependencies: { 'daoyuan.core': '^1.0.0' }, conflicts: { 'daoyuan.legacy': '*' },
      readme: 'New README', assets,
      entries: { [firstId]: updatedEntry, [addedId]: addedEntry },
      styles: { 'assets/existing.css': 'after', 'assets/new.css': 'new' },
      openingPresets: { [presetId]: preset },
      ordering: { ...ordering, openingPresetOrder: [presetId] },
    });
    expect(base).toEqual(before);
  });
});
