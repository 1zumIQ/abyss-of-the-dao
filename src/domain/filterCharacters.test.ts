import { describe, expect, it } from 'vitest';
import { normalizeRealmTier } from './character';
import { filterCharacters } from './filterCharacters';
import type { CharacterRecord } from './character';

const characters: CharacterRecord[] = [
  {
    id: 1,
    name: '林若悠',
    aliases: ['玉灵宫圣女'],
    enabled: true,
    sourceComment: '详细人物:林若悠',
    identity: '玉灵宫圣女',
    position: '',
    gender: '女',
    world: '仙界',
    realm: '玄仙初期',
    realmTier: '玄仙境',
    race: '人族',
    appearance: '墨黑软发',
    personality: '天然呆',
    ability: '空明幻体',
    deeds: '误入上古穷奇巢穴',
    rawText: '姓名 林若悠 玉灵宫圣女',
    images: { v49: 'old.png', v50: 'new.png' },
  },
  {
    id: 2,
    name: '乔梦玉',
    aliases: ['阵天宗宗主'],
    enabled: true,
    sourceComment: '人物详情：乔梦玉',
    identity: '',
    position: '阵天宗宗主',
    gender: '女',
    world: '玄天界',
    realm: '合体后期',
    realmTier: '合体期',
    race: '人族',
    appearance: '',
    personality: '',
    ability: '',
    deeds: '',
    rawText: '乔梦玉 阵天宗',
    images: { v49: '', v50: 'qiao.png' },
  },
  {
    id: 3,
    name: '未知人',
    aliases: [],
    enabled: false,
    sourceComment: '人物详情：未知人',
    identity: '',
    position: '',
    gender: '未知',
    world: '未知',
    realm: '',
    realmTier: '未知',
    race: '',
    appearance: '',
    personality: '',
    ability: '',
    deeds: '',
    rawText: '没有境界',
    images: { v49: '', v50: '' },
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
  it('searches name, aliases, position, and raw text', () => {
    const result = filterCharacters(characters, {
      query: '阵天宗',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      favoritesOnly: false,
      favoriteNames: new Set(),
    });

    expect(result.map((item) => item.name)).toEqual(['乔梦玉']);
  });

  it('combines filters and sorts unknown realms last', () => {
    const result = filterCharacters(characters, {
      query: '',
      genders: new Set(['女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      favoritesOnly: false,
      favoriteNames: new Set(),
    });

    expect(result.map((item) => item.name)).toEqual(['乔梦玉', '林若悠', '未知人']);
  });

  it('filters favorites by name', () => {
    const result = filterCharacters(characters, {
      query: '',
      genders: new Set(['男', '女', '未知']),
      worlds: new Set(['玄天界', '仙界', '未知']),
      realms: new Set(['合体期', '玄仙境', '未知']),
      favoritesOnly: true,
      favoriteNames: new Set(['林若悠']),
    });

    expect(result.map((item) => item.name)).toEqual(['林若悠']);
  });
});
