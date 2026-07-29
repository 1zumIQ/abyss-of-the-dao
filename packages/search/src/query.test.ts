import { describe, expect, it } from 'vitest';
import {
  findSearchHighlightRanges,
  searchHighlightTerms,
} from '@daoyuan/search/query';

describe('search highlight query', () => {
  it('normalizes and de-duplicates visible query terms', () => {
    expect(searchHighlightTerms('  灵石   丹药 灵石  ')).toEqual(['丹药', '灵石']);
  });

  it('finds every non-overlapping literal match without changing source casing', () => {
    expect(findSearchHighlightRanges('DaoYuan 道渊 daoyuan', 'DAOYUAN')).toEqual([
      { start: 0, end: 7 },
      { start: 11, end: 18 },
    ]);
  });

  it('prefers the longest term when matches start together', () => {
    expect(findSearchHighlightRanges('玄天界灵石体系', '玄天 玄天界')).toEqual([
      { start: 0, end: 3 },
    ]);
  });
});
