import type { VersionKey } from '@/modules/catalog/versioning';
import { normalizePortraitVariant } from '@/modules/catalog/character/domain';
import type { LoreRecord } from '@/modules/catalog/lore/domain';
import { characterPath } from '@/modules/catalog/character/routes';
import { loreEntryPath } from '@/modules/catalog/lore/routes';

export type ModalRouteScope = 'changelog' | {
  kind: 'gallery';
  backgroundVersion: string;
  backgroundSearch?: string;
};

export type ScopedModalRouteTarget = {
  href: import('next').Route;
  displayPath?: import('next').Route;
};

export type ModalRoutePrefetchTarget = {
  href: import('next').Route;
  dedupeKey: string;
};

export type CharacterModalTarget = {
  kind: 'character';
  version: VersionKey;
  name: string;
};

export type LoreModalTarget = {
  kind: 'lore';
  version: VersionKey;
  entry: Pick<LoreRecord, 'id' | 'category' | 'title'>;
};

export type RouteModalTarget = CharacterModalTarget | LoreModalTarget;

function encodeRouteKeyPart(value: string): string {
  return encodeURIComponent(value);
}

export function routeModalTargetPath(target: RouteModalTarget): import('next').Route {
  if (target.kind === 'character') {
    return characterPath(target.version, target.name) as import('next').Route;
  }
  return loreEntryPath(target.version, target.entry) as import('next').Route;
}

export function routeModalTargetKey(target: RouteModalTarget): string {
  if (target.kind === 'character') {
    return `character:${target.version}:${encodeRouteKeyPart(target.name)}`;
  }
  return `lore:${target.version}:${target.entry.id}`;
}

export function routeModalTargetLabel(target: RouteModalTarget): string {
  return target.kind === 'character' ? '正在打开人物详情' : '正在打开设定词条';
}

export function resolveScopedModalTarget(
  target: RouteModalTarget,
  scope: ModalRouteScope | undefined,
): ScopedModalRouteTarget {
  return resolveScopedModalRoute(routeModalTargetPath(target), scope);
}

function splitRoutePath(path: string): {
  pathname: string;
  search: string;
  hash: string;
} {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');

  return {
    pathname: queryIndex === -1 ? pathWithSearch : pathWithSearch.slice(0, queryIndex),
    search: queryIndex === -1 ? '' : pathWithSearch.slice(queryIndex + 1),
    hash,
  };
}

export function cleanModalRoutePath(path: string): string {
  const { pathname, hash } = splitRoutePath(path);

  return `${pathname}${hash}`;
}

export function buildModalRoutePushPath(path: string): import('next').Route {
  return cleanModalRoutePath(path) as import('next').Route;
}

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
  const { pathname, search, hash } = splitRoutePath(path);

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

function isGalleryBackgroundModalPath(pathname: string): boolean {
  return /^\/[^/]+\/modal\/[^/]+\/(?:characters|lore)\//.test(pathname);
}

export function resolveModalRoutePrefetchTarget(path: string): ModalRoutePrefetchTarget {
  const { pathname, params } = splitModalRoutePath(path);

  if (isGalleryBackgroundModalPath(pathname)) {
    const backgroundSearch = buildGalleryModalBackgroundSearch(params) ?? '';
    const href = `${pathname}${backgroundSearch}` as import('next').Route;
    return {
      href,
      dedupeKey: href,
    };
  }

  // Other modal query/hash state is client display state; prefetch the shared RSC route.
  return {
    href: pathname as import('next').Route,
    dedupeKey: pathname,
  };
}

function buildCharacterDisplayParams(params: URLSearchParams): URLSearchParams {
  const displayParams = new URLSearchParams();
  const portrait = normalizePortraitVariant(params.get('portrait'));
  if (portrait) displayParams.set('portrait', portrait);
  return displayParams;
}

function resolveGalleryModalRoute(path: string, scope: Extract<ModalRouteScope, { kind: 'gallery' }>): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  const characterMatch = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (characterMatch) {
    const [, routeVersion, routeName] = characterMatch;
    const backgroundSearch = buildGalleryModalBackgroundSearch(scope.backgroundSearch) ?? '';
    const displayPath = pathWithParams(pathname, buildCharacterDisplayParams(params), hash) as import('next').Route;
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

function resolveChangelogModalRoute(path: string): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  const characterMatch = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (characterMatch) {
    const [, routeVersion, routeName] = characterMatch;
    return {
      href: `/changelog/(..)${routeVersion}/characters/${routeName}${hash}` as import('next').Route,
      displayPath: pathWithParams(pathname, buildCharacterDisplayParams(params), hash) as import('next').Route,
    };
  }

  const loreMatch = /^\/([^/]+)\/lore\/([^/?#]+)\/([^/?#]+)$/.exec(pathname);
  if (loreMatch) {
    const [, routeVersion, routeCategory, routeEntry] = loreMatch;
    return {
      href: `/changelog/(..)${routeVersion}/lore/${routeCategory}/${routeEntry}${hash}` as import('next').Route,
      displayPath: `${pathname}${hash}` as import('next').Route,
    };
  }

  return { href: cleanModalRoutePath(path) as import('next').Route };
}

export function resolveScopedModalRoute(
  path: string,
  scope: ModalRouteScope | undefined,
): ScopedModalRouteTarget {
  if (scope === 'changelog') {
    return resolveChangelogModalRoute(path);
  }
  if (scope?.kind === 'gallery') {
    return resolveGalleryModalRoute(path, scope);
  }
  return { href: buildModalRoutePushPath(path) };
}

function currentCleanModalPath(): string {
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

export function scheduleModalDisplayPath(
  displayPath: import('next').Route | undefined,
  activePath?: import('next').Route,
) {
  if (typeof window === 'undefined' || !displayPath) return;

  const scheduledFromPath = currentCleanModalPath();
  const cleanDisplayPath = cleanModalRoutePath(displayPath);
  const expectedActivePath = activePath ? cleanModalRoutePath(activePath) : undefined;
  const scheduleNext = (callback: () => void) => {
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(callback);
      return;
    }

    window.setTimeout(callback, 16);
  };
  const replacePath = (attempt = 0) => {
    const currentPath = currentCleanModalPath();

    if (currentPath === cleanDisplayPath || currentPath === expectedActivePath) {
      window.history.replaceState(window.history.state, '', displayPath);
      return;
    }

    if (expectedActivePath && currentPath === scheduledFromPath && attempt < 30) {
      scheduleNext(() => replacePath(attempt + 1));
      return;
    }

    if (!expectedActivePath && currentPath === scheduledFromPath) {
      window.history.replaceState(window.history.state, '', displayPath);
      return;
    }

    if (expectedActivePath && currentPath === scheduledFromPath) {
      window.history.replaceState(window.history.state, '', displayPath);
    }
  };

  scheduleNext(() => replacePath());
}
