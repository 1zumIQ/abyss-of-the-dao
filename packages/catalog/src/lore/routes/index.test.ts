import { describe, expect, it } from 'vitest';
import {
  decodeLoreRouteSegment,
  isCanonicalLoreCategory,
  isCanonicalLoreEntrySlug,
  loreCategoryPath,
  loreEntryPath,
  loreEntrySlug,
  loreIndexPath,
  parseLoreEntrySlug,
} from './index';

const entry = {
  id: 10,
  category: '境界体系',
  title: '境界',
} as const;

const slashEntry = {
  id: 1,
  category: '其它底层机制',
  title: '秘境/遗迹生成',
} as const;

describe('lore route helpers', () => {
  it('builds encoded lore paths', () => {
    expect(loreIndexPath('v51')).toBe('/v51/lore');
    expect(loreCategoryPath('v51', '境界体系')).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');
    expect(loreEntrySlug(entry)).toBe('10-境界');
    expect(loreEntryPath('v51', entry)).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(loreEntrySlug(slashEntry)).toBe('1-秘境~2F遗迹生成');
    expect(loreEntryPath('v52', slashEntry)).toBe('/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90');
  });

  it('parses and validates canonical category and entry segments strictly', () => {
    expect(decodeLoreRouteSegment('%E5%A2%83%E7%95%8C')).toBe('境界');
    expect(parseLoreEntrySlug('0-NPC%E4%BA%BA%E7%89%A9%E7%94%9F%E6%88%90%E8%A7%84%E5%88%99')).toEqual({
      id: 0,
      title: 'NPC人物生成规则',
    });
    expect(parseLoreEntrySlug('10-%E5%A2%83%E7%95%8C')).toEqual({ id: 10, title: '境界' });
    expect(parseLoreEntrySlug('1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90')).toEqual({
      id: 1,
      title: '秘境/遗迹生成',
    });
    expect(parseLoreEntrySlug('abc-境界')).toBeNull();
    expect(parseLoreEntrySlug('10')).toBeNull();
    expect(isCanonicalLoreCategory('%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB', '境界体系')).toBe(true);
    expect(isCanonicalLoreCategory('势力', '境界体系')).toBe(false);
    expect(isCanonicalLoreEntrySlug('10-%E5%A2%83%E7%95%8C', entry)).toBe(true);
    expect(isCanonicalLoreEntrySlug('1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90', slashEntry)).toBe(true);
    expect(isCanonicalLoreEntrySlug('1-秘境%2F遗迹生成', slashEntry)).toBe(false);
    expect(isCanonicalLoreEntrySlug('10-随便写', entry)).toBe(false);
  });
});
