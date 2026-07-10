import { describe, expect, it } from '@jest/globals';
import { AFFILIATIONS, normalizeRealmTier } from './character';
import { filterCharacters, selectCharacters } from './filterCharacters';
import type { CharacterRecord } from './character';

const characters: CharacterRecord[] = [
  {
    id: 1,
    name: '林若悠',
    aliases: ['玉灵宫圣女'],
    enabled: true,
    sourceComment: '详细人物:林若悠',
    affiliation: '玉灵宫',
    gender: '女',
    world: '仙界',
    realm: '玄仙初期',
    realmTier: '玄仙境',
    rawText: '姓名 林若悠 玉灵宫圣女',
    image: 'fresh.png',
  },
  {
    id: 2,
    name: '乔梦玉',
    aliases: ['阵天宗宗主'],
    enabled: true,
    sourceComment: '人物详情：乔梦玉',
    affiliation: '阵天宗',
    gender: '女',
    world: '玄天界',
    realm: '合体后期',
    realmTier: '合体期',
    rawText: '乔梦玉 阵天宗',
    image: 'qiao.png',
  },
  {
    id: 3,
    name: '未知人',
    aliases: [],
    enabled: false,
    sourceComment: '人物详情：未知人',
    affiliation: '',
    gender: '未知',
    world: '未知',
    realm: '',
    realmTier: '未知',
    rawText: '没有境界',
    image: '',
  },
  {
    id: 4,
    name: '苏媚',
    aliases: ['苏贵妃'],
    enabled: true,
    sourceComment: '人物详细：苏媚',
    affiliation: '合欢宗、南梁古国',
    affiliations: ['合欢宗', '南梁古国'],
    gender: '女',
    world: '玄天界',
    realm: '金丹后期',
    realmTier: '金丹期',
    rawText: '苏媚 合欢宗暗子 南梁王贵妃',
    image: '',
  },
  {
    id: 5,
    name: '孔灵月',
    aliases: ['孔雀'],
    enabled: true,
    sourceComment: '人物详情：孔灵月',
    affiliation: '五色孔雀族',
    affiliations: ['五色孔雀族'],
    gender: '女',
    world: '玄天界',
    realm: '八阶初期妖帝',
    realmTier: '大乘期',
    rawText: '孔灵月 五色孔雀族长',
    image: '',
  },
];

describe('normalizeRealmTier', () => {
  it('maps detailed realm text to canonical tiers', () => {
    expect(normalizeRealmTier('玄仙初期')).toBe('玄仙境');
    expect(normalizeRealmTier('合体后期')).toBe('合体期');
    expect(normalizeRealmTier('凡人（未修炼）')).toBe('凡人');
    expect(normalizeRealmTier('')).toBe('未知');
  });
});

describe('filterCharacters', () => {
  it('searches name, aliases, affiliation, and raw text', () => {
    const result = selectCharacters(characters, {
      query: '阵天宗',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set(),
    }, { mode: 'default' });

    expect(result.map((item) => item.name)).toEqual(['乔梦玉']);
  });

  it('combines filters and sorts by realm tier', () => {
    const result = selectCharacters(characters, {
      query: '',
      genders: new Set(['女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set(),
    }, { mode: 'default' });

    expect(result.map((item) => item.name)).toEqual(['乔梦玉', '林若悠']);
  });

  it('returns no characters when no affiliations are selected', () => {
    const result = filterCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['金丹期', '合体期', '玄仙境', '未知']),
      affiliations: new Set(),
      favoritesOnly: false,
      favoriteNames: new Set(),
    });

    expect(result).toEqual([]);
  });

  it('filters favorites by name', () => {
    const result = selectCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: true,
      favoriteNames: new Set(['林若悠']),
    }, { mode: 'default' });

    expect(result.map((item) => item.name)).toEqual(['林若悠']);
  });

  it('matches any affiliation when a character belongs to multiple factions', () => {
    const result = selectCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['金丹期', '合体期', '玄仙境', '未知']),
      affiliations: new Set(['南梁古国']),
      favoritesOnly: false,
      favoriteNames: new Set(),
    }, { mode: 'default' });

    expect(result.map((item) => item.name)).toEqual(['苏媚']);
  });

  it('keeps specific real-data factions visible under the default affiliation filter', () => {
    const result = selectCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['大乘期', '金丹期', '合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set(),
    }, { mode: 'default' });

    expect(result.map((item) => item.name)).toContain('孔灵月');
  });

  it('sorts search results by relevance priority', () => {
    // Add a new character specifically for sorting test
    const testCharacters: CharacterRecord[] = [
      ...characters,
      {
        id: 6,
        name: '其他阵天宗弟子',
        aliases: [],
        enabled: true,
        sourceComment: '',
        affiliation: '阵天宗',
        gender: '男',
        world: '玄天界',
        realm: '金丹初期',
        realmTier: '金丹期',
        rawText: '阵天宗普通弟子',
        image: '',
      },
      {
        id: 7,
        name: '阵天宗长老',
        aliases: [],
        enabled: true,
        sourceComment: '',
        affiliation: '阵天宗',
        gender: '男',
        world: '玄天界',
        realm: '元婴初期',
        realmTier: '元婴期',
        rawText: '阵天宗长老',
        image: '',
      },
      {
        id: 8,
        name: '无关人等',
        aliases: [],
        enabled: true,
        sourceComment: '',
        affiliation: '散修',
        gender: '男',
        world: '玄天界',
        realm: '元婴初期',
        realmTier: '元婴期',
        rawText: '曾经在阵天宗待过一段时间',
        image: '',
      }
    ];

    const result = selectCharacters(testCharacters, {
      query: '阵天宗',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['大乘期', '合体期', '元婴期', '金丹期', '筑基期', '炼气期', '未知']),
      affiliations: new Set([...AFFILIATIONS, '散修']),
      favoritesOnly: false,
      favoriteNames: new Set(),
    }, { mode: 'default' });

    const names = result.map(c => c.name);

    // Exact match or name match: 阵天宗长老, 其他阵天宗弟子
    // Important info match: 乔梦玉 (Affiliation: 阵天宗)
    // Raw text match: 无关人等

    // 阵天宗长老 has higher priority in realm (元婴 vs 金丹 of 其他弟子) if they have same search priority
    // Or just partial match in name. Both have "阵天宗" in name.

    // We expect:
    // 1. Name matches first
    // 2. Affiliation matches second
    // 3. RawText match last

    expect(names.indexOf('阵天宗长老')).toBeLessThan(names.indexOf('乔梦玉'));
    expect(names.indexOf('乔梦玉')).toBeLessThan(names.indexOf('无关人等'));

    const weekly = selectCharacters(testCharacters, {
      query: '阵天宗',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['大乘期', '合体期', '元婴期', '金丹期', '筑基期', '炼气期', '未知']),
      affiliations: new Set([...AFFILIATIONS, '散修']),
      favoritesOnly: false,
      favoriteNames: new Set(),
    }, {
      mode: 'weekly',
      weeklyCounts: new Map([[6, 100], [7, 1], [2, 20], [8, 10_000]]),
    }).map((character) => character.name);

    expect(weekly.indexOf('其他阵天宗弟子')).toBeLessThan(weekly.indexOf('阵天宗长老'));
    expect(weekly.indexOf('阵天宗长老')).toBeLessThan(weekly.indexOf('乔梦玉'));
    expect(weekly.indexOf('乔梦玉')).toBeLessThan(weekly.indexOf('无关人等'));
  });

  it('sorts all filtered characters by weekly count when there is no query', () => {
    const result = selectCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['大乘期', '金丹期', '合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set(),
    }, {
      mode: 'weekly',
      weeklyCounts: new Map([[1, 50], [2, 10], [3, 0], [4, 20], [5, 30]]),
    });

    expect(result.map((character) => character.name)).toEqual([
      '林若悠', '孔灵月', '苏媚', '乔梦玉',
    ]);
  });

  it('falls back atomically when a weekly snapshot is incomplete', () => {
    const filters = {
      query: '',
      genders: new Set(['男', '女', '未知'] as const),
      worlds: new Set(['玄天界', '仙界', '未知'] as const),
      realms: new Set(['大乘期', '金丹期', '合体期', '玄仙境', '未知'] as const),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set<string>(),
    };
    const defaultOrder = selectCharacters(characters, filters, { mode: 'default' });
    const incompleteWeeklyOrder = selectCharacters(characters, filters, {
      mode: 'weekly',
      weeklyCounts: new Map([[1, 50], [4, 20], [5, 30]]),
    });

    expect(incompleteWeeklyOrder.map((character) => character.id)).toEqual(
      defaultOrder.map((character) => character.id),
    );
  });
});
