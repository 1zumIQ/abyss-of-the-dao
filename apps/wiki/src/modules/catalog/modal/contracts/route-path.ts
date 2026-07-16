export type ModalRoutePathParts = {
  pathname: string;
  search: string;
  hash: string;
};

export function parseModalRoutePath(path: string): ModalRoutePathParts {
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
  const { pathname, hash } = parseModalRoutePath(path);
  return `${pathname}${hash}`;
}

export function buildModalRoutePushPath(path: string): import('next').Route {
  return cleanModalRoutePath(path) as import('next').Route;
}

export function resolveModalRoute(path: string): {
  href: import('next').Route;
  displayPath?: import('next').Route;
} {
  return { href: buildModalRoutePushPath(path) };
}
