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

  it.each([
    ['İx', 'x', [{ start: 1, end: 2 }]],
    ['Ａ', 'A', [{ start: 0, end: 1 }]],
    ['aﬃb', 'f', [{ start: 1, end: 2 }]],
    ['xe\u0301y', 'É', [{ start: 1, end: 3 }]],
    ['x\u3131\u314fy', '가', [{ start: 1, end: 3 }]],
    ['ΟΣ', 'ς', [{ start: 1, end: 2 }]],
    ['x\u0315\u0323', '\u0315', [{ start: 1, end: 2 }]],
    ['👩‍💻Ａ', '💻', [{ start: 3, end: 5 }]],
    ['林Í雪', '雪', [{ start: 2, end: 3 }]],
    ['道Ì道', '道', [{ start: 0, end: 1 }, { start: 2, end: 3 }]],
  ] as const)('maps matches in %s for %s to their original spans', (text, query, expected) => {
    expect(findSearchHighlightRanges(text, query)).toEqual(expected);
  });

  it('prefers the longest term when matches start together', () => {
    expect(findSearchHighlightRanges('玄天界灵石体系', '玄天 玄天界')).toEqual([
      { start: 0, end: 3 },
    ]);
  });
});
