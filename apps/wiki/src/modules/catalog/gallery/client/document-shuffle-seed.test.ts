import { describe, expect, test, vi } from 'vitest';
import { getOrCreateDocumentShuffleSeed } from './document-shuffle-seed';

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
