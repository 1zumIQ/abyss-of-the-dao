import { normalizePortraitVariant } from '@/modules/catalog/character/domain';
import type {
  ModalRouteResolver,
  ScopedModalRouteTarget,
} from '@/modules/catalog/modal/contracts';

type ParsedRoutePath = {
  pathname: string;
  params: URLSearchParams;
  hash: string;
};

function parseRoutePath(path: string): ParsedRoutePath {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');
  const pathname = queryIndex === -1 ? pathWithSearch : pathWithSearch.slice(0, queryIndex);
  const search = queryIndex === -1 ? '' : pathWithSearch.slice(queryIndex + 1);

  return {
    pathname,
    params: new URLSearchParams(search),
    hash,
  };
}

function pathWithParams(pathname: string, params: URLSearchParams, hash: string): string {
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}`;
}

function characterDisplayParams(params: URLSearchParams): URLSearchParams {
  const displayParams = new URLSearchParams();
  const portrait = normalizePortraitVariant(params.get('portrait'));
  if (portrait) displayParams.set('portrait', portrait);
  return displayParams;
}

export const resolveChangelogModalRoute: ModalRouteResolver = (
  path,
): ScopedModalRouteTarget => {
  const { pathname, params, hash } = parseRoutePath(path);
  const characterMatch = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (characterMatch) {
    const [, routeVersion, routeName] = characterMatch;
    return {
      href: `/changelog/(..)${routeVersion}/characters/${routeName}${hash}` as import('next').Route,
      displayPath: pathWithParams(
        pathname,
        characterDisplayParams(params),
        hash,
      ) as import('next').Route,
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

  return {
    href: `${pathname}${hash}` as import('next').Route,
  };
};
