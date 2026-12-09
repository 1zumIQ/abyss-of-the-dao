import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  createResolvedTermMatcher,
  resolveTermCandidates,
  type TermResolutionCandidate,
} from './term-resolution';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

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

const KINDS = ['character', 'lore'] as const satisfies readonly WikiEntryKind[];

// Ids that differ only by canonical equivalence or an ignorable code point
// compare equal under the default collator.
const idArb = fc.constantFrom('lore:é', 'lore:e\u0301', 'lore:a', 'lore:a\u200b', 'lore:b', 'character:林雪', 'character:林雪\u00ad');
const candidateArb = fc.record({
  id: idArb,
  kind: fc.constantFrom(...KINDS),
  title: termAtomArb,
  terms: fc.array(fc.oneof(termAtomArb, fc.constantFrom(' 剑 ', '')), { minLength: 1, maxLength: 3 }),
  priority: fc.option(fc.constantFrom(10, 20), { nil: undefined }),
}).map((candidate): TermResolutionCandidate => ({ ...candidate, href: `/${candidate.id}` }));
const candidatesArb = fc.uniqueArray(candidateArb, { selector: ({ id }) => id, maxLength: 6 });
const textArb = fc.array(fc.oneof(termAtomArb, fc.constantFrom('，', 'a', '剑宗')), { maxLength: 12 })
  .map((parts) => parts.join(''));

function abStringArb(minLength: number, maxLength: number) {
  return fc.array(fc.constantFrom('a', 'b'), { minLength, maxLength }).map((letters) => letters.join(''));
}

function spans(matches: ReturnType<ReturnType<typeof createResolvedTermMatcher>['findMatches']>) {
  return matches.map(({ start, end, text, primary, candidates }) => ({
    start, end, text, primary: primary.id, candidates: candidates.map(({ id }) => id),
  }));
}

describe('ResolvedTermMatcher resolution consistency', () => {
  it('resolves each term as resolveTermCandidates does over the same candidates', () => {
    fc.assert(
      fc.property(candidatesArb, (candidates) => {
        const matcher = createResolvedTermMatcher(candidates);
        for (const term of new Set(candidates.flatMap(({ terms }) => terms))) {
          const expected = resolveTermCandidates(term, candidates);
          const actual = matcher.resolveTerm(term);
          expect(actual?.candidates.map(({ id }) => id)).toEqual(expected?.candidates.map(({ id }) => id));
        }
      }),
      { numRuns: 200, seed: 20261232 },
    );
  });

  it('resolves the same primary and alternatives whatever order the candidates arrive in', () => {
    fc.assert(
      fc.property(
        candidatesArb.chain((candidates) => fc.tuple(fc.constant(candidates), fc.shuffledSubarray(candidates, {
          minLength: candidates.length,
          maxLength: candidates.length,
        }))),
        textArb,
        ([candidates, shuffled], text) => {
          expect(spans(createResolvedTermMatcher(shuffled).findMatches(text)))
            .toEqual(spans(createResolvedTermMatcher(candidates).findMatches(text)));
        },
      ),
      { numRuns: 200, seed: 20261233 },
    );
  });

  it('matches with excluded terms what a matcher built without those terms matches', () => {
    fc.assert(
      fc.property(candidatesArb, textArb, fc.uniqueArray(termAtomArb, { maxLength: 4 }), (candidates, text, excluded) => {
        const excludeTerms: ReadonlySet<string> = new Set(excluded);
        const without = candidates
          .map((candidate) => ({ ...candidate, terms: candidate.terms.filter((term) => !excludeTerms.has(term.trim())) }));
        expect(spans(createResolvedTermMatcher(candidates).findMatches(text, { excludeTerms })))
          .toEqual(spans(createResolvedTermMatcher(without).findMatches(text)));
      }),
      { numRuns: 200, seed: 20261234 },
    );
  });

  // Open counterexample: overlap resolution is chained, so a term occurrence
  // that overlaps no accepted match can still be dropped. Minimal: terms
  // ['aba', 'b', 'ba', 'bbb'] over 'baba' accept only 'aba' at 1..4; 'b' at
  // 0..1 overlaps nothing accepted. 'ba' at 0 displaced it, 'aba' displaced
  // 'ba', and 'b' is never reconsidered. The
  // existing longest-alternation oracle in term-resolution.test.ts pins the
  // chained behaviour, so changing it is a product decision.
  it.fails('accepts every term occurrence that overlaps no accepted match', () => {
    fc.assert(
      fc.property(
        // Text built from the terms themselves overlaps them often.
        fc.uniqueArray(abStringArb(1, 4), { minLength: 1, maxLength: 5 }).chain((terms) => fc.tuple(
          fc.constant(terms),
          fc.array(fc.oneof(fc.constantFrom(...terms), abStringArb(1, 1)), { maxLength: 6 }).map((parts) => parts.join('')),
        )),
        ([terms, text]) => {
          const matcher = createResolvedTermMatcher(terms.map((term, index): TermResolutionCandidate => ({
            id: `lore:${index}`, kind: 'lore', title: term, terms: [term], href: `/${index}`,
          })));
          const accepted = matcher.findMatches(text);
          for (const term of terms) {
            for (let start = text.indexOf(term); start !== -1; start = text.indexOf(term, start + 1)) {
              const end = start + term.length;
              const overlapsAccepted = accepted.some((match) => match.start < end && start < match.end);
              expect({ term, start, overlapsAccepted }).toEqual({ term, start, overlapsAccepted: true });
            }
          }
        },
      ),
      { numRuns: 300, seed: 20261235 },
    );
  });
});
