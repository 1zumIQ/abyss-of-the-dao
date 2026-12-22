import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import {
  runSearch,
  searchUnavailableReason,
  type SearchOutcome,
  type SearchProvider,
  type SearchOptions,
} from '@daoyuan/search/provider';
import type { SearchDocumentSource } from '@daoyuan/search/document';
import { CATALOG_SEARCH_MATCH_TIER, type SearchMatchTier } from '@daoyuan/search/ranking';

export type SubstringSearchMatch<TKey extends string> = Readonly<{
  key: TKey;
  matchTier: SearchMatchTier;
  score: number;
}>;

export function createSubstringSearchProvider<
  TKey extends string,
  TProvider extends string,
>({
  provider,
  search,
}: Readonly<{
  provider: TProvider;
  search(
    query: string,
    signal: AbortSignal,
    options?: SearchOptions,
  ):
    | readonly SubstringSearchMatch<TKey>[]
    | Promise<readonly SubstringSearchMatch<TKey>[]>;
}>): SearchProvider<TKey, TProvider> {
  return createSubstringSearchProviderOf({
    provider,
    search: (query, options) => portStep((signal) => search(query, signal, options)),
  });
}

/** `createSubstringSearchProvider` for matches an Effect finds; its failure is the provider's failure. */
export function createSubstringSearchProviderOf<
  TKey extends string,
  TProvider extends string,
>({
  provider,
  search,
}: Readonly<{
  provider: TProvider;
  search(
    query: string,
    options?: SearchOptions,
  ): Effect.Effect<readonly SubstringSearchMatch<TKey>[], unknown>;
}>): SearchProvider<TKey, TProvider> {
  return Object.freeze({
    preload(): void {},

    search(
      query: string,
      signal: AbortSignal,
      options?: SearchOptions,
    ): Promise<SearchOutcome<TKey, TProvider>> {
      return runSearch(search(query, options).pipe(
        Effect.map((matches): SearchOutcome<TKey, TProvider> => {
          const hits = matches.map((match) => Object.freeze({ ...match, provider }));
          return Object.freeze({
            status: 'success',
            provider,
            hits: Object.freeze(hits),
          });
        }),
        Effect.catch((error) => Effect.succeed<SearchOutcome<TKey, TProvider>>({
          status: 'unavailable',
          reason: searchUnavailableReason(error),
        })),
      ), signal);
    },
  });
}

export function buildSearchText(parts: readonly (string | null | undefined)[]): string {
  return parts
    .filter((part): part is string => Boolean(part))
    .join('\n')
    .toLocaleLowerCase('zh-CN');
}

/**
 * Each document's aliases and keywords as one text, by index. A provider
 * searches the same immutable document list on every keystroke, so each list
 * is joined once instead of per query.
 */
const importantTexts = new WeakMap<readonly SearchDocumentSource[], readonly string[]>();

function importantTextsOf(documents: readonly SearchDocumentSource[]): readonly string[] {
  let texts = importantTexts.get(documents);
  if (!texts) {
    texts = documents.map(({ aliases, keywords }) => [...aliases, ...keywords].join('\n'));
    importantTexts.set(documents, texts);
  }
  return texts;
}

/** The documents whose text holds the query. A search document's text is already normalized as queries are. */
export function matchCatalogSearchDocumentsSubstring(
  documents: readonly SearchDocumentSource[],
  query: string,
  options?: SearchOptions,
): readonly SubstringSearchMatch<string>[] {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return [];

  const important = importantTextsOf(documents);
  return documents.flatMap(({ key, title, content }, index): SubstringSearchMatch<string>[] => {
    if (title === normalizedQuery) return [{ key, matchTier: CATALOG_SEARCH_MATCH_TIER.titleExact, score: 0 }];
    if (title.includes(normalizedQuery)) return [{ key, matchTier: CATALOG_SEARCH_MATCH_TIER.important, score: 2 }];
    if (important[index]!.includes(normalizedQuery)) return [{ key, matchTier: CATALOG_SEARCH_MATCH_TIER.important, score: 1 }];
    return options?.includeContent !== false && content.includes(normalizedQuery)
      ? [{ key, matchTier: CATALOG_SEARCH_MATCH_TIER.content, score: 0 }]
      : [];
  });
}
