import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CATALOG_SEARCH_QUERY_PARAM,
  readCatalogSearchQuery,
  withCatalogSearchQuery,
} from './search-query';

describe('Catalog search query', () => {
  const hrefArb = fc.tuple(
    fc.array(fc.stringMatching(/^[a-z0-9%~-]{1,6}$/u), { maxLength: 3 }),
    fc.constantFrom('', '#top', '#a?b'),
  ).map(([segments, hash]) => `/${segments.join('/')}${hash}`);
  const queryArb = fc.oneof(
    fc.string({ unit: 'binary', maxLength: 12 }),
    fc.string({ unit: fc.constantFrom('a', ' ', '+', '&', '=', '#', '?', '%', '林'), maxLength: 8 }),
  );

  it('carries any non-blank query to the target and leaves its path and hash as they were', () => {
    fc.assert(
      fc.property(hrefArb, queryArb, (href, query) => {
        const target = withCatalogSearchQuery(href, query);
        if (query.trim() === '') {
          expect(target).toBe(href);
          return;
        }
        const url = new URL(target, 'https://wiki.example');
        const original = new URL(href, 'https://wiki.example');
        expect(readCatalogSearchQuery(url.search)).toBe(query);
        expect(url.searchParams.getAll(CATALOG_SEARCH_QUERY_PARAM)).toHaveLength(1);
        expect([url.pathname, url.hash]).toEqual([original.pathname, original.hash]);
      }),
      { numRuns: 300, seed: 20261242 },
    );
  });
});
