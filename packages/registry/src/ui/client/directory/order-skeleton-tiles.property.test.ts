import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { resolveDirectorySkeletonTiles } from './order-skeleton-tiles';

const inputArb = fc.record({
  columns: fc.integer({ min: 1, max: 8 }),
  firstScreenHeightPx: fc.oneof(fc.double({ min: -100, max: 6_000, noNaN: true }), fc.constantFrom(0, 844, 2_400, 3_750)),
  itemCount: fc.integer({ min: 0, max: 400 }),
  minTileHeightPx: fc.oneof(fc.double({ min: 0, max: 900, noNaN: true }), fc.constantFrom(0, 1, 120.5, 360)),
});

describe('Directory skeleton tile count', () => {
  it('covers the first screen unless the directory has fewer items, and never shows more tiles than items', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const tiles = resolveDirectorySkeletonTiles(input);
        expect(Number.isInteger(tiles)).toBe(true);
        expect(tiles).toBeLessThanOrEqual(input.itemCount);
        if (input.itemCount > 0) expect(tiles).toBeGreaterThanOrEqual(1);
        if (tiles < input.itemCount) {
          // Each row is at least as tall as the shortest tile, so full rows bound the covered height from below.
          const fullRows = Math.floor(tiles / input.columns);
          expect(fullRows * Math.max(1, input.minTileHeightPx)).toBeGreaterThanOrEqual(input.firstScreenHeightPx);
        }
      }),
      { numRuns: 300, seed: 20261223 },
    );
  });

  it('never shows fewer tiles for a taller first screen or a larger directory', () => {
    fc.assert(
      fc.property(inputArb, fc.double({ min: 0, max: 2_000, noNaN: true }), fc.nat(100), (input, taller, more) => {
        const tiles = resolveDirectorySkeletonTiles(input);
        expect(resolveDirectorySkeletonTiles({ ...input, firstScreenHeightPx: input.firstScreenHeightPx + taller })).toBeGreaterThanOrEqual(tiles);
        expect(resolveDirectorySkeletonTiles({ ...input, itemCount: input.itemCount + more })).toBeGreaterThanOrEqual(tiles);
      }),
      { numRuns: 200, seed: 20261224 },
    );
  });
});
