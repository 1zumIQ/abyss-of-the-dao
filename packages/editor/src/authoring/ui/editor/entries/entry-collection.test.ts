import { describe, expect, it } from 'vitest';

import { importExistingEntries, type EntryListItem } from './entry-collection';

describe('importExistingEntries', () => {
  it('counts every entry a replacing import removes, and gives only additions a local ID', () => {
    const entries: EntryListItem[] = [
      { entryId: 'entry_019f7920-0000-7000-8000-000000000001', type: 'worldbook', operation: 'add', label: 'Lore', localId: 7, order: 0 },
      {
        entryId: 'entry_019f7920-0000-7000-8000-000000000002', type: 'script', operation: 'replace',
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.script.wiki' },
      },
    ];

    expect(importExistingEntries(entries)).toEqual([
      { type: 'worldbook', localId: 7 },
      { type: 'script', localId: null },
    ]);
  });
});
