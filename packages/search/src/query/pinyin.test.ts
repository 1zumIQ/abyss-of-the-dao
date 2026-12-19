import { describe, expect, it } from 'vitest';

import { derivePinyinQuery } from '@daoyuan/search/query/pinyin';

describe('derivePinyinQuery', () => {
  it.each([
    ['xi an', 'xian'],
    ['xi’an', 'xian'],
    ['ＸＩ’ＡＮ', 'xian'],
    ['lǜ', 'lv'],
    ['lv4', 'lv'],
    ['lu:4', 'lv'],
  ])('derives the compact pinyin form for %s', (input, compact) => {
    expect(derivePinyinQuery(input)).toEqual({
      compact,
      useInitials: compact.length >= 2,
    });
  });

  it('does not reinterpret ordinary mixed text as pinyin', () => {
    expect(derivePinyinQuery('角色 v2')).toBeNull();
    expect(derivePinyinQuery('xi 1an')).toBeNull();
    expect(derivePinyinQuery("xi1''an")).toBeNull();
    expect(derivePinyinQuery('a')).toEqual({ compact: 'a', useInitials: false });
    expect(derivePinyinQuery('lu')).toEqual({ compact: 'lu', useInitials: true });
  });
});
