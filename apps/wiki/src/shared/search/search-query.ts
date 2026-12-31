/** The page query parameter that holds a catalog search. */
export const CATALOG_SEARCH_QUERY_PARAM = 'q';

const RELATIVE_URL_BASE = 'https://daoyuan.local';

export function readCatalogSearchQuery(search: string): string {
  return new URLSearchParams(search).get(CATALOG_SEARCH_QUERY_PARAM) ?? '';
}

/** `href` carrying a non-blank search to its page. */
export function withCatalogSearchQuery(href: string, query: string): string {
  if (!query.trim()) return href;

  const url = new URL(href, RELATIVE_URL_BASE);
  url.searchParams.set(CATALOG_SEARCH_QUERY_PARAM, query);

  return `${url.pathname}${url.search}${url.hash}`;
}
