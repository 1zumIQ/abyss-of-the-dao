import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import {
  create,
  insertMultiple,
  load,
  save,
  search,
  type AnyOrama,
  type RawData,
  type Tokenizer,
} from '@orama/orama';
import { index as oramaIndex } from '@orama/orama/components';
import { stopwords as mandarinStopwords } from '@orama/stopwords/mandarin';
import { createTokenizer as createMandarinTokenizer } from '@orama/tokenizers/mandarin';

import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import type { CatalogSearchDocument } from '@daoyuan/search/contracts';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  runSearch,
  searchUnavailableReason,
  sharedSearchLoad,
  type SearchOutcome,
  type SearchProvider,
  type SearchOptions,
} from '@daoyuan/search/provider';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { derivePinyinQuery } from '@daoyuan/search/query/pinyin';
import type { SearchHit, SearchMatchTier } from '@daoyuan/search/ranking';

type SearchFields = ReadonlyData<Omit<CatalogSearchDocument, 'key'>>;
export type OramaSearchDocument<TKey extends string> = SearchFields & { readonly key: TKey };
export type NativeOramaSearchDocument = SearchFields & { readonly id: string };

const ORAMA_SEARCH_SCHEMA = Object.freeze({
  id: 'string',
  title: 'string',
  aliases: 'string[]',
  keywords: 'string[]',
  content: 'string',
  pinyin: 'string[]',
  pinyinInitials: 'string',
} as const satisfies {
  [Key in keyof NativeOramaSearchDocument]: NativeOramaSearchDocument[Key] extends string ? 'string' : 'string[]';
});

export type OramaCatalogMatchTiers = Readonly<{
  titleExact: SearchMatchTier;
  important: SearchMatchTier;
  pinyin: SearchMatchTier;
  content: SearchMatchTier;
  pinyinInitials: SearchMatchTier;
}>;

function createCatalogSearchTokenizer(): Tokenizer {
  const importantTokenizer = createMandarinTokenizer({
    language: 'mandarin',
    stopWords: false,
  });
  const contentTokenizer = createMandarinTokenizer({
    language: 'mandarin',
    stopWords: mandarinStopwords,
  });

  return {
    language: 'mandarin',
    normalizationCache: new Map(),
    tokenize(raw, language, property, withCache) {
      return (property === 'content' ? contentTokenizer : importantTokenizer)
        .tokenize(raw, language, property, withCache);
    },
  };
}

function createSearchDatabase(): AnyOrama {
  return create({
    schema: ORAMA_SEARCH_SCHEMA,
    sort: { enabled: false },
    components: {
      tokenizer: createCatalogSearchTokenizer(),
      index: {
        ...oramaIndex,
        search(...args: Parameters<typeof oramaIndex.search>) {
          const [index, term, tokenizer, language, properties, exact, ...options] = args;
          // Public exact search adds ASCII word-boundary filtering, which rejects
          // Chinese and string[] fields. Set token equality in the native index.
          const pinyinOnly = properties.every((property) => (
            property === 'pinyin' || property === 'pinyinInitials'
          ));
          return oramaIndex.search(
            index, term, tokenizer, language, properties, exact || !pinyinOnly, ...options,
          );
        },
      },
    },
  });
}

function toNativeDocument<TKey extends string>(
  document: OramaSearchDocument<TKey>,
): NativeOramaSearchDocument {
  const { key, ...fields } = document;
  return { id: key, ...fields };
}

export const buildOramaSnapshot = Effect.fn('search.build-orama-snapshot')(function* (
  documents: readonly OramaSearchDocument<string>[],
) {
  const database = createSearchDatabase();
  yield* portStep(() => insertMultiple(database, documents.map(toNativeDocument)));
  return JSON.stringify(save(database));
});

export type RestoredOramaSearchIndex<TKey extends string> = Readonly<{
  database: AnyOrama;
  documents: readonly OramaSearchDocument<TKey>[];
}>;

/**
 * Restores a snapshot whose bytes the caller bound to a build that proved this
 * restore reproduces its admitted documents. Enumeration checks count and hit
 * identity; documents are not decoded again.
 */
export const restoreOramaSnapshot = Effect.fn('search.restore-orama-snapshot')(function* ({
  snapshot,
  documentCount,
  validateDocuments,
}: Readonly<{
  snapshot: unknown;
  documentCount: number;
  validateDocuments(documents: readonly OramaSearchDocument<string>[]): void;
}>): Effect.fn.Return<RestoredOramaSearchIndex<string>, unknown> {
  const database = createSearchDatabase();
  yield* Effect.try({ try: () => load(database, snapshot as RawData), catch: (cause) => cause });
  const result = yield* portStep(() => search<AnyOrama, NativeOramaSearchDocument>(database, {
    term: '',
    limit: documentCount,
  }));
  if (result.count !== documentCount || result.hits.length !== documentCount) {
    return yield* Effect.fail(new TypeError('Orama snapshot document count mismatch'));
  }

  const keys = new Set<string>();
  const documents: OramaSearchDocument<string>[] = [];
  for (const hit of result.hits) {
    if (hit.id !== hit.document.id || keys.has(hit.id)) {
      return yield* Effect.fail(new TypeError('Orama snapshot document identity mismatch'));
    }
    keys.add(hit.id);
    documents.push({
      key: hit.id,
      title: hit.document.title,
      aliases: hit.document.aliases,
      keywords: hit.document.keywords,
      content: hit.document.content,
      pinyin: hit.document.pinyin,
      pinyinInitials: hit.document.pinyinInitials,
    });
  }
  yield* Effect.try({ try: () => validateDocuments(documents), catch: (cause) => cause });
  return Object.freeze({
    database,
    documents: Object.freeze(documents),
  });
});

/** Each restored index's titles normalized as queries are, once per document list rather than per query. */
const normalizedTitlesOfDocuments = new WeakMap<readonly OramaSearchDocument<string>[], readonly string[]>();

function normalizedTitles(documents: readonly OramaSearchDocument<string>[]): readonly string[] {
  let titles = normalizedTitlesOfDocuments.get(documents);
  if (!titles) {
    titles = documents.map((document) => normalizeSearchQuery(document.title));
    normalizedTitlesOfDocuments.set(documents, titles);
  }
  return titles;
}

type OramaTierQuery = Readonly<{
  term: string;
  properties: readonly string[];
  matchTier: SearchMatchTier;
  boost?: Readonly<Record<string, number>>;
}>;

export function createOramaSearchProvider<
  TKey extends string,
  TProvider extends string,
>({
  provider,
  documentCount,
  loadIndex,
  tiers,
  matchDocuments,
}: Readonly<{
  provider: TProvider;
  documentCount: number;
  loadIndex(): Effect.Effect<RestoredOramaSearchIndex<TKey>, unknown>;
  tiers: OramaCatalogMatchTiers;
  matchDocuments?(
    documents: readonly OramaSearchDocument<TKey>[],
    query: string,
    options?: SearchOptions,
  ): readonly Pick<SearchHit<TKey, TProvider>, 'key' | 'matchTier'>[];
}>): SearchProvider<TKey, TProvider> {
  const ensureLoaded = sharedSearchLoad(loadIndex);
  type Candidate = SearchHit<TKey, TProvider>;

  return Object.freeze({
    preload(): void {
      // A preload only warms the index; a failed load is forgotten, so the
      // search that needs it loads again and returns its failure as an outcome.
      ensureLoaded();
    },

    search(
      query: string,
      signal: AbortSignal,
      options?: SearchOptions,
    ): Promise<SearchOutcome<TKey, TProvider>> {
      return runSearch(Effect.gen(function* (): Effect.fn.Return<SearchOutcome<TKey, TProvider>, unknown> {
        const index = yield* Fiber.join(ensureLoaded());
        const raw = normalizeSearchQuery(query);
        const pinyin = derivePinyinQuery(query);
        const queries: OramaTierQuery[] = [
          {
            term: raw,
            properties: ['title', 'aliases', 'keywords'],
            matchTier: tiers.important,
            boost: { title: 3, aliases: 2, keywords: 1 },
          },
          ...(pinyin === null ? [] : [{
            term: pinyin.compact,
            properties: ['pinyin'],
            matchTier: tiers.pinyin,
          }]),
          ...(options?.includeContent === false ? [] : [{
            term: raw,
            properties: ['content'],
            matchTier: tiers.content,
          }]),
          ...(pinyin?.useInitials ? [{
            term: pinyin.compact,
            properties: ['pinyinInitials'],
            matchTier: tiers.pinyinInitials,
          }] : []),
        ];
        const bestByKey = new Map<TKey, Candidate>();
        const keepBestHit = (candidate: Candidate) => {
          const existing = bestByKey.get(candidate.key);
          if (
            !existing
            || candidate.matchTier < existing.matchTier
            || (
              candidate.matchTier === existing.matchTier
              && candidate.score > existing.score
            )
          ) {
            bestByKey.set(candidate.key, candidate);
          }
        };

        // Title matches are a catalog contract, not a tokenizer heuristic.
        // Resolve them directly so compound names and punctuation stay searchable.
        const titles = normalizedTitles(index.documents);
        index.documents.forEach((document, documentIndex) => {
          const title = titles[documentIndex];
          if (!raw || !title.includes(raw)) return;
          keepBestHit({
            key: document.key,
            matchTier: title === raw ? tiers.titleExact : tiers.important,
            score: Number.MAX_SAFE_INTEGER,
            provider,
          });
        });

        for (const tierQuery of queries) {
          const result = yield* portStep(() => search<AnyOrama, NativeOramaSearchDocument>(
            index.database,
            {
              term: tierQuery.term,
              properties: [...tierQuery.properties],
              limit: documentCount,
              tolerance: 0,
              threshold: 0,
              ...(tierQuery.boost ? { boost: tierQuery.boost } : {}),
            },
          ));
          for (const hit of result.hits) {
            const key = hit.id as TKey;
            keepBestHit({
              key,
              matchTier: tierQuery.matchTier,
              score: hit.score,
              provider,
            });
          }
        }

        // Reuse the owning domain's complete matches on the verified documents.
        // Engine scores only rank engine matches; legacy fixed scores are not BM25.
        const matches = yield* Effect.try({
          try: () => matchDocuments?.(index.documents, raw, options) ?? [],
          catch: (cause) => cause,
        });
        for (const match of matches) {
          const existing = bestByKey.get(match.key);
          if (!existing || match.matchTier < existing.matchTier) {
            bestByKey.set(match.key, { ...match, score: 0, provider });
          }
        }

        return {
          status: 'success',
          provider,
          hits: [...bestByKey.values()],
        };
      }).pipe(
        Effect.catch((error) => Effect.succeed<SearchOutcome<TKey, TProvider>>({
          status: 'unavailable',
          reason: searchUnavailableReason(error),
        })),
      ), signal);
    },
  });
}
