import { describe, expect, it, vi } from 'vitest';
import {
  compareUtf16CodeUnits,
  isWellFormedUnicode,
  normalizedTextSchema,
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

  it('preserves the Unicode boundary in runtimes without the native check', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(String.prototype, 'isWellFormed');
    Object.defineProperty(String.prototype, 'isWellFormed', { configurable: true, value: undefined });
    try {
      vi.resetModules();
      const { isWellFormedUnicode: fallback } = await import('@daoyuan/schema/text');
      expect(fallback('道渊 \uD83E\uDDED')).toBe(true);
      expect(fallback('\uD800')).toBe(false);
      expect(fallback('\uDC00')).toBe(false);
      expect(fallback('before\uD800after')).toBe(false);
      expect(fallback('before\uDC00after')).toBe(false);
    } finally {
      if (descriptor) Object.defineProperty(String.prototype, 'isWellFormed', descriptor);
      else Reflect.deleteProperty(String.prototype, 'isWellFormed');
    }
  });

  it('composes with domain-specific string constraints', () => {
    const nonEmptyTextSchema = wellFormedUnicodeTextSchema.min(1);

    expect(nonEmptyTextSchema.safeParse('\uD83E\uDDED').success).toBe(true);
    expect(nonEmptyTextSchema.safeParse('').success).toBe(false);
    expect(nonEmptyTextSchema.safeParse('\uD83E').success).toBe(false);
  });
});

describe('normalized text', () => {
  it('reports Unicode, NFC and line ending issues in contract order', () => {
    const messages = (text: string) => normalizedTextSchema.safeParse(text).error?.issues.map((issue) => issue.message);
    expect(messages('ascii\r\n')).toEqual(['Text must use LF line endings']);
    expect(messages('\ud800e\u0301\r')).toEqual([
      'Text must be well-formed Unicode', 'Text must use NFC normalization', 'Text must use LF line endings',
    ]);
  });
});

describe('UTF-16 code-unit text order', () => {
  it('orders like JavaScript string comparison', () => {
    expect(['b', 'a', 'B', '道', 'a'].sort(compareUtf16CodeUnits))
      .toEqual(['B', 'a', 'a', 'b', '道']);
    expect(compareUtf16CodeUnits('same', 'same')).toBe(0);
  });

  it('places supplementary-plane text before U+E000–U+FFFF', () => {
    expect(compareUtf16CodeUnits('🧭', '（')).toBeLessThan(0);
    expect(compareUtf16CodeUnits('（', '🧭')).toBeGreaterThan(0);
  });
});
