import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain/contracts';
import type { WorkshopGalleryCharacter } from '@/features/gallery/gallery';
import {
  carriedGalleryFilterOptions,
  facetFilters,
  filterCharacters,
  GALLERY_FACETS,
  type GalleryFacet,
} from './filter-characters';

// Workshop characters carry open worlds and factions next to the game's values.
const customValue = fc.constantFrom('Sky, Sea', 'Sun Hall', '%2C', '界外', '');
const workshopCharacter = fc.record({
  index: fc.nat(),
  gender: fc.constantFrom(...GENDERS),
  world: fc.oneof(fc.constantFrom(...WORLDS), customValue),
  realmTier: fc.constantFrom(...REALM_TIERS),
  affiliations: fc.array(fc.oneof(fc.constantFrom('天剑宗', '散修'), customValue), { maxLength: 3 }),
  packageId: fc.constantFrom('pkg-a', 'pkg-b'),
}).map(({ index, gender, world, realmTier, affiliations, packageId }): WorkshopGalleryCharacter => ({
  entryId: `workshop:${index}` as WorkshopGalleryCharacter['entryId'],
  name: `c${index}`,
  aliases: [],
  affiliation: affiliations.join('、'),
  affiliations,
  gender,
  world,
  realm: realmTier,
  realmTier,
  cardSummary: '',
  packageId,
}));
const charactersArb = fc.array(workshopCharacter, { maxLength: 10 });

/** The values each facet reads from a character, written out independently of the module. */
const carriedBy: Record<GalleryFacet, (character: WorkshopGalleryCharacter) => readonly string[]> = {
  gender: ({ gender }) => [gender],
  world: ({ world }) => [world],
  realm: ({ realmTier }) => [realmTier],
  affiliation: ({ affiliations }) => affiliations?.length ? affiliations : ['未知'],
};
const GAME_ORDER: Partial<Record<GalleryFacet, readonly string[]>> = { gender: GENDERS, world: WORLDS, realm: REALM_TIERS };

const shownBy = (...input: Parameters<typeof filterCharacters>) => filterCharacters(...input).shown;

const noOtherFilters = { packageIds: null, locationIds: new Set(), favoritesOnly: false, favoriteIds: new Set<never>() };

describe('Workshop gallery filters', () => {
  it('offers each carried value exactly once, the game values first in game order', () => {
    fc.assert(
      fc.property(charactersArb, (characters) => {
        const options = carriedGalleryFilterOptions(characters);
        for (const facet of GALLERY_FACETS) {
          const offered = options[facet].flatMap((section) => section.values);
          const carried = new Set(characters.flatMap(carriedBy[facet]));
          expect(new Set(offered), facet).toEqual(carried);
          expect(offered.length, facet).toBe(carried.size);
          const order = GAME_ORDER[facet];
          if (order) {
            const gamePart = offered.filter((value) => order.includes(value));
            expect(offered.slice(0, gamePart.length)).toEqual(gamePart);
            expect(gamePart).toEqual(order.filter((value) => carried.has(value)));
          }
        }
      }),
      { numRuns: 200, seed: 20261217 },
    );
  });

  it('shows every character while every option is selected', () => {
    fc.assert(
      fc.property(charactersArb, (characters) => {
        const facets = facetFilters(carriedGalleryFilterOptions(characters), (_facet, options) => new Set(options));
        expect(shownBy(characters, { facets, ...noOtherFilters })).toEqual(characters);
      }),
      { numRuns: 200, seed: 20261218 },
    );
  });

  it('keeps exactly the characters that carry a selected value, in their order', () => {
    fc.assert(
      fc.property(
        charactersArb,
        fc.constantFrom(...GALLERY_FACETS),
        fc.infiniteStream(fc.boolean()),
        (characters, narrowed, picks) => {
          const options = carriedGalleryFilterOptions(characters);
          const selectedValues = new Set<string>();
          const facets = facetFilters(options, (facet, values) => {
            if (facet !== narrowed) return new Set(values);
            for (const value of values) if (picks.next().value) selectedValues.add(value);
            return selectedValues;
          });
          const everySelected = options[narrowed].flatMap((section) => section.values).every((value) => selectedValues.has(value));
          const expected = characters.filter((character) =>
            everySelected || carriedBy[narrowed](character).some((value) => selectedValues.has(value)));

          expect(shownBy(characters, { facets, ...noOtherFilters })).toEqual(expected);
        },
      ),
      { numRuns: 300, seed: 20261219 },
    );
  });

  it('reaches exactly the options that would show a character if they alone were selected', () => {
    fc.assert(
      fc.property(charactersArb, fc.infiniteStream(fc.boolean()), (characters, picks) => {
        const options = carriedGalleryFilterOptions(characters);
        const facets = facetFilters(options, (_facet, values) => new Set(values.filter(() => picks.next().value)));
        const { options: reach } = filterCharacters(characters, { facets, ...noOtherFilters });
        for (const facet of GALLERY_FACETS) {
          const shows = facets[facet].options.filter((option) => (
            shownBy(characters, { facets: { ...facets, [facet]: { ...facets[facet], selected: new Set([option]) } }, ...noOtherFilters }).length > 0
          ));
          expect(facets[facet].options.filter((option) => reach[facet].has(option))).toEqual(shows);
        }
      }),
      { numRuns: 200, seed: 20261224 },
    );
  });
});
