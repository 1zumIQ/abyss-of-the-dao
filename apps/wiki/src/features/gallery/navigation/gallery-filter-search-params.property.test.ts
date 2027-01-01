import fc from 'fast-check';
import { createLoader, createSerializer } from 'nuqs';
import { describe, expect, it } from 'vitest';
import { GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain/contracts';
import { WORKSHOP_LIST_PACKAGE_PARAM } from '@daoyuan/content/wiki-dataset/routes';
import { BUILTIN_GALLERY_AFFILIATIONS } from '@/features/gallery/filter-characters';
import { GALLERY_ORDER_MODES } from '@/features/gallery/gallery';
import { GALLERY_SEARCH_MODE_VALUES } from '@/features/gallery/gallery-search-modes';
import {
  buildGalleryFilterBackgroundSearch,
  GALLERY_FILTER_RESET,
  galleryFilterSearchParams,
  mergeGalleryFilterSearch,
  type GalleryFilterValues,
} from './gallery-filter-search-params';

const loadGalleryUrl = createLoader(galleryFilterSearchParams);
const serializeGalleryUrl = createSerializer(galleryFilterSearchParams);
const defaults = loadGalleryUrl('');

// Text that URL encoding and nuqs list escaping both treat specially.
const trickyChar = fc.constantFrom(',', '%', '%2C', '%25', '+', ' ', '&', '=', '?', '#', '/', ' ', '𠀀', '界', 'a');
const trickyText = fc.array(fc.oneof(trickyChar, fc.string({ maxLength: 3 })), { maxLength: 6 }).map((parts) => parts.join(''));
const nonEmpty = trickyText.filter((value) => value.length > 0);
// Published factions and package IDs are comma-separated lists, so only a world may contain a comma.
const commaFree = nonEmpty.map((value) => value.replaceAll(',', '')).filter((value) => value.length > 0);

const selection = (domain: readonly string[], custom: fc.Arbitrary<string>) =>
  fc.array(fc.oneof(fc.constantFrom(...domain), custom), { maxLength: 6 });

const filterValues: fc.Arbitrary<GalleryFilterValues> = fc.record({
  q: trickyText,
  searchMode: fc.constantFrom(...GALLERY_SEARCH_MODE_VALUES),
  gender: selection(GENDERS, commaFree),
  world: fc.option(selection(WORLDS, nonEmpty), { nil: null }),
  realm: selection(REALM_TIERS, commaFree),
  affiliation: selection(BUILTIN_GALLERY_AFFILIATIONS, commaFree),
  [WORKSHOP_LIST_PACKAGE_PARAM]: fc.option(fc.array(commaFree, { maxLength: 4 }), { nil: null }),
  favorites: fc.boolean(),
  sort: fc.constantFrom(...GALLERY_ORDER_MODES),
}) as fc.Arbitrary<GalleryFilterValues>;

const members = (values: readonly string[] | null) => (values === null ? null : [...new Set(values)].sort());
const SET_KEYS = ['gender', 'world', 'realm', 'affiliation', WORKSHOP_LIST_PACKAGE_PARAM] as const;

function expectSameSelection(actual: GalleryFilterValues, expected: GalleryFilterValues) {
  expect({ q: actual.q, searchMode: actual.searchMode, favorites: actual.favorites, sort: actual.sort })
    .toEqual({ q: expected.q, searchMode: expected.searchMode, favorites: expected.favorites, sort: expected.sort });
  for (const key of SET_KEYS) expect(members(actual[key]), key).toEqual(members(expected[key]));
}

describe('gallery filter URL state', () => {
  it('reads back every filter a Gallery URL writes, custom worlds and factions included', () => {
    fc.assert(
      fc.property(filterValues, (values) => {
        expectSameSelection(loadGalleryUrl(serializeGalleryUrl(values)), values);
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });

  it('keeps open-set values and only domain values of closed sets through a modal background search', () => {
    fc.assert(
      fc.property(filterValues, (values) => {
        const search = buildGalleryFilterBackgroundSearch(values) ?? '';
        const restored = mergeGalleryFilterSearch(defaults, new URLSearchParams(search));
        const inDomain = (selected: readonly string[], domain: readonly string[]) =>
          selected.filter((value) => domain.includes(value));

        expectSameSelection(restored, {
          ...values,
          gender: inDomain(values.gender, GENDERS),
          realm: inDomain(values.realm, REALM_TIERS),
        });
      }),
      { numRuns: 300, seed: 20261209 },
    );
  });

  // A closed set's out-of-domain values are written once and dropped on read (by design), so a
  // search is canonical after one read: reading and rewriting it again changes nothing.
  it('rewrites a background search it has read back to the same search', () => {
    const reread = (search: string | undefined) =>
      buildGalleryFilterBackgroundSearch(mergeGalleryFilterSearch(defaults, new URLSearchParams(search ?? '')));
    fc.assert(
      fc.property(filterValues, (values) => {
        const canonical = reread(buildGalleryFilterBackgroundSearch(values));
        expect(reread(canonical)).toBe(canonical);
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });

  it('clears every filter on reset while keeping the order and search mode', () => {
    fc.assert(
      fc.property(filterValues, (values) => {
        const reset = loadGalleryUrl(serializeGalleryUrl({ ...values, ...GALLERY_FILTER_RESET }));
        expectSameSelection(reset, { ...defaults, sort: values.sort, searchMode: values.searchMode });
      }),
      { numRuns: 100, seed: 20261211 },
    );
  });
});
