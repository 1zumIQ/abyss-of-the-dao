import { describe, expect, it } from 'vitest';

import {
  requireNativeWorkshopEntry,
  UnmaterializedWorkshopEntryError,
  workshopScriptEntryIds,
} from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_ENTRY_KINDS } from '@daoyuan/domain/entry-content/kinds';

describe('script entry IDs', () => {
  it('lists exactly the script entries, sorted', () => {
    expect(workshopScriptEntryIds({})).toEqual([]);
    for (const type of WORKSHOP_ENTRY_KINDS) {
      expect(workshopScriptEntryIds({ first: { type: 'regex' }, second: { type } }))
        .toEqual(type === 'script' ? ['second'] : []);
    }
    expect(workshopScriptEntryIds({
      zeta: { type: 'script' },
      alpha: { type: 'script' },
      beta: { type: 'worldbook' },
    })).toEqual(['alpha', 'zeta']);
  });
});

describe('native entry requirement', () => {
  const reference = {
    type: 'script',
    name: 'Round counter',
    enabled: true,
    source: { kind: 'draft_private', privateObjectId: '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e8f', blobId: `sha256:${'e'.repeat(64)}`, byteLength: 10 },
  } as const;

  it('passes a native entry through and refuses a resource reference', () => {
    const native = { type: 'script', content: { content: 'render();' } } as const;
    expect(requireNativeWorkshopEntry(native, 'Test')).toBe(native);
    expect(() => requireNativeWorkshopEntry(reference as never, 'Test'))
      .toThrow(UnmaterializedWorkshopEntryError);
  });
});
