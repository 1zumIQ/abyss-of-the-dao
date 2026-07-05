export function normalizeSearchQuery(value: string): string {
  return value.trim().toLocaleLowerCase('zh-CN');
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

export function filterBySearchText<T>(
  items: readonly T[],
  normalizedQuery: string,
  getSearchText: (item: T) => string,
): T[] {
  if (!normalizedQuery) return [...items];

  return items.filter((item) => matchesSearchText(getSearchText(item), normalizedQuery));
}
