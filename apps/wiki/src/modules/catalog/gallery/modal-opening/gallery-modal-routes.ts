import type { ScopedModalRouteTarget } from '@/modules/catalog/modal/contracts';
import {
  cleanModalRoutePath,
  parseCanonicalModalRoute,
} from '@/modules/catalog/modal/routes';

export type GalleryModalRouteScope = {
  backgroundSearch?: string;
};

const GALLERY_BACKGROUND_QUERY_KEYS = new Set([
  'q',
  'gender',
  'world',
  'realm',
  'affiliation',
  'favorites',
  'sort',
  'searchMode',
]);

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

export function resolveGalleryModalRoute(
  path: string,
): ScopedModalRouteTarget {
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };

  return {
    href: route.displayPath,
    displayPath: route.displayPath,
  };
}
