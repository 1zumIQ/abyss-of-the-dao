import { normalizeSearchQuery } from '@daoyuan/search/query';
import {
  searchUnavailableReason,
  throwIfSearchAborted,
  type SearchOutcome,
  type SearchProvider,
  type SearchOptions,
} from '@daoyuan/search/provider';
import {
  isSearchMatchTier,
  type SearchMatchTier,
} from '@daoyuan/search/ranking';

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
  return Object.freeze({
    preload(): void {},

    async search(
      query: string,
      signal: AbortSignal,
      options?: SearchOptions,
    ): Promise<SearchOutcome<TKey, TProvider>> {
      throwIfSearchAborted(signal);
      try {
        const matches = await search(query, signal, options);
        throwIfSearchAborted(signal);
        const keys = new Set<TKey>();
        const hits = matches.map((match) => {
          if (
            keys.has(match.key)
            || !isSearchMatchTier(match.matchTier)
            || !Number.isFinite(match.score)
          ) {
            throw new TypeError('Invalid substring search match');
          }
          keys.add(match.key);
          return Object.freeze({ ...match, provider });
        });
        return Object.freeze({
          status: 'success',
          provider,
          hits: Object.freeze(hits),
        });
      } catch (error) {
        if (signal.aborted) throw signal.reason ?? error;
        return { status: 'unavailable', reason: searchUnavailableReason(error) };
      }
    },
  });
}



export function buildSearchText(parts: readonly (string | null | undefined)[]): string {
  return parts
    .filter((part): part is string => Boolean(part))
    .join('\n')
    .toLocaleLowerCase('zh-CN');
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

  const normalizedPrimary = primaryText.toLocaleLowerCase('zh-CN');
  if (normalizedPrimary === normalizedQuery) return 1;
  if (normalizedPrimary.includes(normalizedQuery)) return 2;

  const importantText = buildSearchText(importantParts);
  if (importantText.includes(normalizedQuery)) return 3;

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
  for (const document of documents) {
    const priority = searchMatchPriority(normalizedQuery, {
      primaryText: document.title,
      importantParts: [...document.aliases, ...document.keywords],
      fullText: options?.includeContent === false ? undefined : document.content,
    });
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
  }
  return matches;
}
