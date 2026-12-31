import { describe, expect, it } from 'vitest';
import { normalizeSelectedFragment } from './selected-fragment';

describe('normalizeSelectedFragment', () => {
  it('drops blank lines and line margins, and leaves the length to Sharing', () => {
    expect(normalizeSelectedFragment(' 甲 \r\n\n\t乙 ')).toBe('甲\n乙');
    expect(normalizeSelectedFragment('a'.repeat(801))).toHaveLength(801);
  });
});
