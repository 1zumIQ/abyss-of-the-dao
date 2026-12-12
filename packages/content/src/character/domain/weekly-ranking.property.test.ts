import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { REALM_TIERS } from './contracts';
import {
  compareWeeklyCharacters,
  selectTopWeeklyCharacters,
  type WeeklySortableCharacter,
} from './weekly-ranking';

/** Names that collate equal or close under zh-CN, so ties reach the ID. */
const nameArb = fc.constantFrom('韩立', '韩立​', '南宫婉', 'a', 'A', 'é', 'é', '甲');

const rosterArb = fc.uniqueArray(
  fc.record({
    id: fc.integer({ min: 1, max: 10_000 }),
    name: nameArb,
    realmTier: fc.constantFrom(...REALM_TIERS),
    count: fc.nat(4),
  }),
  { selector: ({ id }) => id, maxLength: 12 },
);

function split(roster: readonly (WeeklySortableCharacter & { count: number })[]) {
  return {
    characters: roster.map(({ id, name, realmTier }) => ({ id, name, realmTier })),
    counts: new Map(roster.map(({ id, count }) => [id, count])),
  };
}

describe('weekly character ranking', () => {
  it('orders characters with distinct IDs strictly and transitively', () => {
    fc.assert(
      fc.property(rosterArb, (roster) => {
        const { characters, counts } = split(roster);
        for (const a of characters) {
          for (const b of characters) {
            const ab = Math.sign(compareWeeklyCharacters(a, b, counts));
            expect(ab + Math.sign(compareWeeklyCharacters(b, a, counts))).toBe(0);
            expect(ab === 0).toBe(a.id === b.id);
            for (const c of characters) {
              if (ab < 0 && compareWeeklyCharacters(b, c, counts) < 0) {
                expect(compareWeeklyCharacters(a, c, counts)).toBeLessThan(0);
              }
            }
          }
        }
      }),
      { numRuns: 100, seed: 20261208 },
    );
  });

  it('selects the same leaders, highest count first, whatever order the roster arrives in', () => {
    fc.assert(
      fc.property(rosterArb.chain((roster) => fc.tuple(
        fc.constant(roster),
        fc.shuffledSubarray(roster, { minLength: roster.length, maxLength: roster.length }),
        fc.integer({ min: 1, max: 14 }),
      )), ([roster, shuffled, limit]) => {
        const { characters, counts } = split(roster);
        const selected = selectTopWeeklyCharacters(characters, counts, limit);
        const reordered = selectTopWeeklyCharacters(split(shuffled).characters, counts, limit);
        expect(reordered.map(({ id }) => id)).toEqual(selected.map(({ id }) => id));
        expect(selected).toHaveLength(Math.min(limit, characters.length));
        const selectedCounts = selected.map(({ id }) => counts.get(id)!);
        expect(selectedCounts).toEqual([...selectedCounts].sort((left, right) => right - left));
        const lowestSelected = Math.min(...selectedCounts);
        const excluded = characters.filter(({ id }) => !selected.some((chosen) => chosen.id === id));
        for (const { id } of excluded) expect(counts.get(id)!).toBeLessThanOrEqual(lowestSelected);
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });
});
