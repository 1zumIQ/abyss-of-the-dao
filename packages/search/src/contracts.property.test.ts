import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { searchShardName, searchShardPrefixes } from '@daoyuan/search/contracts';
import { searchShardBits } from '@daoyuan/search/resource';
import { runPromise } from '@daoyuan/effect-kit/run';

const SCOPES = ['characters', 'lore', 'fortunes'] as const;
// The empty prefix names an unsharded scope; bit strings name its shards.
const PREFIXES = ['', '0', '1', '00', '01', '10', '11'] as const;

function subsets<T>(items: readonly T[]): T[][] {
  return Array.from({ length: 2 ** items.length }, (_, mask) => items.filter((_, bit) => mask & (1 << bit)));
}

describe('search shard names', () => {
  it('for every scope and every set of shard prefixes, reads back exactly its own prefixes beside other scopes', () => {
    for (const scope of SCOPES) {
      for (const own of subsets(PREFIXES)) {
        // Every other scope publishes a shard of every prefix.
        const names = [
          ...own.map((prefix) => searchShardName(scope, prefix)),
          ...SCOPES.filter((other) => other !== scope).flatMap((other) => PREFIXES.map((prefix) => searchShardName(other, prefix))),
        ];
        expect(searchShardPrefixes(scope, names.reverse())).toEqual([...own].sort());
      }
    }
  });

  it('takes the leading bits of the SHA-256 of the UTF-8 key', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 12, unit: 'binary' }), fc.integer({ min: 0, max: 40 }), async (key, depth) => {
        const digest = createHash('sha256').update(Buffer.from(key, 'utf8')).digest();
        const expected = [...digest].map((byte) => byte.toString(2).padStart(8, '0')).join('').slice(0, depth);
        expect(await runPromise(searchShardBits(key, depth))).toBe(expected);
      }),
      { numRuns: 200, seed: 20261215 },
    );
  });
});
