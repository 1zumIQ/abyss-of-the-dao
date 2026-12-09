import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { resolveGridGeometry } from './grid-geometry';
import { getOrCreateDocumentShuffleSeed, mixUint32 } from './stable-random';

const EPSILON = 1e-9;

describe('grid geometry', () => {
  it('fits the most columns of at least the minimum card width, filling the row exactly', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 4_000, noNaN: true }),
        fc.double({ min: 1, max: 600, noNaN: true }),
        fc.double({ min: 0, max: 64, noNaN: true }),
        (width, cardMinPx, gapPx) => {
          const { columns, columnWidth } = resolveGridGeometry({ width, cardMinPx, gapPx });
          expect(Number.isInteger(columns)).toBe(true);
          expect(columns).toBeGreaterThanOrEqual(1);
          expect(columns * columnWidth + gapPx * (columns - 1)).toBeCloseTo(width, 6);
          // More than one column only when each still meets the minimum; one more would not.
          if (columns > 1) expect(columnWidth).toBeGreaterThanOrEqual(cardMinPx - EPSILON * cardMinPx);
          expect((width - gapPx * columns) / (columns + 1)).toBeLessThan(cardMinPx + EPSILON * cardMinPx);
        },
      ),
      { numRuns: 300, seed: 20261256 },
    );
  });

  it('uses a positive fixed column count as given, whatever the width', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 4_000, noNaN: true }),
        fc.integer({ min: 1, max: 6 }),
        fc.double({ min: 0, max: 64, noNaN: true }),
        (width, fixedColumns, gapPx) => {
          const { columns, columnWidth } = resolveGridGeometry({ width, cardMinPx: 200, gapPx, fixedColumns });
          expect(columns).toBe(fixedColumns);
          expect(columns * columnWidth + gapPx * (columns - 1)).toBeCloseTo(width, 6);
        },
      ),
      { numRuns: 200, seed: 20261257 },
    );
  });
});

describe('stable random', () => {
  it('mixes any number into an unsigned 32-bit value that depends only on its uint32 form', () => {
    fc.assert(
      fc.property(fc.integer({ min: -(2 ** 40), max: 2 ** 40 }), (value) => {
        const mixed = mixUint32(value);
        expect(Number.isInteger(mixed) && mixed >= 0 && mixed <= 0xffff_ffff).toBe(true);
        expect(mixUint32(value >>> 0)).toBe(mixed);
      }),
      { numRuns: 200, seed: 20261258 },
    );
  });

  it('keeps the first seed of a document for every later read', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -(2 ** 33), max: 2 ** 33 }), { minLength: 1, maxLength: 5 }), (seeds) => {
        const documentScope = {};
        const read = seeds.map((seed) => getOrCreateDocumentShuffleSeed(documentScope, () => seed));
        expect(read).toEqual(seeds.map(() => seeds[0]! >>> 0));
      }),
      { numRuns: 200, seed: 20261259 },
    );
  });
});
