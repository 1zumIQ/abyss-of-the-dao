import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  downloadRankingPageCodec,
  packageDownloadCountCodec,
  packageDownloadCountsCodec,
} from './download-rankings';

const asOf = '2026-08-23T00:00:00.000Z';
const packageIds = ['dlc:daoyuan.alpha', 'dlc:daoyuan.beta', 'dlc:daoyuan.gamma'] as const;
const KNOWN = new Set(['schemaVersion', 'data', 'asOf', 'items', 'packageId', 'downloadCount', 'rank', 'pn', 'ps', 'totalItems']);

// Fields a later writer of the same version may add, including names that shadow Object.prototype.
const additionsArb = fc.dictionary(
  fc.oneof(fc.string({ minLength: 1, maxLength: 8 }), fc.constantFrom('toString', 'constructor', 'hasOwnProperty')),
  fc.jsonValue({ maxDepth: 2 }),
  { maxKeys: 3 },
).map((additions) => Object.fromEntries(Object.entries(additions).filter(([key]) => !KNOWN.has(key) && key !== '__proto__')));

const countsArb = fc.array(fc.nat({ max: 1_000 }), { minLength: 1, maxLength: packageIds.length });

describe('download ranking codecs', () => {
  it('decode any same-version additive fields to the result without them', () => {
    fc.assert(
      fc.property(countsArb, additionsArb, additionsArb, (counts, dataAdditions, itemAdditions) => {
        const items = counts.map((downloadCount, index) => ({ packageId: packageIds[index]!, downloadCount }));
        const ranked = [...items].sort((left, right) => right.downloadCount - left.downloadCount)
          .map((item, index) => ({ rank: index + 1, ...item }));
        const cases = [
          [packageDownloadCountsCodec, { asOf, items }],
          [packageDownloadCountCodec, { asOf, ...items[0]! }],
          [downloadRankingPageCodec, { asOf, pn: 1, ps: 20, totalItems: ranked.length, items: ranked }],
        ] as const;
        for (const [codec, data] of cases) {
          const plain = codec.decode({ schemaVersion: 1, data });
          const extended = {
            ...dataAdditions,
            ...data,
            ...('items' in data ? { items: data.items.map((item) => ({ ...itemAdditions, ...item })) } : {}),
          };
          expect(codec.decode({ schemaVersion: 1, data: extended })).toEqual(plain);
        }
      }),
      { numRuns: 200, seed: 20261222 },
    );
  });
});
