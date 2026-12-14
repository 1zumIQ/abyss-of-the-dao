import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WIKI_CHARACTER_FACET_FIELDS } from './character-facets';
import {
  WIKI_ENTRY_TEXT_LIMITS,
  WIKI_ENTRY_TEXT_MAX_CODE_POINTS,
  wikiEntryContentSchema,
} from './entry-content';

/** `count` one-line values of `length` code points, distinct when `length` leaves room for an index. */
function lines(count: number, length: number, tag: string): string[] {
  return Array.from({ length: count }, (_, index) => {
    const unique = `${tag}${index}`;
    return length < unique.length ? unique.slice(0, Math.max(length, 1)) : unique.padEnd(length, 'x');
  });
}

// Each size mostly at or just below its limit, sometimes small or just above it.
const sizeArb = (limit: number) => fc.oneof(
  { weight: 12, arbitrary: fc.constantFrom(1, limit - 1, limit) },
  { weight: 1, arbitrary: fc.constantFrom(0, limit + 1) },
);

const contentArb = fc.record({
  kind: fc.constantFrom('character' as const, 'lore' as const),
  title: sizeArb(WIKI_ENTRY_TEXT_LIMITS.title),
  aliases: sizeArb(WIKI_ENTRY_TEXT_LIMITS.aliases),
  keywords: sizeArb(WIKI_ENTRY_TEXT_LIMITS.keywords),
  name: sizeArb(WIKI_ENTRY_TEXT_LIMITS.name),
  summary: sizeArb(WIKI_ENTRY_TEXT_LIMITS.summary),
  body: sizeArb(WIKI_ENTRY_TEXT_LIMITS.body),
  facet: sizeArb(WIKI_ENTRY_TEXT_LIMITS.title),
  extras: sizeArb(WIKI_ENTRY_TEXT_LIMITS.extras),
}).map((size) => {
  const shared = {
    title: '😀'.repeat(size.title),
    aliases: lines(size.aliases, size.name, 'a'),
    keywords: lines(size.keywords, size.name, 'k'),
    summary: 's'.repeat(size.summary),
    body: 'b'.repeat(size.body),
  };
  return size.kind === 'lore'
    ? { ...shared, kind: 'lore' as const, category: lines(1, size.name, 'c')[0]! }
    : {
      ...shared,
      kind: 'character' as const,
      facets: Object.fromEntries(WIKI_CHARACTER_FACET_FIELDS.map((field) => [field, lines(1, size.facet, field)[0]!])),
      extras: Object.fromEntries(lines(size.extras, size.name, 'e').map((name) => [name, lines(1, size.facet, 'v')[0]!])),
    };
});

function textLength(content: Record<string, unknown>): number {
  const values = (value: unknown): string[] => {
    if (typeof value === 'string') return [value];
    if (Array.isArray(value)) return value.flatMap(values);
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => [key, ...values(item)]);
    return [];
  };
  // Facet names are fixed; only their values are text.
  const { kind: _kind, facets, ...rest } = content;
  return [...values(rest), ...Object.values(facets ?? {}).flatMap(values)].reduce((sum, text) => sum + Array.from(text).length, 0);
}

describe('Wiki entry content limits', () => {
  it('admits no entry whose text exceeds the stated maximum', () => {
    let admitted = 0;
    fc.assert(
      fc.property(contentArb, (content) => {
        if (!wikiEntryContentSchema.safeParse(content).success) return;
        admitted += 1;
        expect(textLength(content)).toBeLessThanOrEqual(WIKI_ENTRY_TEXT_MAX_CODE_POINTS);
      }),
      { numRuns: 150, seed: 20261238 },
    );
    // The search reached admitted entries, many at their limits.
    expect(admitted).toBeGreaterThan(30);
  });
});
