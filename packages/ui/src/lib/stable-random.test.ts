import { describe, expect, test, vi } from 'vitest';

import {
  getOrCreateDocumentShuffleSeed,
  mixUint32,
} from '@daoyuan/ui/stable-random';

describe('getOrCreateDocumentShuffleSeed', () => {
  test('keeps one seed for the lifetime of the same document scope', () => {
    const documentScope = {};
    const firstSeedFactory = vi.fn(() => 42);
    const laterSeedFactory = vi.fn(() => 99);

    expect(getOrCreateDocumentShuffleSeed(documentScope, firstSeedFactory)).toBe(42);
    expect(getOrCreateDocumentShuffleSeed(documentScope, laterSeedFactory)).toBe(42);
    expect(firstSeedFactory).toHaveBeenCalledTimes(1);
    expect(laterSeedFactory).not.toHaveBeenCalled();
  });

  test('creates independent seeds for separate document scopes', () => {
    expect(getOrCreateDocumentShuffleSeed({}, () => 11)).toBe(11);
    expect(getOrCreateDocumentShuffleSeed({}, () => 22)).toBe(22);
  });

  test('stores a normalized uint32 value outside enumerable document state', () => {
    const documentScope = {};

    expect(getOrCreateDocumentShuffleSeed(documentScope, () => -1)).toBe(0xffff_ffff);
    expect(Object.keys(documentScope)).toEqual([]);
  });
});

describe('mixUint32', () => {
  test('is deterministic and stays inside the uint32 range', () => {
    expect(mixUint32(0x1234_5678)).toBe(mixUint32(0x1234_5678));
    for (const value of [0, -1, 1, 0xffff_ffff, 0xdead_beef, Number.MAX_SAFE_INTEGER]) {
      const mixed = mixUint32(value);
      expect(Number.isInteger(mixed)).toBe(true);
      expect(mixed).toBeGreaterThanOrEqual(0);
      expect(mixed).toBeLessThanOrEqual(0xffff_ffff);
    }
  });
});
