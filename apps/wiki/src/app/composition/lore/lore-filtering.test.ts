import { describe, expect, it } from 'vitest';
import type { SearchableLoreEntry } from './lore-filtering';
import { filterLoreEntries } from './lore-filtering';

const entries: SearchableLoreEntry[] = [
  {
    id: 67,
    category: '世界规则',
    title: '仙界天骄大比',
    keys: ['赛事'],
    searchText: '仙界天骄大比\n参赛需要缴纳灵石押金',
  },
  {
    id: 88,
    category: '世界规则',
    title: '报名规则',
    keys: ['赛事'],
    searchText: '报名规则\n灵石押金退还规则',
  },
  {
    id: 19,
    category: '经济体系',
    title: '玄天界灵石体系',
    keys: ['货币'],
    searchText: '玄天界灵石体系\n玄天界货币说明',
  },
  {
    id: 74,
    category: '经济体系',
    title: '突破丹药',
    keys: ['灵石消耗'],
    searchText: '突破丹药\n丹药价格',
  },
];

describe('filterLoreEntries', () => {
  it('sorts search results by title, keyword, then body match priority', () => {
    const result = filterLoreEntries(entries, '灵石');

    expect(result.map((entry) => entry.title)).toEqual([
      '玄天界灵石体系',
      '突破丹药',
      '仙界天骄大比',
      '报名规则',
    ]);
  });
});
