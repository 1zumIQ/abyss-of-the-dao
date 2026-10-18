import { describe, expect, it } from 'vitest';

import {
  filterLoreEntries,
  groupRankedLoreEntries,
} from './lore-filtering';

const entries = [
  {
    id: 67,
    category: '其它底层机制' as const,
    title: '仙界天骄大比',
    keys: ['押金'],
  },
  {
    id: 88,
    category: '其它底层机制' as const,
    title: '报名规则',
    keys: ['灵石'],
  },
];

describe('Lore filtering composition', () => {
  it('keeps the lightweight local directory fallback deterministic', () => {
    expect(filterLoreEntries(entries, '报名').map(({ id }) => id)).toEqual([88]);
  });

  it('projects ranked provider hits back into the existing groups', () => {
    const groups = [{
      category: '其它底层机制' as const,
      count: entries.length,
      entries,
    }];

    expect(groupRankedLoreEntries(groups, [entries[1]!])).toEqual([{
      category: '其它底层机制',
      count: 1,
      entries: [entries[1]],
    }]);
  });
});
