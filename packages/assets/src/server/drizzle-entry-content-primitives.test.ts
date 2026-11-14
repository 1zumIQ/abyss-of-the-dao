import { describe, expect, it } from 'vitest';

import { WORKSHOP_STORED_ENTRY_RESOURCE_KINDS } from '@daoyuan/database/workshop/schema';
import { WORKSHOP_ENTRY_RESOURCE_KINDS } from '@daoyuan/domain/entry-content/resource';

import { ENTRY_RESOURCE_KIND, entryKindOfStored } from './drizzle-entry-content-primitives';

describe('Workshop entry-content resource kinds', () => {
  it('stores each entry kind as exactly one stored entry resource kind', () => {
    expect([...Object.values(ENTRY_RESOURCE_KIND)].sort())
      .toEqual([...WORKSHOP_STORED_ENTRY_RESOURCE_KINDS].sort());
    expect(WORKSHOP_STORED_ENTRY_RESOURCE_KINDS.map(entryKindOfStored).sort())
      .toEqual([...WORKSHOP_ENTRY_RESOURCE_KINDS].sort());
  });
});
