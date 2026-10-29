import { describe, expect, it } from 'vitest';

import { workshopScriptEntryIds } from '@daoyuan/domain/entry-content/facts';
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
