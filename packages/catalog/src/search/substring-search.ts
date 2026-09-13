import { normalizeSearchQuery } from '@daoyuan/search/query';
import type { SubstringSearchMatch } from '@daoyuan/search/substring';
import type { SearchOptions } from '@daoyuan/search/provider';

export { normalizeSearchQuery };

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

export function filterBySearchText<T>(
  items: readonly T[],
  normalizedQuery: string,
  getSearchText: (item: T) => string,
): T[] {
  if (!normalizedQuery) return [...items];
  return items.filter((item) => matchesSearchText(getSearchText(item), normalizedQuery));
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
