import { describe, expect, it } from 'vitest';
import { AFFILIATIONS, normalizeRealmTier } from './character';
import { filterCharacters } from './filterCharacters';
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
    images: { v49: 'old.png', v50: 'new.png', v51: 'fresh.png' },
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
    images: { v49: '', v50: 'qiao.png', v51: '' },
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
    images: { v49: '', v50: '', v51: '' },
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
    images: { v49: '', v50: '', v51: '' },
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
    images: { v49: '', v50: '', v51: '' },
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
    const result = filterCharacters(characters, {
      query: '阵天宗',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set(),
    });

    expect(result.map((item) => item.name)).toEqual(['乔梦玉']);
  });

  it('combines filters and sorts by realm tier', () => {
    const result = filterCharacters(characters, {
      query: '',
      genders: new Set(['女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set(),
    });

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
    const result = filterCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: true,
      favoriteNames: new Set(['林若悠']),
    });

    expect(result.map((item) => item.name)).toEqual(['林若悠']);
  });

  it('matches any affiliation when a character belongs to multiple factions', () => {
    const result = filterCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['金丹期', '合体期', '玄仙境', '未知']),
      affiliations: new Set(['南梁古国']),
      favoritesOnly: false,
      favoriteNames: new Set(),
    });

    expect(result.map((item) => item.name)).toEqual(['苏媚']);
  });

  it('keeps specific real-data factions visible under the default affiliation filter', () => {
    const result = filterCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['大乘期', '金丹期', '合体期', '玄仙境', '未知']),
      affiliations: new Set(AFFILIATIONS),
      favoritesOnly: false,
      favoriteNames: new Set(),
    });

    expect(result.map((item) => item.name)).toContain('孔灵月');
  });
});
