import type { ScopedModalRouteTarget } from '@/modules/catalog/modal/contracts';
import {
  cleanModalRoutePath,
  parseCanonicalModalRoute,
  rootModalSlotPath,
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
  scope: GalleryModalRouteScope,
): ScopedModalRouteTarget {
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };

  const backgroundSearch = buildGalleryModalBackgroundSearch(scope.backgroundSearch) ?? '';
  return {
    href: rootModalSlotPath(route, backgroundSearch),
    displayPath: route.displayPath,
  };
}
