import { describe, expect, it } from 'vitest';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import { characterSearchRelevance, characterSearchText } from './character-search';

function character(overrides: Partial<GalleryCharacter> = {}): GalleryCharacter {
  const name = overrides.name ?? '乔梦玉';
  return {
    id: 1,
    name,
    aliases: ['阵天宗宗主'],
    affiliation: '阵天宗',
    gender: '女',
    world: '玄天界',
    realm: '合体后期',
    realmTier: '合体期',
    image: '',
    cardSummary: '曾在天南游历',
    ...overrides,
  };
}

function searchIndex(item: GalleryCharacter): ReadonlyMap<number, string> {
  return new Map([[
    item.id,
    [
      item.name,
      '阵天宗宗主',
      '阵天宗',
      '合体后期',
      '合体期',
      '曾在天南游历',
    ].join('\n'),
  ]]);
}

describe('characterSearchText', () => {
  it('builds normalized text from all searchable character fields', () => {
    const item = character();
    const text = characterSearchText(item, searchIndex(item));
    expect(text).toContain('乔梦玉');
    expect(text).toContain('阵天宗宗主');
    expect(text).toContain('合体后期');
    expect(text).toContain('曾在天南游历');
  });
});

describe('characterSearchRelevance', () => {
  it('keeps the existing name, important-field, and full-text priority contract', () => {
    const item = character();
    const index = searchIndex(item);
    expect(characterSearchRelevance(item, '乔梦玉', index)).toBe(1);
    expect(characterSearchRelevance(item, '梦玉', index)).toBe(2);
    expect(characterSearchRelevance(item, '阵天宗', index)).toBe(3);
    expect(characterSearchRelevance(item, '天南', index)).toBe(4);
    expect(characterSearchRelevance(item, '不存在', index)).toBe(5);
  });

  it('normalizes whitespace and casing in queries', () => {
    const item = character({ name: 'Alice' });
    expect(characterSearchRelevance(item, '  ALICE ', searchIndex(item))).toBe(1);
  });
});
