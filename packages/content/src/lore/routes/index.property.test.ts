import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';

import {
  LORE_SEARCH_QUERY_PARAM,
  decodeLoreRouteSegment,
  isCanonicalLoreCategory,
  isCanonicalLoreEntrySlug,
  loreCategoryPath,
  loreEntryPath,
  matchesLoreEntrySlug,
  parseLoreEntrySlug,
  readLoreSearchQuery,
  withLoreSearchQuery,
} from './index';

const version = PUBLISHED_VERSION_KEYS[0]!;
const lastSegment = (path: string) => path.split('/').at(-1)!;

/** Every string of length 0..`maxLength` over `alphabet`. */
function allStrings(alphabet: readonly string[], maxLength: number): string[] {
  let level = [''];
  const all = [''];
  for (let length = 1; length <= maxLength; length += 1) {
    level = level.flatMap((prefix) => alphabet.map((character) => prefix + character));
    all.push(...level);
  }
  return all;
}

// The escape, the escaped character and the escape's own spelling of it.
const ESCAPE_ALPHABET = ['~', '/', '2', 'F', '%', '-'];

describe('Lore route segments', () => {
  it('for every category, reads back the category its path names, as the canonical segment', () => {
    for (const category of LORE_CATEGORIES) {
      const segment = lastSegment(loreCategoryPath(version, category));
      expect(decodeLoreRouteSegment(segment)).toBe(category);
      expect(isCanonicalLoreCategory(segment, category)).toBe(true);
    }
  });

  it('for every title of up to five escape characters, reads back the entry its path names', () => {
    const titles = allStrings(ESCAPE_ALPHABET, 5).filter((title) => title !== '');
    expect(titles).toHaveLength(9330);
    for (const title of titles) {
      const entry = { id: title.length, category: LORE_CATEGORIES[0], title };
      const segment = lastSegment(loreEntryPath(version, entry));
      expect(segment.includes('/')).toBe(false);
      expect(parseLoreEntrySlug(segment)).toEqual({ id: entry.id, title });
      expect(isCanonicalLoreEntrySlug(segment, entry)).toBe(true);
    }
  });

  it('reads back the record number and title of any entry path', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
        fc.oneof(fc.string({ unit: 'binary', minLength: 1, maxLength: 12 }), fc.string({ unit: fc.constantFrom('~', '/', '%', '-', '2', 'F', ' ', '林'), minLength: 1, maxLength: 12 })),
        fc.constantFrom(...LORE_CATEGORIES),
        (id, title, category) => {
          const entry = { id, category, title };
          const segment = lastSegment(loreEntryPath(version, entry));
          expect(parseLoreEntrySlug(segment)).toEqual({ id, title });
          expect(matchesLoreEntrySlug(segment, entry)).toBe(true);
          expect(isCanonicalLoreEntrySlug(segment, entry)).toBe(true);
        },
      ),
      { numRuns: 300, seed: 20261241 },
    );
  });

  // Counterexample: the title '' (a Lore record admits it) gives the slug `0-`,
  // which parses as no entry, so the page its own link names answers 404.
  // No generated builtin Lore record has an empty title today; reported rather than changed.
  it.fails('reads back an entry with an empty title', () => {
    const entry = { id: 0, category: LORE_CATEGORIES[0], title: '' };
    expect(parseLoreEntrySlug(lastSegment(loreEntryPath(version, entry)))).toEqual({ id: 0, title: '' });
  });
});

describe('Lore search query', () => {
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
        const target = withLoreSearchQuery(href, query);
        if (query.trim() === '') {
          expect(target).toBe(href);
          return;
        }
        const url = new URL(target, 'https://wiki.example');
        const original = new URL(href, 'https://wiki.example');
        expect(readLoreSearchQuery(url.search)).toBe(query);
        expect(url.searchParams.getAll(LORE_SEARCH_QUERY_PARAM)).toHaveLength(1);
        expect([url.pathname, url.hash]).toEqual([original.pathname, original.hash]);
      }),
      { numRuns: 300, seed: 20261242 },
    );
  });
});
