import { describe, expect, it } from '@jest/globals';
import type { CharacterRecord } from '@/modules/catalog/character/domain';
import { characterSearchRelevance, characterSearchText } from './character-search';

function character(overrides: Partial<CharacterRecord> = {}): CharacterRecord {
  return {
    id: 1,
    name: '乔梦玉',
    aliases: ['阵天宗宗主'],
    enabled: true,
    sourceComment: '',
    affiliation: '阵天宗',
    gender: '女',
    world: '玄天界',
    realm: '合体后期',
    realmTier: '合体期',
    rawText: '曾在天南游历',
    image: '',
    ...overrides,
  };
}

describe('characterSearchText', () => {
  it('builds normalized text from all searchable character fields', () => {
    const text = characterSearchText(character());
    expect(text).toContain('乔梦玉');
    expect(text).toContain('阵天宗宗主');
    expect(text).toContain('合体后期');
    expect(text).toContain('曾在天南游历');
  });
});

describe('characterSearchRelevance', () => {
  it('keeps the existing name, important-field, and full-text priority contract', () => {
    const item = character();
    expect(characterSearchRelevance(item, '乔梦玉')).toBe(1);
    expect(characterSearchRelevance(item, '梦玉')).toBe(2);
    expect(characterSearchRelevance(item, '阵天宗')).toBe(3);
    expect(characterSearchRelevance(item, '天南')).toBe(4);
    expect(characterSearchRelevance(item, '不存在')).toBe(5);
  });

  it('normalizes whitespace and casing in queries', () => {
    expect(characterSearchRelevance(character({ name: 'Alice' }), '  ALICE ')).toBe(1);
  });
});
