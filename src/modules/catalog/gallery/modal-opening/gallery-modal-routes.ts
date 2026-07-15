import { normalizePortraitVariant } from '@/modules/catalog/character/domain';
import type {
  ModalRouteResolver,
  ScopedModalRouteTarget,
} from '@/modules/catalog/modal/contracts';
import {
  cleanModalRoutePath,
  parseModalRoutePath,
} from '@/modules/catalog/modal/contracts';
import type { VersionKey } from '@/modules/catalog/versioning';

export type GalleryModalRouteScope = {
  backgroundVersion: VersionKey;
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

function splitModalRoutePath(path: string): {
  pathname: string;
  params: URLSearchParams;
  hash: string;
} {
  const { pathname, search, hash } = parseModalRoutePath(path);

  return {
    pathname,
    params: search ? new URLSearchParams(search) : new URLSearchParams(),
    hash,
  };
}

function pathWithParams(pathname: string, params: URLSearchParams, hash: string): string {
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}`;
}

function buildCharacterDisplayParams(params: URLSearchParams): URLSearchParams {
  const displayParams = new URLSearchParams();
  const portrait = normalizePortraitVariant(params.get('portrait'));
  if (portrait) displayParams.set('portrait', portrait);
  return displayParams;
}

export function resolveGalleryModalRoute(
  path: string,
  scope: GalleryModalRouteScope,
): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  const characterMatch = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (characterMatch) {
    const [, routeVersion, routeName] = characterMatch;
    const backgroundSearch = buildGalleryModalBackgroundSearch(scope.backgroundSearch) ?? '';
    const displayPath = pathWithParams(
      pathname,
      buildCharacterDisplayParams(params),
      hash,
    ) as import('next').Route;
    return {
      href: `/${scope.backgroundVersion}/modal/${routeVersion}/characters/${routeName}${backgroundSearch}${hash}` as import('next').Route,
      displayPath,
    };
  }

  const loreMatch = /^\/([^/]+)\/lore\/([^/?#]+)\/([^/?#]+)$/.exec(pathname);
  if (loreMatch) {
    const [, routeVersion, routeCategory, routeEntry] = loreMatch;
    const backgroundSearch = buildGalleryModalBackgroundSearch(scope.backgroundSearch) ?? '';
    return {
      href: `/${scope.backgroundVersion}/modal/${routeVersion}/lore/${routeCategory}/${routeEntry}${backgroundSearch}${hash}` as import('next').Route,
      displayPath: `${pathname}${hash}` as import('next').Route,
    };
  }

  return { href: cleanModalRoutePath(path) as import('next').Route };
}

export function createGalleryModalRouteResolver(
  scope: GalleryModalRouteScope,
): ModalRouteResolver {
  return (path) => resolveGalleryModalRoute(path, scope);
}
