import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { APPLAUSE_FEATURED_TOP_LIMIT } from '@daoyuan/applause/domain';
import { GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain/contracts';
import type { BuiltinGalleryCharacter } from '@/features/gallery/gallery';
import { GALLERY_ORDER_MODES } from '@/features/gallery/gallery';
import { orderGalleryCharacters, type GalleryOrderingOptions } from './gallery-ordering';

// Names include collation ties (a zero-width space, a decomposed accent) and repeats.
const nameArb = fc.constantFrom('林雪', '林雪​', 'é', 'é', '白芷', 'a', 'A', '');

function charactersArb(maxLength = 12): fc.Arbitrary<BuiltinGalleryCharacter[]> {
  return fc.uniqueArray(fc.integer({ min: 0, max: 40 }), { maxLength }).chain((ids) =>
    fc.tuple(...ids.map((id) => fc.record({
      name: nameArb,
      realmTier: fc.constantFrom(...REALM_TIERS),
      gender: fc.constantFrom(...GENDERS),
      world: fc.constantFrom(...WORLDS),
    }).map(({ name, realmTier, gender, world }): BuiltinGalleryCharacter => ({
      id,
      entryId: `wiki:${id}` as BuiltinGalleryCharacter['entryId'],
      name,
      aliases: [],
      affiliation: '',
      gender,
      world,
      realm: realmTier,
      realmTier,
      cardSummary: '',
    })))),
  );
}

function optionsArb(ids: readonly number[]): fc.Arbitrary<GalleryOrderingOptions> {
  const someIds = fc.array(fc.oneof(fc.constantFrom(...(ids.length ? ids : [0])), fc.integer({ min: 0, max: 60 })), { maxLength: 14 });
  const counts = fc.array(fc.tuple(fc.constantFrom(...(ids.length ? ids : [0])), fc.oneof(fc.nat(5), fc.constant(-1), fc.constant(0.5))), { maxLength: 20 })
    .map((entries) => new Map(entries));
  const completeCounts = fc.tuple(...ids.map(() => fc.nat(5))).map((values) => new Map(ids.map((id, index) => [id, values[index]!])));
  return fc.record({
    mode: fc.constantFrom(...GALLERY_ORDER_MODES),
    searchActive: fc.boolean(),
    shuffleSeed: fc.option(fc.integer(), { nil: null }),
    weeklyRanking: fc.oneof(
      fc.record({ state: fc.constantFrom('idle', 'loading', 'failed') as fc.Arbitrary<'idle' | 'loading' | 'failed'> }),
      fc.record({ state: fc.constant('ready' as const), counts: fc.oneof(counts, completeCounts) }),
    ),
    featuredTop: fc.option(fc.oneof(
      fc.constant({ state: 'unavailable' as const }),
      someIds.map((characterIds) => ({
        state: 'ready' as const,
        source: 'previous' as const,
        weekId: '2026-W30',
        characters: characterIds.map((characterId) => ({ characterId, week: 1 })),
      })),
    ), { nil: undefined }),
    featuredColumnCount: fc.option(fc.oneof(fc.integer({ min: -2, max: 14 }), fc.constant(Number.NaN)), { nil: undefined }),
    featureEnabled: fc.boolean(),
  });
}

const scenario = charactersArb().chain((characters) =>
  fc.tuple(fc.constant(characters), optionsArb(characters.map(({ id }) => id))));

const ids = (characters: readonly BuiltinGalleryCharacter[]) => characters.map(({ id }) => id);

describe('gallery ordering', () => {
  it('shows every candidate exactly once whatever the mode, ranking and featured row', () => {
    fc.assert(
      fc.property(scenario, ([characters, options]) => {
        const { characters: ordered } = orderGalleryCharacters(characters, options);
        expect([...ids(ordered)].sort((a, b) => a - b)).toEqual([...ids(characters)].sort((a, b) => a - b));
      }),
      { numRuns: 300, seed: 20261212 },
    );
  });

  it('keeps search results in their search order', () => {
    fc.assert(
      fc.property(scenario, ([characters, options]) => {
        const result = orderGalleryCharacters(characters, { ...options, searchActive: true });
        expect(ids(result.characters)).toEqual(ids(characters));
        expect(result.appliedMode).toBe('legacy');
      }),
      { numRuns: 100, seed: 20261213 },
    );
  });

  it('orders the same characters the same way whatever order they arrive in', () => {
    fc.assert(
      fc.property(
        scenario.chain(([characters, options]) =>
          fc.tuple(fc.constant(characters), fc.shuffledSubarray(characters, { minLength: characters.length }), fc.constant(options))),
        ([characters, shuffled, options]) => {
          const settled = { ...options, searchActive: false };
          expect(ids(orderGalleryCharacters(shuffled, settled).characters))
            .toEqual(ids(orderGalleryCharacters(characters, settled).characters));
        },
      ),
      { numRuns: 300, seed: 20261214 },
    );
  });

  it('features the first distinct listed candidates, at most one row of the Top limit', () => {
    fc.assert(
      fc.property(scenario, ([characters, options]) => {
        const result = orderGalleryCharacters(characters, { ...options, searchActive: false });
        if (result.featuredCount === 0) return;
        const top = options.featuredTop;
        if (top?.state !== 'ready') throw new Error('a ready row needs a ready Top');
        const present = new Set(ids(characters));
        const expected = [...new Set(top.characters.map(({ characterId }) => characterId).filter((id) => present.has(id)))]
          .slice(0, Math.min(options.featuredColumnCount!, APPLAUSE_FEATURED_TOP_LIMIT));

        expect(result.featuredCount).toBe(expected.length);
        expect(ids(result.characters).slice(0, expected.length)).toEqual(expected);
      }),
      { numRuns: 300, seed: 20261215 },
    );
  });

  it('ranks by weekly count only when every candidate has a whole, non-negative count', () => {
    fc.assert(
      fc.property(scenario, ([characters, options]) => {
        const settled = { ...options, searchActive: false, featureEnabled: false, shuffleSeed: options.shuffleSeed ?? 0 };
        const result = orderGalleryCharacters(characters, settled);
        const counts = settled.weeklyRanking?.state === 'ready' ? settled.weeklyRanking.counts : undefined;
        const complete = counts !== undefined
          && characters.every(({ id }) => Number.isInteger(counts.get(id)) && counts.get(id)! >= 0);
        const ranked = settled.mode === 'ranked' && complete;

        expect(result.appliedMode).toBe(ranked ? 'ranked' : settled.mode === 'legacy' ? 'legacy' : 'random');
        if (ranked) {
          const ordered = result.characters.map(({ id }) => counts.get(id)!);
          expect(ordered).toEqual([...ordered].sort((a, b) => b - a));
        }
      }),
      { numRuns: 300, seed: 20261216 },
    );
  });
});
