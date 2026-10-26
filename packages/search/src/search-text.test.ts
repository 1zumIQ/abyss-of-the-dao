import { describe, expect, it } from 'vitest';
import {
  buildSearchText,
  searchMatchPriority,
} from '@daoyuan/search/substring';

describe('catalog search primitives', () => {
  it('builds searchable text from present fields', () => {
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
});
