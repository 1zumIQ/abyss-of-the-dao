import { describe, expect, it } from 'vitest';
import { AFFILIATIONS, normalizeRealmTier } from '@daoyuan/catalog/character/domain';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import { filterCharacters, type CharacterFilters } from './filter-characters';

const characters: GalleryCharacter[] = [
  {
    id: 1,
    name: '林若悠',
    aliases: ['玉灵宫圣女'],
    affiliation: '玉灵宫',
    gender: '女',
    world: '仙界',
    realm: '玄仙初期',
    realmTier: '玄仙境',
    cardSummary: '玉灵宫圣女',
  },
  {
    id: 2,
    name: '乔梦玉',
    aliases: ['阵天宗宗主'],
    affiliation: '阵天宗',
    gender: '女',
    world: '玄天界',
    realm: '合体后期',
    realmTier: '合体期',
    cardSummary: '阵天宗宗主',
  },
  {
    id: 3,
    name: '未知人',
    aliases: [],
    affiliation: '',
    gender: '未知',
    world: '未知',
    realm: '',
    realmTier: '未知',
    cardSummary: '',
  },
  {
    id: 4,
    name: '苏媚',
    aliases: ['苏贵妃'],
    affiliation: '合欢宗、南梁古国',
    affiliations: ['合欢宗', '南梁古国'],
    gender: '女',
    world: '玄天界',
    realm: '金丹后期',
    realmTier: '金丹期',
    cardSummary: '合欢宗暗子',
  },
  {
    id: 5,
    name: '孔灵月',
    aliases: ['孔雀'],
    affiliation: '五色孔雀族',
    affiliations: ['五色孔雀族'],
    gender: '女',
    world: '玄天界',
    realm: '八阶初期妖帝',
    realmTier: '大乘期',
    cardSummary: '五色孔雀族长',
  },
];

function filters(overrides: Partial<CharacterFilters> = {}): CharacterFilters {
  return {
    query: '',
    genders: new Set(['男', '女', '未知']),
    worlds: new Set(['玄天界', '仙界', '未知']),
    realms: new Set(['大乘期', '金丹期', '合体期', '玄仙境', '未知']),
    affiliations: new Set(AFFILIATIONS),
    favoritesOnly: false,
    favoriteNames: new Set(),
    ...overrides,
  };
}

describe('normalizeRealmTier', () => {
  it('maps detailed realm text to canonical tiers', () => {
    expect(normalizeRealmTier('玄仙初期')).toBe('玄仙境');
    expect(normalizeRealmTier('合体后期')).toBe('合体期');
    expect(normalizeRealmTier('凡人（未修炼）')).toBe('凡人');
    expect(normalizeRealmTier('')).toBe('未知');
  });
});

describe('filterCharacters', () => {
  it.each([
    ['name', '林若悠', '林若悠'],
    ['alias', '玉灵宫圣女', '林若悠'],
    ['affiliation', '阵天宗', '乔梦玉'],
    ['raw text', '南梁王贵妃', '苏媚'],
  ])('searches character %s', (_field, query, expectedName) => {
    const result = filterCharacters(
      characters,
      filters({ query }),
    );
    expect(result.map((character) => character.name)).toContain(expectedName);
  });

  it('combines filters without changing candidate order', () => {
    const result = filterCharacters(characters, filters({
      genders: new Set(['女']),
      worlds: new Set(['玄天界', '仙界']),
      realms: new Set(['合体期', '玄仙境']),
    }));

    expect(result.map((character) => character.name)).toEqual(['林若悠', '乔梦玉']);
  });

  it('returns no characters when no affiliations are selected', () => {
    expect(filterCharacters(characters, filters({ affiliations: new Set() }))).toEqual([]);
  });

  it('filters favorites by name', () => {
    const result = filterCharacters(characters, filters({
      favoritesOnly: true,
      favoriteNames: new Set(['林若悠']),
    }));

    expect(result.map((character) => character.name)).toEqual(['林若悠']);
  });

  it('matches any affiliation when a character belongs to multiple factions', () => {
    const result = filterCharacters(characters, filters({ affiliations: new Set(['南梁古国']) }));
    expect(result.map((character) => character.name)).toEqual(['苏媚']);
  });

  it('keeps specific real-data factions visible under the default affiliation filter', () => {
    expect(filterCharacters(characters, filters()).map((character) => character.name)).toContain('孔灵月');
  });

  it.each(['斩仙盟', '空娆谷'] as const)('includes %s in default and explicit affiliation filters', (affiliation) => {
    const character = { ...characters[1]!, affiliation, affiliations: [affiliation] };

    expect(filterCharacters([character], filters())).toEqual([character]);
    expect(filterCharacters([character], filters({ affiliations: new Set([affiliation]) })))
      .toEqual([character]);
    expect(filterCharacters([character], filters({ affiliations: new Set(['蜀山剑门']) })))
      .toEqual([]);
  });
});
