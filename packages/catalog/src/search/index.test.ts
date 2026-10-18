import { describe, expect, it } from 'vitest';
import {
  buildSearchText,
  filterBySearchText,
  normalizeSearchQuery,
  searchMatchPriority,
} from './index';

describe('catalog search primitives', () => {
  it('normalizes queries and builds searchable text', () => {
    expect(normalizeSearchQuery('  ALICE ')).toBe('alice');
    expect(buildSearchText(['林若悠', null, '玉灵宫'])).toBe('林若悠\n玉灵宫');
  });

  it('preserves primary, important, and full-text match priority', () => {
    const input = {
      primaryText: '乔梦玉',
      importantParts: ['阵天宗'],
      fullText: '乔梦玉\n阵天宗\n曾在天南游历',
    };

    expect(searchMatchPriority('乔梦玉', input)).toBe(1);
    expect(searchMatchPriority('梦玉', input)).toBe(2);
    expect(searchMatchPriority('阵天宗', input)).toBe(3);
    expect(searchMatchPriority('天南', input)).toBe(4);
    expect(searchMatchPriority('不存在', input)).toBe(5);
  });

  it('filters caller-owned records without learning their domain shape', () => {
    const records = [{ value: '境界体系' }, { value: '宗门体系' }];
    expect(filterBySearchText(records, '境界', (record) => record.value)).toEqual([
      { value: '境界体系' },
    ]);
  });
});
