import { describe, expect, it } from 'vitest';
import type { SearchableLoreEntry } from './lore-filtering';
import {
  filterLoreEntries,
  hasCompleteLoreSearchIndex,
  mergeLoreGroupSearchText,
  mergeLoreSearchText,
} from './lore-filtering';

const entries: SearchableLoreEntry[] = [
  {
    id: 67,
    category: '世界规则',
    title: '仙界天骄大比',
    keys: ['赛事'],
  },
  {
    id: 88,
    category: '世界规则',
    title: '报名规则',
    keys: ['赛事'],
  },
  {
    id: 19,
    category: '经济体系',
    title: '玄天界灵石体系',
    keys: ['货币'],
  },
  {
    id: 74,
    category: '经济体系',
    title: '突破丹药',
    keys: ['灵石消耗'],
  },
];

const searchEntries = [
  { id: 67, searchText: '仙界天骄大比\n参赛需要缴纳灵石押金' },
  { id: 88, searchText: '报名规则\n灵石押金退还规则' },
  { id: 19, searchText: '玄天界灵石体系\n玄天界货币说明' },
  { id: 74, searchText: '突破丹药\n丹药价格' },
];

describe('filterLoreEntries', () => {
  it('sorts search results by title, keyword, then body match priority', () => {
    const result = filterLoreEntries(
      mergeLoreSearchText(entries, searchEntries),
      '灵石',
    );

    expect(result.map((entry) => entry.title)).toEqual([
      '玄天界灵石体系',
      '突破丹药',
      '仙界天骄大比',
      '报名规则',
    ]);
  });

  it('does not expose body-only matches before the full-text index is merged', () => {
    expect(filterLoreEntries(entries, '押金')).toEqual([]);
    expect(
      filterLoreEntries(
        mergeLoreSearchText(entries, searchEntries),
        '押金',
      ).map((entry) => entry.id),
    ).toEqual([67, 88]);
  });

  it('merges search text into groups without mutating the light directory data', () => {
    const groups = [{
      category: '世界规则' as const,
      count: 2,
      entries: entries.slice(0, 2),
    }];

    const merged = mergeLoreGroupSearchText(groups, searchEntries);

    expect(merged[0]?.entries[0]).toMatchObject({
      id: 67,
      searchText: expect.stringContaining('押金'),
    });
    expect(groups[0]?.entries[0]).not.toHaveProperty('searchText');
  });

  it('rejects incomplete or unrelated full-text projections before merging', () => {
    expect(hasCompleteLoreSearchIndex(entries, searchEntries)).toBe(true);
    expect(hasCompleteLoreSearchIndex(entries, searchEntries.slice(1))).toBe(false);
    expect(hasCompleteLoreSearchIndex(entries, [
      ...searchEntries.slice(0, -1),
      { id: 999, searchText: '其它数据' },
    ])).toBe(false);
  });
});
