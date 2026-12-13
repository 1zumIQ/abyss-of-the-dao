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
import type { SearchMatchTier } from '@daoyuan/search/ranking';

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

type SearchableDocument = Readonly<{
  title: string;
  aliases: readonly string[];
  keywords: readonly string[];
}>;

/** A document's searched texts, lowercased as every query compares them. */
type NormalizedDocumentText = Readonly<{
  /** The title lowercased for substring priority. */
  lowerTitle: string;
  /** Aliases then keywords, as `buildSearchText` joins them. */
  lowerImportant: string;
}>;

const normalizedTexts = new WeakMap<readonly SearchableDocument[], readonly NormalizedDocumentText[]>();

/**
 * The normalized texts of each document, by index. A provider searches the
 * same immutable document list on every keystroke, so each list is normalized
 * once instead of per query.
 */
function normalizedDocumentTexts(
  documents: readonly SearchableDocument[],
): readonly NormalizedDocumentText[] {
  let texts = normalizedTexts.get(documents);
  if (!texts) {
    texts = documents.map((document) => ({
      lowerTitle: document.title.toLocaleLowerCase('zh-CN'),
      lowerImportant: buildSearchText([...document.aliases, ...document.keywords]),
    }));
    normalizedTexts.set(documents, texts);
  }
  return texts;
}

export function matchesSearchText(searchText: string, normalizedQuery: string): boolean {
  return !normalizedQuery || searchText.includes(normalizedQuery);
}

export function searchMatchPriority(
  normalizedQuery: string,
  {
    primaryText,
    importantParts = [],
    fullText,
  }: {
    primaryText: string;
    importantParts?: readonly (string | null | undefined)[];
    fullText?: string;
  },
): number {
  if (!normalizedQuery) return 0;

  return normalizedTextPriority(
    normalizedQuery,
    primaryText.toLocaleLowerCase('zh-CN'),
    () => buildSearchText(importantParts),
    fullText,
  );
}

/** `searchMatchPriority` for a non-empty query over already lowercased texts. */
function normalizedTextPriority(
  normalizedQuery: string,
  normalizedPrimary: string,
  importantText: () => string,
  fullText: string | undefined,
): number {
  if (normalizedPrimary === normalizedQuery) return 1;
  if (normalizedPrimary.includes(normalizedQuery)) return 2;
  if (importantText().includes(normalizedQuery)) return 3;
  if (fullText && matchesSearchText(fullText, normalizedQuery)) return 4;
  return 5;
}

export function matchCatalogSearchDocumentsSubstring(
  documents: readonly Readonly<{
    key: string;
    title: string;
    aliases: readonly string[];
    keywords: readonly string[];
    content: string;
  }>[],
  query: string,
  options?: SearchOptions,
): readonly SubstringSearchMatch<string>[] {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return [];

  const matches: SubstringSearchMatch<string>[] = [];
  const texts = normalizedDocumentTexts(documents);
  const includeContent = options?.includeContent !== false;
  documents.forEach((document, index) => {
    // The document's texts are normalized once per list, not per query.
    const { lowerTitle, lowerImportant } = texts[index];
    const priority = normalizedTextPriority(
      normalizedQuery,
      lowerTitle,
      () => lowerImportant,
      includeContent ? document.content : undefined,
    );
    switch (priority) {
      case 1:
        matches.push({ key: document.key, matchTier: 0, score: 0 });
        break;
      case 2:
        matches.push({ key: document.key, matchTier: 1, score: 2 });
        break;
      case 3:
        matches.push({ key: document.key, matchTier: 1, score: 1 });
        break;
      case 4:
        matches.push({ key: document.key, matchTier: 3, score: 0 });
        break;
      default:
        break;
    }
  });
  return matches;
}
