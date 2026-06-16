export type ModalRouteScope = 'changelog';

export type ScopedModalRouteTarget = {
  href: import('next').Route;
  displayPath?: import('next').Route;
};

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

function resolveRootModalRoute(path: string): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  const displayPath = pathWithParams(pathname, params, hash) as import('next').Route;
  const match = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (!match) {
    return { href: displayPath };
  }

  const [, routeVersion, routeName] = match;
  const query = params.toString();
  return {
    href: `/(.)${routeVersion}/characters/${routeName}${query ? `?${query}` : ''}${hash}` as import('next').Route,
    displayPath,
  };
}

function resolveChangelogModalRoute(path: string): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  const displayPath = pathWithParams(pathname, params, hash) as import('next').Route;
  const match = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (!match) {
    return { href: displayPath };
  }

  const [, routeVersion, routeName] = match;
  const query = params.toString();
  return {
    href: `/changelog/(..)${routeVersion}/characters/${routeName}${query ? `?${query}` : ''}${hash}` as import('next').Route,
    displayPath,
  };
}

export function resolveScopedModalRoute(
  path: string,
  scope: ModalRouteScope | undefined,
): ScopedModalRouteTarget {
  const cleanPath = buildModalRoutePushPath(path);
  if (scope === 'changelog') {
    return resolveChangelogModalRoute(cleanPath);
  }
  return resolveRootModalRoute(cleanPath);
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
  const replacePath = () => {
    const currentPath = currentCleanModalPath();
    if (
      currentPath !== scheduledFromPath &&
      currentPath !== displayPath &&
      currentPath !== expectedActivePath
    ) {
      return;
    }

    window.history.replaceState(window.history.state, '', displayPath);
  };

  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(replacePath);
    return;
  }

  window.setTimeout(replacePath, 0);
}
