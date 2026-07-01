import type { VersionKey } from '../config/versions';
import type { LoreRecord } from '../domain/lore';
import { characterPath } from '../domain/characterRoute';
import { loreEntryPath } from '../domain/loreRoute';

export type ModalRouteScope = 'changelog' | {
  kind: 'gallery';
  backgroundVersion: string;
  backgroundSearch?: string;
};

export type ScopedModalRouteTarget = {
  href: import('next').Route;
  displayPath?: import('next').Route;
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

export function cleanModalRoutePath(path: string): string {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');

  return `${queryIndex === -1 ? pathWithSearch : pathWithSearch.slice(0, queryIndex)}${hash}`;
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
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');

  return {
    pathname: queryIndex === -1 ? pathWithSearch : pathWithSearch.slice(0, queryIndex),
    params: queryIndex === -1 ? new URLSearchParams() : new URLSearchParams(pathWithSearch.slice(queryIndex + 1)),
    hash,
  };
}

function pathWithParams(pathname: string, params: URLSearchParams, hash: string): string {
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}`;
}

function resolveGalleryModalRoute(path: string, scope: Extract<ModalRouteScope, { kind: 'gallery' }>): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  const displayPath = pathWithParams(pathname, params, hash) as import('next').Route;
  const characterMatch = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (characterMatch) {
    const [, routeVersion, routeName] = characterMatch;
    const backgroundSearch = buildGalleryModalBackgroundSearch(scope.backgroundSearch) ?? '';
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
      displayPath,
    };
  }

  return { href: displayPath };
}

function resolveChangelogModalRoute(path: string): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  const displayPath = pathWithParams(pathname, params, hash) as import('next').Route;
  const characterMatch = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (characterMatch) {
    const [, routeVersion, routeName] = characterMatch;
    const query = params.toString();
    return {
      href: `/changelog/(..)${routeVersion}/characters/${routeName}${query ? `?${query}` : ''}${hash}` as import('next').Route,
      displayPath,
    };
  }

  const loreMatch = /^\/([^/]+)\/lore\/([^/?#]+)\/([^/?#]+)$/.exec(pathname);
  if (loreMatch) {
    const [, routeVersion, routeCategory, routeEntry] = loreMatch;
    const query = params.toString();
    return {
      href: `/changelog/(..)${routeVersion}/lore/${routeCategory}/${routeEntry}${query ? `?${query}` : ''}${hash}` as import('next').Route,
      displayPath,
    };
  }

  return { href: displayPath };
}

export function resolveScopedModalRoute(
  path: string,
  scope: ModalRouteScope | undefined,
): ScopedModalRouteTarget {
  const cleanPath = buildModalRoutePushPath(path);
  if (scope === 'changelog') {
    return resolveChangelogModalRoute(cleanPath);
  }
  if (scope?.kind === 'gallery') {
    return resolveGalleryModalRoute(cleanPath, scope);
  }
  return { href: cleanPath };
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

    if (currentPath === displayPath || currentPath === expectedActivePath) {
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
