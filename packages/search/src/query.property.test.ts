import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  findSearchHighlightRanges,
  normalizeSearchQuery,
  searchHighlightTerms,
} from '@daoyuan/search/query';
import { derivePinyinQuery } from '@daoyuan/search/query/pinyin';
import {
  createCatalogSearchRanker,
  type SearchHit,
} from '@daoyuan/search/ranking';

const unicodeFragmentArb = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        'a',
        'A',
        'Ａ',
        'İ',
        'Í',
        'Ì',
        'Ĩ',
        'I\u0307',
        'i\u0307',
        'ß',
        'ﬁ',
        'x',
        ' ',
        '林雪',
        '道渊',
        '😀',
        'e\u0301',
      ),
      fc.string({ maxLength: 6 }),
    ),
    { maxLength: 16 },
  )
  .map((parts) => parts.join(''));

function referenceRankCatalogItems<T>(
  items: readonly T[],
  hits: readonly SearchHit<string, 'orama' | 'substring'>[],
  getKey: (item: T) => string,
): T[] {
  const indexed = new Map<string, { item: T; position: number }>();
  for (let i = 0; i < items.length; i += 1) {
    indexed.set(getKey(items[i]!), { item: items[i]!, position: i });
  }
  const sorted = [...hits].sort((left, right) => {
    if (left.matchTier !== right.matchTier) return left.matchTier - right.matchTier;
    if (left.score !== right.score) return right.score - left.score;
    const leftPos = indexed.get(left.key)?.position ?? Number.MAX_SAFE_INTEGER;
    const rightPos = indexed.get(right.key)?.position ?? Number.MAX_SAFE_INTEGER;
    if (leftPos !== rightPos) return leftPos - rightPos;
    return left.key.localeCompare(right.key, 'en');
  });
  const result: T[] = [];
  for (const hit of sorted) {
    const match = indexed.get(hit.key);
    if (match !== undefined) result.push(match.item);
  }
  return result;
}

describe('search query and ranking invariants', () => {
  it('keeps normalizeSearchQuery idempotent across Unicode inputs', () => {
    fc.assert(
      fc.property(unicodeFragmentArb, (query) => {
        const normalized = normalizeSearchQuery(query);
        expect(normalizeSearchQuery(normalized)).toBe(normalized);
      }),
      { numRuns: 250, seed: 20261244 },
    );
  });

  it('produces sorted, non-overlapping, in-bounds highlight ranges that match the query', () => {
    fc.assert(
      fc.property(unicodeFragmentArb, unicodeFragmentArb, (text, query) => {
        const ranges = findSearchHighlightRanges(text, query);
        const terms = searchHighlightTerms(query);
        for (let i = 0; i < ranges.length; i += 1) {
          const range = ranges[i]!;
          expect(Number.isInteger(range.start)).toBe(true);
          expect(Number.isInteger(range.end)).toBe(true);
          expect(range.start).toBeGreaterThanOrEqual(0);
          expect(range.end).toBeGreaterThan(range.start);
          expect(range.end).toBeLessThanOrEqual(text.length);
          if (i > 0) {
            expect(range.start).toBeGreaterThanOrEqual(ranges[i - 1]!.end);
          }
          if (terms.length > 0 && /^[\p{ASCII}]*$/u.test(text)) {
            const slice = text.slice(range.start, range.end).toLocaleLowerCase();
            expect(terms.some((term) => slice.includes(term))).toBe(true);
          }
        }
      }),
      { numRuns: 250, seed: 20261246 },
    );
  });

  it('matches an independent reference ranking oracle across duplicate and missing keys', () => {
    const itemArb = fc.record({
      id: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'),
      label: fc.string({ maxLength: 8 }),
    });
    const hitArb: fc.Arbitrary<SearchHit<string, 'orama' | 'substring'>> = fc.record({
      key: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f', 'missing'),
      matchTier: fc.constantFrom<0 | 1 | 2 | 3 | 4>(0, 1, 2, 3, 4),
      score: fc.double({ min: 0, max: 100, noNaN: true, noDefaultInfinity: true }),
      provider: fc.constantFrom<'orama' | 'substring'>('orama', 'substring'),
    });

    fc.assert(
      fc.property(
        fc.array(itemArb, { maxLength: 12 }),
        fc.array(hitArb, { maxLength: 16 }),
        (items, hits) => {
          const ranker = createCatalogSearchRanker(items, (item) => item.id);
          expect(ranker(hits)).toEqual(referenceRankCatalogItems(items, hits, (item) => item.id));
        },
      ),
      { numRuns: 200, seed: 20261245 },
    );
  });
});

const TONE_MARKS: Readonly<Record<string, string>> = {
  a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ',
};
const syllableArb = fc.record({
  syllable: fc.constantFrom('xi', 'an', 'lin', 'ruo', 'you', 'lü', 'nü', 'zhong', 'e'),
  tone: fc.integer({ min: 0, max: 4 }),
  upper: fc.boolean(),
});
const separatorArb = fc.constantFrom('', ' ', "'", '’');

/** A syllable with its first vowel marked for `tone` (0 for none). */
function marked(syllable: string, tone: number): string {
  if (tone === 0) return syllable;
  const index = Array.from(syllable).findIndex((letter) => letter in TONE_MARKS);
  return index === -1 ? syllable : `${syllable.slice(0, index)}${TONE_MARKS[syllable[index]!]![tone - 1]}${syllable.slice(index + 1)}`;
}

describe('pinyin query derivation', () => {
  it('derives the toneless syllables whatever tone marks, case and separators the query uses', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(syllableArb, separatorArb), { minLength: 1, maxLength: 4 }), (parts) => {
        const query = parts.map(([{ syllable, tone, upper }, separator], index) => {
          const written = marked(syllable, tone);
          return `${index === 0 ? '' : separator}${upper ? written.toUpperCase() : written}`;
        }).join('');
        const compact = parts.map(([{ syllable }]) => syllable.replaceAll('ü', 'v')).join('');
        expect(derivePinyinQuery(query)).toEqual({ compact, useInitials: compact.length >= 2 });
      }),
      { numRuns: 200, seed: 20261225 },
    );
  });

  // Open counterexample: a tone number before a separator rejects the query.
  // Minimal: 'xi1 xi' derives null, while 'xi1xi', 'xi xi' and 'xī xi' derive
  // 'xixi'. Separators must sit between letters, and a digit is not one.
  it.fails('derives the toneless syllables when each syllable carries a tone number', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(syllableArb, separatorArb), { minLength: 1, maxLength: 4 }), (parts) => {
        const query = parts.map(([{ syllable, tone }, separator], index) => (
          `${index === 0 ? '' : separator}${syllable}${tone === 0 ? '' : tone}`
        )).join('');
        const compact = parts.map(([{ syllable }]) => syllable.replaceAll('ü', 'v')).join('');
        expect(derivePinyinQuery(query)).toEqual({ compact, useInitials: compact.length >= 2 });
      }),
      { numRuns: 200, seed: 20261226 },
    );
  });
});
