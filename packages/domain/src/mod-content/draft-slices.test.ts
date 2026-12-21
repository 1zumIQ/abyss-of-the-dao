import { describe, expect, it } from 'vitest';

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import { authoringDraftDataSchema } from './draft';
import { applyAuthoringDraftSlices, parseAuthoringDraftSlice } from './draft-slices';

const entryId = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afa6';
const entity = { displayName: 'Snow', worldbook: createDymodTestWorldbook(), images: [] };

const base = authoringDraftDataSchema.parse({
  contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  version: '1.0.0',
  displayName: 'Snow',
  summary: '',
  tags: [],
  dependencies: { 'daoyuan.core': '^5.6.0' },
  conflicts: {},
  entries: {},
  openingPresets: {},
  ordering: { worldbookOrder: [], regexOrder: [], scriptOrder: [], styleOrder: [], openingPresetOrder: [] },
  readme: null,
  styles: {},
  assets: {},
});

describe('authoring draft entry slices', () => {
  it.each([
    ['a shipped v3 slice of entry-content 1', 3, 1],
    ['a v4 slice of entry-content 3', 4, 3],
  ] as const)('applies %s as an addition of the current Draft', (_case, schemaVersion, contentVersion) => {
    const entrySlice = parseAuthoringDraftSlice(
      { kind: 'entry', itemKey: entryId },
      { present: true, value: { contentVersion, type: 'worldbook', content: entity } },
      schemaVersion,
    );
    const ordering = parseAuthoringDraftSlice(
      { kind: 'ordering', itemKey: '' },
      {
        present: true,
        value: { contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, worldbookOrder: [entryId], regexOrder: [], scriptOrder: [], styleOrder: [] },
      },
    );

    const overlay = authoringDraftDataSchema.parse(applyAuthoringDraftSlices(base, [entrySlice, ordering]));

    expect(overlay.entries[entryId]).toEqual({ type: 'worldbook', operation: 'add', content: entity });
  });

  it('keeps the operation a current slice states', () => {
    const replacement = {
      type: 'worldbook',
      operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' },
      patch: [],
    } as const;
    const entrySlice = parseAuthoringDraftSlice(
      { kind: 'entry', itemKey: entryId },
      { present: true, value: { contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, ...replacement } },
    );

    const overlay = authoringDraftDataSchema.parse(applyAuthoringDraftSlices(base, [entrySlice]));

    expect(overlay.entries[entryId]).toEqual(replacement);
  });
});
