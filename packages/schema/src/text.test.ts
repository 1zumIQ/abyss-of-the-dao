import { describe, expect, it, vi } from 'vitest';
import {
  compareUtf16CodeUnits,
  isWellFormedUnicode,
  nfcTextSchema,
  normalizedTextSchema,
  wellFormedUnicodeTextSchema,
  withNfcEvidence,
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
  it.each(['ascii\r\n', '\ud800', 'e\u0301'])('rejects noncanonical text %j', (text) => {
    expect(normalizedTextSchema.safeParse(text).success).toBe(false);
  });
});

describe('NFC evidence within one operation', () => {
  const long = '界'.repeat(16 * 1024);
  const sameLength = '雪' + long.slice(1);
  const decomposed = 'e\u0301' + long.slice(2);

  function countNormalizations(operation: () => void): number {
    const normalize = vi.spyOn(String.prototype, 'normalize');
    try {
      operation();
      return normalize.mock.calls.length;
    } finally {
      normalize.mockRestore();
    }
  }

  it('normalizes each distinct long text once, including an equal copy', () => {
    const copy = [...long].join('');
    expect(countNormalizations(() => withNfcEvidence(() => {
      for (const text of [long, long, copy, sameLength, long, sameLength]) {
        expect(nfcTextSchema.safeParse(text).success).toBe(true);
      }
    }))).toBe(2);
  });

  it('keeps only positive results, and only until the outermost operation returns', () => {
    expect(countNormalizations(() => withNfcEvidence(() => {
      expect(nfcTextSchema.safeParse(decomposed).success).toBe(false);
      expect(withNfcEvidence(() => nfcTextSchema.safeParse(decomposed).success)).toBe(false);
      expect(nfcTextSchema.safeParse(long).success).toBe(true);
    }))).toBe(3);
    expect(countNormalizations(() => {
      expect(nfcTextSchema.safeParse(long).success).toBe(true);
      expect(nfcTextSchema.safeParse(long).success).toBe(true);
    })).toBe(2);
  });

  it('still rejects ill-formed Unicode after the same-length text passed', () => {
    withNfcEvidence(() => {
      expect(nfcTextSchema.safeParse(long).success).toBe(true);
      expect(nfcTextSchema.safeParse('\ud800' + long.slice(1)).success).toBe(false);
    });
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
