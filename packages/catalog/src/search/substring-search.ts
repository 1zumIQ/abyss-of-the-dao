import { normalizeSearchQuery } from '@daoyuan/search/query';

export { normalizeSearchQuery };

export function buildSearchText(parts: readonly (string | null | undefined)[]): string {
  return normalizeSearchQuery(
    parts
      .filter((part): part is string => Boolean(part))
      .join('\n'),
  );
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

  const normalizedPrimary = normalizeSearchQuery(primaryText);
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
