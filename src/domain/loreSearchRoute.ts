export const LORE_SEARCH_QUERY_PARAM = 'q';

const RELATIVE_URL_BASE = 'https://daoyuan.local';

export function readLoreSearchQuery(search: string): string {
  return new URLSearchParams(search).get(LORE_SEARCH_QUERY_PARAM) ?? '';
}

export function withLoreSearchQuery(href: string, query: string): string {
  if (!query.trim()) return href;

  const url = new URL(href, RELATIVE_URL_BASE);
  url.searchParams.set(LORE_SEARCH_QUERY_PARAM, query);

  return `${url.pathname}${url.search}${url.hash}`;
}
