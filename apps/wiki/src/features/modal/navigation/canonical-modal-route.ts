import { normalizePortraitVariant } from '@daoyuan/content/character/domain';
import { isWorkshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { parseModalRoutePath } from '@/features/modal/navigation/route-path';

type CanonicalCharacterModalRoute = {
  kind: 'character';
  version: string;
  name: string;
  hash: string;
  displayPath: import('next').Route;
};

type CanonicalLoreModalRoute = {
  kind: 'lore';
  version: string;
  category: string;
  entry: string;
  hash: string;
  displayPath: import('next').Route;
};

export type CanonicalModalRoute = CanonicalCharacterModalRoute | CanonicalLoreModalRoute;

function pathWithParams(pathname: string, params: URLSearchParams, hash: string): import('next').Route {
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}` as import('next').Route;
}

function characterDisplayParams(search: string): URLSearchParams {
  const params = new URLSearchParams();
  const portrait = normalizePortraitVariant(new URLSearchParams(search).get('portrait'));
  if (portrait) params.set('portrait', portrait);
  return params;
}

export function parseCanonicalModalRoute(path: string): CanonicalModalRoute | undefined {
  const { pathname, search, hash } = parseModalRoutePath(path);
  const characterMatch = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (characterMatch) {
    const [, version, name] = characterMatch;
    return {
      kind: 'character',
      version,
      name,
      hash,
      displayPath: pathWithParams(pathname, characterDisplayParams(search), hash),
    };
  }

  const loreMatch = /^\/([^/]+)\/lore\/([^/?#]+)\/([^/?#]+)$/.exec(pathname);
  if (!loreMatch) return undefined;

  const [, version, category, entry] = loreMatch;
  return {
    kind: 'lore',
    version,
    category,
    entry,
    hash,
    displayPath: `${pathname}${hash}` as import('next').Route,
  };
}

export function rootModalSlotPath(
  route: CanonicalModalRoute,
  search = '',
): import('next').Route {
  const targetPath = route.kind === 'character'
    ? `/modal/${route.version}/characters/${route.name}`
    : `/modal/${route.version}/lore/${route.category}/${route.entry}`;

  return `${targetPath}${search}${route.hash}` as import('next').Route;
}

export function isRootModalSlotPath(pathname: string): boolean {
  return /^\/modal\/[^/]+\/(?:characters\/[^/]+|lore\/[^/]+\/[^/]+)$/.test(pathname)
    || isWorkshopEntryPath(pathname.slice('/modal'.length));
}
