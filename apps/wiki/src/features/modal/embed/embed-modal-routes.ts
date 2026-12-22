import type { Route } from 'next';
import { isBuiltinDetailPath, isWorkshopEntryPath, WIKI_EMBED_PATH_PREFIX } from '@daoyuan/content/wiki-dataset/routes';
import type { ScopedModalRouteTarget } from '@/features/modal/navigation/route-types';

export function resolveEmbedModalPath(canonicalPath: string): Route {
  const url = new URL(canonicalPath, 'https://daoyuan.local');
  if (url.pathname.startsWith(`${WIKI_EMBED_PATH_PREFIX}/`)) {
    return `${url.pathname}${url.search}` as Route;
  }
  if (isBuiltinDetailPath(url.pathname) || isWorkshopEntryPath(url.pathname)) {
    return `${WIKI_EMBED_PATH_PREFIX}${url.pathname}${url.search}` as Route;
  }
  return canonicalPath as Route;
}

export function resolveEmbedModalRoute(canonicalPath: string): ScopedModalRouteTarget {
  const displayPath = resolveEmbedModalPath(canonicalPath);
  const url = new URL(displayPath, 'https://daoyuan.local');

  return {
    href: url.pathname as Route,
    displayPath,
  };
}
