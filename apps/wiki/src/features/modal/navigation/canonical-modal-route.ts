import { normalizePortraitVariant } from '@daoyuan/content/character/domain';
import { isWorkshopEntryPath, parseBuiltinDetailPath, type BuiltinDetailRoute } from '@daoyuan/content/wiki-dataset/routes';
import { parseModalRoutePath } from '@/features/modal/navigation/route-path';

export type CanonicalModalRoute = BuiltinDetailRoute & Readonly<{
  hash: string;
  displayPath: import('next').Route;
}>;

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
  const route = parseBuiltinDetailPath(pathname);
  if (route === null) return undefined;
  return route.kind === 'character'
    ? { ...route, hash, displayPath: pathWithParams(pathname, characterDisplayParams(search), hash) }
    : { ...route, hash, displayPath: `${pathname}${hash}` as import('next').Route };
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
  if (!pathname.startsWith('/modal/')) return false;
  const detailPath = pathname.slice('/modal'.length);
  return parseBuiltinDetailPath(detailPath) !== null || isWorkshopEntryPath(detailPath);
}
