import {
  decodeLoreRouteSegment,
  isCanonicalLoreCategory,
  isCanonicalLoreEntrySlug,
  loreCategoryPath,
  loreEntryPath,
  loreEntrySlug,
  loreIndexPath,
  parseLoreEntrySlug,
} from './loreRoute';

const entry = {
  id: 10,
  category: '境界体系',
  title: '境界',
} as const;

describe('lore route helpers', () => {
  it('builds encoded lore paths', () => {
    expect(loreIndexPath('v51')).toBe('/v51/lore');
    expect(loreCategoryPath('v51', '境界体系')).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');
    expect(loreEntrySlug(entry)).toBe('10-境界');
    expect(loreEntryPath('v51', entry)).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('parses and validates canonical category and entry segments strictly', () => {
    expect(decodeLoreRouteSegment('%E5%A2%83%E7%95%8C')).toBe('境界');
    expect(parseLoreEntrySlug('0-NPC%E4%BA%BA%E7%89%A9%E7%94%9F%E6%88%90%E8%A7%84%E5%88%99')).toEqual({
      id: 0,
      title: 'NPC人物生成规则',
    });
    expect(parseLoreEntrySlug('10-%E5%A2%83%E7%95%8C')).toEqual({ id: 10, title: '境界' });
    expect(parseLoreEntrySlug('abc-境界')).toBeNull();
    expect(parseLoreEntrySlug('10')).toBeNull();
    expect(isCanonicalLoreCategory('%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB', '境界体系')).toBe(true);
    expect(isCanonicalLoreCategory('势力', '境界体系')).toBe(false);
    expect(isCanonicalLoreEntrySlug('10-%E5%A2%83%E7%95%8C', entry)).toBe(true);
    expect(isCanonicalLoreEntrySlug('10-随便写', entry)).toBe(false);
  });
});
