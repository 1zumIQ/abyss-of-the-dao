import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  WIKI_CHARACTER_FACET_FIELDS,
  WIKI_CHARACTER_FACET_UNKNOWN,
  builtinWikiCharacterFacetValues,
  normalizeWikiCharacterFacetValue,
  normalizeWikiCharacterFacets,
  type WikiCharacterFacetField,
} from './character-facets';

const fieldArb = fc.constantFrom(...WIKI_CHARACTER_FACET_FIELDS);

/** Facet text as writers type it: builtin values respelled, open values, separators and "unknown". */
const facetTextArb = (field: WikiCharacterFacetField) => {
  const builtin = builtinWikiCharacterFacetValues(field);
  const respelled = (builtin.length === 0 ? fc.constant('open') : fc.constantFrom(...builtin)).chain((value) => fc.constantFrom(
    value,
    ` ${value}　`,
    value.split('').join(' '),
    value.toUpperCase(),
    value.normalize('NFD'),
  ));
  const part = fc.oneof(
    respelled,
    fc.constantFrom(WIKI_CHARACTER_FACET_UNKNOWN, '', ' ', 'Mod World', 'é', 'Ａ'),
    fc.string({ maxLength: 4 }),
  );
  return fc.tuple(fc.array(part, { minLength: 1, maxLength: 4 }), fc.array(fc.constantFrom('、', ',', '，', ';', '/', '／', '+'), { minLength: 3, maxLength: 3 }))
    .map(([parts, separators]) => parts.map((value, index) => (index === 0 ? value : `${separators[index % 3]}${value}`)).join(''));
};

describe('Wiki character facets', () => {
  it('stores a facet value that normalizes to itself again', () => {
    fc.assert(
      fc.property(fieldArb.chain((field) => fc.tuple(fc.constant(field), facetTextArb(field))), ([field, text]) => {
        const stored = normalizeWikiCharacterFacetValue(field, text);
        if (stored === null) return;
        expect(stored).toBe(stored.trim());
        expect(stored).not.toBe(WIKI_CHARACTER_FACET_UNKNOWN);
        expect(normalizeWikiCharacterFacetValue(field, stored)).toBe(stored);
      }),
      { numRuns: 300, seed: 20261236 },
    );
  });

  it('stores builtin values in their builtin spelling, for every builtin value', () => {
    for (const field of WIKI_CHARACTER_FACET_FIELDS) {
      for (const value of builtinWikiCharacterFacetValues(field)) {
        expect(normalizeWikiCharacterFacetValue(field, ` ${value.normalize('NFD')} `)).toBe(value);
      }
    }
  });

  it('stores a set of facets that stores unchanged again', () => {
    const facetsArb = fc.record(
      Object.fromEntries(WIKI_CHARACTER_FACET_FIELDS.map((field) => [field, facetTextArb(field)])) as Record<WikiCharacterFacetField, fc.Arbitrary<string>>,
      { requiredKeys: [] },
    );
    fc.assert(
      fc.property(facetsArb, (facets) => {
        const stored = normalizeWikiCharacterFacets(facets);
        expect(normalizeWikiCharacterFacets(stored)).toEqual(stored);
        expect(Object.keys(stored)).toEqual(WIKI_CHARACTER_FACET_FIELDS.filter((field) => field in stored));
      }),
      { numRuns: 200, seed: 20261237 },
    );
  });
});
