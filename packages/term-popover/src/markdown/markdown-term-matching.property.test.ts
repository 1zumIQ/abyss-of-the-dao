import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';

import type { MarkdownTermLink } from './markdown-term-links';
import { markdownTermMatching, type MarkdownTermMatchingInput } from './markdown-term-matching';

const termArb = fc.constantFrom('林青', '玉灵宫', '青', ' 林青 ', '');
const linkArb = fc.record({
  terms: fc.array(termArb, { maxLength: 3 }),
  href: fc.constantFrom('/c/1', '/c/2', '/l/1', ''),
}).map((link): MarkdownTermLink => link);

// A small pool of shared arrays, so later inputs reuse earlier cache entries.
const poolArb = fc.record({
  names: fc.array(fc.array(termArb, { maxLength: 3 }), { minLength: 1, maxLength: 3 }),
  links: fc.array(fc.array(linkArb, { maxLength: 3 }), { minLength: 1, maxLength: 3 }),
  excludes: fc.array(fc.array(termArb, { maxLength: 2 }), { minLength: 1, maxLength: 3 }),
});

const pick = <T,>(items: readonly T[], index: number) => items[index % items.length]!;

/** What a caller observes of one matching: its candidates and what a probe text matches. */
function observed(input: MarkdownTermMatchingInput) {
  const { candidates, candidateById, matcher } = markdownTermMatching(input);
  return {
    candidates: candidates.map(({ id, terms, badgeLabel }) => ({ id, terms, badgeLabel })),
    ids: [...candidateById.keys()],
    matches: matcher?.findMatches('林青入玉灵宫，青').map(({ start, text, primary }) => [start, text, primary.id]) ?? null,
  };
}

describe('markdownTermMatching cache', () => {
  it('answers a cached input as it answers an equal input of fresh arrays', () => {
    fc.assert(
      fc.property(
        poolArb,
        fc.array(fc.record({
          locale: fc.constantFrom(...SUPPORTED_LOCALES),
          linkCharacters: fc.boolean(),
          names: fc.nat(),
          characterLinks: fc.option(fc.nat(), { nil: undefined }),
          loreLinks: fc.option(fc.nat(), { nil: undefined }),
          excludeNames: fc.nat(),
          excludeNamesAsSet: fc.boolean(),
          excludeLoreTerms: fc.nat(),
        }), { minLength: 1, maxLength: 6 }),
        (pool, requests) => {
          for (const request of requests) {
            const excludeNames = pick(pool.excludes, request.excludeNames);
            const input: MarkdownTermMatchingInput = {
              locale: request.locale,
              linkCharacters: request.linkCharacters,
              characterNames: pick(pool.names, request.names),
              characterLinks: request.characterLinks === undefined ? undefined : pick(pool.links, request.characterLinks),
              loreLinks: request.loreLinks === undefined ? undefined : pick(pool.links, request.loreLinks),
              excludeNames: request.excludeNamesAsSet ? new Set(excludeNames) : excludeNames,
              excludeLoreTerms: pick(pool.excludes, request.excludeLoreTerms),
            };
            const fresh = structuredClone(input);
            expect(observed(input)).toEqual(observed(fresh));
          }
        },
      ),
      { numRuns: 200, seed: 20261222 },
    );
  });
});
