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

import {
  searchUnavailableReason,
  throwIfSearchAborted,
  waitForSearchResource,
  type SearchOutcome,
  type SearchProvider,
  type SearchOptions,
} from '@daoyuan/search/provider';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { derivePinyinQuery } from '@daoyuan/search/query/pinyin';
import type { SearchHit, SearchMatchTier } from '@daoyuan/search/ranking';

const ORAMA_SEARCH_SCHEMA = Object.freeze({
  id: 'string',
  title: 'string',
  aliases: 'string[]',
  keywords: 'string[]',
  content: 'string',
  pinyin: 'string[]',
  pinyinInitials: 'string',
} as const);

export type OramaSearchDocument<TKey extends string> = Readonly<{
  key: TKey;
  title: string;
  aliases: readonly string[];
  keywords: readonly string[];
  content: string;
  pinyin: readonly string[];
  pinyinInitials: string;
}>;

export type NativeOramaSearchDocument = Readonly<{
  id: string;
  title: string;
  aliases: readonly string[];
  keywords: readonly string[];
  content: string;
  pinyin: readonly string[];
  pinyinInitials: string;
}>;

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

export async function buildOramaSnapshot<TKey extends string>(
  documents: readonly OramaSearchDocument<TKey>[],
): Promise<string> {
  const database = createSearchDatabase();
  await insertMultiple(database, documents.map(toNativeDocument));
  return JSON.stringify(save(database));
}

export type RestoredOramaSearchIndex<TKey extends string> = Readonly<{
  database: AnyOrama;
  documents: readonly OramaSearchDocument<TKey>[];
}>;

/**
 * Restores a snapshot whose bytes the caller bound to a build that proved this
 * restore reproduces its admitted documents. Enumeration checks count and hit
 * identity; documents are not decoded again.
 */
export async function restoreOramaSnapshot({
  snapshot,
  documentCount,
  validateDocuments,
}: Readonly<{
  snapshot: unknown;
  documentCount: number;
  validateDocuments(documents: readonly OramaSearchDocument<string>[]): void;
}>): Promise<RestoredOramaSearchIndex<string>> {
  const database = createSearchDatabase();
  load(database, snapshot as RawData);
  const result = await search<AnyOrama, NativeOramaSearchDocument>(database, {
    term: '',
    limit: documentCount,
  });
  if (result.count !== documentCount || result.hits.length !== documentCount) {
    throw new TypeError('Orama snapshot document count mismatch');
  }

  const keys = new Set<string>();
  const documents = result.hits.map((hit) => {
    if (hit.id !== hit.document.id || keys.has(hit.id)) {
      throw new TypeError('Orama snapshot document identity mismatch');
    }
    keys.add(hit.id);
    return {
      key: hit.id,
      title: hit.document.title,
      aliases: hit.document.aliases,
      keywords: hit.document.keywords,
      content: hit.document.content,
      pinyin: hit.document.pinyin,
      pinyinInitials: hit.document.pinyinInitials,
    };
  });
  validateDocuments(documents);
  return Object.freeze({
    database,
    documents: Object.freeze(documents),
  });
}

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
  loadIndex(): Promise<RestoredOramaSearchIndex<TKey>>;
  tiers: OramaCatalogMatchTiers;
  matchDocuments?(
    documents: readonly OramaSearchDocument<TKey>[],
    query: string,
    options?: SearchOptions,
  ): readonly Pick<SearchHit<TKey, TProvider>, 'key' | 'matchTier'>[];
}>): SearchProvider<TKey, TProvider> {
  let loadPromise: Promise<RestoredOramaSearchIndex<TKey>> | null = null;
  // A failed load is forgotten, so the next preload or search loads the index again.
  const ensureLoaded = () => {
    loadPromise ??= loadIndex().catch((error: unknown) => {
      loadPromise = null;
      throw error;
    });
    return loadPromise;
  };
  type Candidate = SearchHit<TKey, TProvider>;

  return Object.freeze({
    preload(): void {
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A preload only warms the index; a failed load is forgotten, so the search that needs it loads again and returns its failure as an outcome.
      void ensureLoaded().catch(() => undefined);
    },

    async search(
      query: string,
      signal: AbortSignal,
      options?: SearchOptions,
    ): Promise<SearchOutcome<TKey, TProvider>> {
      try {
        const index = await waitForSearchResource(ensureLoaded(), signal);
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
          throwIfSearchAborted(signal);
          const result = await search<AnyOrama, NativeOramaSearchDocument>(
            index.database,
            {
              term: tierQuery.term,
              properties: [...tierQuery.properties],
              limit: documentCount,
              tolerance: 0,
              threshold: 0,
              ...(tierQuery.boost ? { boost: tierQuery.boost } : {}),
            },
          );
          throwIfSearchAborted(signal);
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
        for (const match of matchDocuments?.(index.documents, raw, options) ?? []) {
          const existing = bestByKey.get(match.key);
          if (!existing || match.matchTier < existing.matchTier) {
            bestByKey.set(match.key, { ...match, score: 0, provider });
          }
        }
        throwIfSearchAborted(signal);

        return {
          status: 'success',
          provider,
          hits: [...bestByKey.values()],
        };
      } catch (error) {
        if (signal.aborted) throw signal.reason ?? error;
        return { status: 'unavailable', reason: searchUnavailableReason(error) };
      }
    },
  });
}
