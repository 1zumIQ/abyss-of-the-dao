import { describe, expect, it } from 'vitest';
import { buildSearchText } from '@daoyuan/search/substring';

describe('catalog search primitives', () => {
  it('builds searchable text from present fields', () => {
    expect(buildSearchText(['林若悠', null, '玉灵宫'])).toBe('林若悠\n玉灵宫');
  });
});
