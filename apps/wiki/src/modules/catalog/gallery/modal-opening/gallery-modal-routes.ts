import { GALLERY_FILTER_KEYS } from './gallery-filter-search-params';

export type GalleryModalRouteScope = {
  backgroundSearch?: string;
};

const GALLERY_BACKGROUND_QUERY_KEYS = new Set<string>(GALLERY_FILTER_KEYS);

export function buildGalleryModalBackgroundSearch(
  search: string | URLSearchParams | undefined,
): string | undefined {
  if (!search) return undefined;
  const source = typeof search === 'string' ? new URLSearchParams(search) : search;
  const params = new URLSearchParams();

  for (const [key, value] of source.entries()) {
    if (GALLERY_BACKGROUND_QUERY_KEYS.has(key)) {
      params.append(key, value);
    }
  }

  const query = params.toString();
  return query ? `?${query}` : undefined;
}
