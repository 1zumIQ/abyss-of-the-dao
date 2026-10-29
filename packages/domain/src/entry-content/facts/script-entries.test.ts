import { describe, expect, it } from 'vitest';

import { hasWorkshopScriptEntry } from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_ENTRY_KINDS } from '@daoyuan/domain/entry-content/kinds';

describe('script entry detection', () => {
  it('holds exactly when some entry is a script', () => {
    expect(hasWorkshopScriptEntry({})).toBe(false);
    for (const type of WORKSHOP_ENTRY_KINDS) {
      expect(hasWorkshopScriptEntry({ first: { type: 'regex' }, second: { type } }))
        .toBe(type === 'script');
    }
  });
});
