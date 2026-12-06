import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  createResolvedTermMatcher,
  resolveTermCandidates,
  type TermResolutionCandidate,
} from './term-resolution';

/**
 * Property suite for Bug Classes P09 & P10 (Terms matching priority, exact-title
 * dominance, non-overlap, blank-term guard, and excludeTerms isolation).
 * Historical fix commits guarded: 3967333f1, 7222d4303, 26b0aa399.
 */

const termAtomArb = fc.constantFrom('剑', '剑修', '天剑宗', '道渊', '林雪', '仙界', '灵根', '金丹');

describe('ResolvedTermMatcher non-overlap, exact-title priority & blank-term safety', () => {
  it('guarantees non-overlapping, in-bounds, exact-slice matches with zero blank wraps', () => {
    fc.assert(
      fc.property(
        fc.array(termAtomArb, { minLength: 1, maxLength: 8 }),
        fc.array(fc.oneof(termAtomArb, fc.constantFrom(' ', '，', '。', 'の', 'a')), {
          maxLength: 32,
        }),
        fc.integer({ min: 1, max: 16 }),
        (terms, textParts, maxMatches) => {
          const candidates: TermResolutionCandidate[] = terms.map((term, index) => ({
            id: `term:${index}`,
            kind: index % 2 === 0 ? 'character' : 'lore',
            title: term,
            terms: [term, '   ', ''],
            href: `/entry/${index}`,
            priority: 10 + (index % 3) * 10,
          }));
          const text = textParts.join('');
          const matcher = createResolvedTermMatcher(candidates);
          const matches = matcher.findMatches(text, { maxMatches });

          expect(matches.length).toBeLessThanOrEqual(maxMatches);
          for (let i = 0; i < matches.length; i += 1) {
            const match = matches[i]!;
            expect(match.start).toBeGreaterThanOrEqual(0);
            expect(match.end).toBeGreaterThan(match.start);
            expect(match.end).toBeLessThanOrEqual(text.length);
            expect(text.slice(match.start, match.end)).toBe(match.text);
            expect(match.text.trim().length).toBeGreaterThan(0);
            if (i > 0) {
              expect(match.start).toBeGreaterThanOrEqual(matches[i - 1]!.end);
            }
          }
        },
      ),
      { numRuns: 200, seed: 20261230 },
    );
  });

  it('always ranks an exact-title candidate ahead of an alias-only candidate even with lower numeric priority', () => {
    fc.assert(
      fc.property(
        termAtomArb,
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 100 }),
        (sharedTerm, aliasPriority, exactPriority) => {
          const aliasCandidate: TermResolutionCandidate = {
            id: 'alias-owner',
            kind: 'character',
            title: `${sharedTerm}·别称`,
            terms: [sharedTerm],
            href: '/alias',
            priority: aliasPriority,
          };
          const exactCandidate: TermResolutionCandidate = {
            id: 'exact-owner',
            kind: 'lore',
            title: sharedTerm,
            terms: [sharedTerm],
            href: '/exact',
            priority: exactPriority,
          };

          const resolved = resolveTermCandidates(sharedTerm, [aliasCandidate, exactCandidate]);
          expect(resolved?.primary.id).toBe('exact-owner');
        },
      ),
      { numRuns: 100, seed: 20261231 },
    );
  });
});
