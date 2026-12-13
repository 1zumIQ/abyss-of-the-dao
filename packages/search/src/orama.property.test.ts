import * as Effect from 'effect/Effect';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { CatalogSearchDocument } from '@daoyuan/search/contracts';
import { projectSearchDocument } from '@daoyuan/search/document';
import {
  buildOramaSnapshot,
  createOramaSearchProvider,
  restoreOramaSnapshot,
} from '@daoyuan/search/orama';
import type { SearchOptions } from '@daoyuan/search/provider';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import type { SearchHit } from '@daoyuan/search/ranking';
import { matchCatalogSearchDocumentsSubstring } from '@daoyuan/search/substring';
import { runPromise } from '@daoyuan/effect-kit/run';

const tiers = {
  titleExact: 0,
  important: 1,
  pinyin: 2,
  content: 3,
  pinyinInitials: 4,
} as const;

type Hits = readonly SearchHit<string, 'orama'>[];

async function searchDocuments(
  documents: readonly CatalogSearchDocument[],
  query: string,
  { fused, options }: Readonly<{ fused: boolean; options?: SearchOptions }>,
): Promise<Hits> {
  const snapshot: unknown = JSON.parse(await runPromise(buildOramaSnapshot(documents)));
  const index = await runPromise(restoreOramaSnapshot({
    snapshot,
    documentCount: documents.length,
    validateDocuments() {},
  }));
  const provider = createOramaSearchProvider({
    provider: 'orama',
    documentCount: documents.length,
    loadIndex: () => Effect.succeed(index),
    tiers,
    ...(fused ? { matchDocuments: matchCatalogSearchDocumentsSubstring } : {}),
  });
  const outcome = await provider.search(query, new AbortController().signal, options);
  if (outcome.status !== 'success') throw new Error(`search ${outcome.status}: ${outcome.reason}`);
  return outcome.hits;
}

function documentsFrom(
  inputs: readonly Readonly<{ title: string; aliases: string[]; keywords: string[]; content: string }>[],
): CatalogSearchDocument[] {
  return inputs
    .map((input, index) => projectSearchDocument({ key: `character:${index}`, ...input }))
    .filter((document) => document.title !== '');
}

function expectUniqueKnownKeys(hits: Hits, documents: readonly CatalogSearchDocument[]) {
  const keys = hits.map(({ key }) => key);
  expect(new Set(keys).size).toBe(keys.length);
  const known = new Set(documents.map(({ key }) => key));
  for (const key of keys) expect(known.has(key)).toBe(true);
}

// Compound surnames, interpunct names, full-width and mixed-case Latin: the
// titles a tokenizer splits into pieces it cannot join back.
const titlePieceArb = fc.constantFrom(
  '公孙', '清', '卡斯蒂利亚', '·', '哈布斯堡', '林若', '悠', '双修', 'Ａｂ', 'ab', 'AB', 'x7', ' ', '-', '（', '）',
);
const titleArb = fc.array(titlePieceArb, { minLength: 1, maxLength: 6 }).map((pieces) => pieces.join(''));
const textArb = fc.array(titlePieceArb, { maxLength: 4 }).map((pieces) => pieces.join(''));
const sourceArb = fc.record({
  title: titleArb,
  aliases: fc.array(textArb, { maxLength: 2 }),
  keywords: fc.array(textArb, { maxLength: 2 }),
  content: textArb,
});

describe('Orama catalog provider title resolution', () => {
  it('returns every document whose title contains the query, in the exact tier only for an equal title', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(sourceArb, { minLength: 1, maxLength: 6 }),
        fc.nat(),
        fc.nat(),
        fc.nat(),
        fc.constantFrom<'as-is' | 'upper' | 'padded' | 'full-width'>('as-is', 'upper', 'padded', 'full-width'),
        fc.boolean(),
        async (sources, pick, from, length, spelling, fused) => {
          const documents = documentsFrom(sources);
          fc.pre(documents.length > 0);
          const title = documents[pick % documents.length]!.title;
          const start = from % title.length;
          const slice = title.slice(start, start + 1 + (length % (title.length - start)));
          const query = spelling === 'upper'
            ? slice.toUpperCase()
            : spelling === 'padded'
              ? ` \t${slice}　`
              : spelling === 'full-width'
                ? slice.replace(/[a-z]/gu, (letter) => String.fromCodePoint(letter.codePointAt(0)! + 0xfee0))
                : slice;
          const needle = normalizeSearchQuery(query);
          fc.pre(needle !== '');

          const hits = await searchDocuments(documents, query, { fused });
          expectUniqueKnownKeys(hits, documents);
          const tierByKey = new Map(hits.map((hit) => [hit.key, hit.matchTier]));
          for (const document of documents) {
            const tier = tierByKey.get(document.key);
            if (document.title === needle) {
              expect({ key: document.key, tier }).toEqual({ key: document.key, tier: tiers.titleExact });
            } else if (document.title.includes(needle)) {
              expect({ key: document.key, tier }).toEqual({ key: document.key, tier: tiers.important });
            } else if (tier !== undefined) {
              expect(tier).not.toBe(tiers.titleExact);
            }
          }
        },
      ),
      { numRuns: 120, seed: 20261208 },
    );
  });

  it('returns the union of engine and substring matches, each at its better tier', async () => {
    const queryPieceArb = fc.constantFrom('公孙', '清', '林若', '悠', '双', '修', '双修', 'ab', 'x7', ' ');
    await fc.assert(
      fc.asyncProperty(
        fc.array(sourceArb, { minLength: 1, maxLength: 6 }),
        fc.array(queryPieceArb, { minLength: 1, maxLength: 3 }).map((pieces) => pieces.join('')),
        fc.boolean(),
        async (sources, query, includeContent) => {
          const documents = documentsFrom(sources);
          fc.pre(documents.length > 0);
          const options = { includeContent };

          const fusedHits = await searchDocuments(documents, query, { fused: true, options });
          const engineHits = await searchDocuments(documents, query, { fused: false, options });
          const substring = matchCatalogSearchDocumentsSubstring(documents, normalizeSearchQuery(query), options);

          expectUniqueKnownKeys(fusedHits, documents);
          const expected = new Map<string, number>();
          for (const { key, matchTier } of [...engineHits, ...substring]) {
            expected.set(key, Math.min(matchTier, expected.get(key) ?? Number.POSITIVE_INFINITY));
          }
          const actual = new Map(fusedHits.map(({ key, matchTier }) => [key, matchTier]));
          expect(Object.fromEntries(actual)).toEqual(Object.fromEntries(expected));
        },
      ),
      { numRuns: 80, seed: 20261209 },
    );
  });
});

// Tokens with a digit outside 1-5 never read as pinyin, so only text tiers
// answer. Prefixes of one another must not satisfy each other.
const tokenArb = fc.constantFrom('k7', 'k77', 'k7q', 'm7', 'm7q', 'z8');
const fieldArb = fc.array(tokenArb, { maxLength: 4 }).map((tokens) => tokens.join(' '));

describe('Orama catalog provider multi-token queries', () => {
  it('matches a document exactly when one of its fields holds every distinct query token', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({
          title: fieldArb,
          aliases: fc.array(fieldArb, { maxLength: 2 }),
          keywords: fc.array(fieldArb, { maxLength: 2 }),
          content: fieldArb,
        }), { minLength: 1, maxLength: 6 }),
        fc.array(tokenArb, { minLength: 1, maxLength: 3 }),
        fc.boolean(),
        async (sources, queryTokens, includeContent) => {
          const documents = sources.map((source, index) => projectSearchDocument({
            key: `lore:${index}`,
            ...source,
            // A blank title is not admitted; a token-free one matches no token.
            title: source.title || `t${index}`,
          }));
          const query = queryTokens.join(' ');
          const words = (text: string) => new Set(text.split(' ').filter(Boolean));
          const holdsAll = (text: string) => {
            const present = words(text);
            return queryTokens.every((token) => present.has(token));
          };

          const hits = await searchDocuments(documents, query, { fused: false, options: { includeContent } });
          expectUniqueKnownKeys(hits, documents);

          const expected = documents.filter((document) => (
            holdsAll(document.title)
            || holdsAll(document.aliases.join(' '))
            || holdsAll(document.keywords.join(' '))
            || (includeContent && holdsAll(document.content))
            || document.title.includes(query)
          )).map(({ key }) => key).sort();
          expect(hits.map(({ key }) => key).sort()).toEqual(expected);
        },
      ),
      { numRuns: 120, seed: 20261210 },
    );
  });
});
