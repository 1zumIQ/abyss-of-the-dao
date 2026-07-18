import { describe, expect, it } from '@jest/globals';
import {
  isWellFormedUnicode,
  wellFormedUnicodeTextSchema,
} from '@daoyuan/schema/text';

describe('well-formed Unicode text boundary', () => {
  it('accepts scalar text and valid surrogate pairs', () => {
    expect(isWellFormedUnicode('')).toBe(true);
    expect(isWellFormedUnicode('道渊 \uD83E\uDDED')).toBe(true);
    expect(wellFormedUnicodeTextSchema.safeParse('\uD83E\uDDED').success).toBe(true);
  });

  it('rejects every lone-surrogate position', () => {
    expect(isWellFormedUnicode('\uD800')).toBe(false);
    expect(isWellFormedUnicode('\uDC00')).toBe(false);
    expect(isWellFormedUnicode('before\uD800after')).toBe(false);
    expect(isWellFormedUnicode('before\uDC00after')).toBe(false);
    expect(wellFormedUnicodeTextSchema.safeParse('\uD800').success).toBe(false);
  });

  it('composes with domain-specific string constraints', () => {
    const nonEmptyTextSchema = wellFormedUnicodeTextSchema.min(1);

    expect(nonEmptyTextSchema.safeParse('\uD83E\uDDED').success).toBe(true);
    expect(nonEmptyTextSchema.safeParse('').success).toBe(false);
    expect(nonEmptyTextSchema.safeParse('\uD83E').success).toBe(false);
  });
});
