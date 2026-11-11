import type { Route } from 'next';
import type { VersionKey } from '@daoyuan/content/versioning';
import { characterPath } from '@daoyuan/content/character/routes';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { isWorkshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import type { ScopedModalRouteTarget } from '@/features/modal/navigation/route-types';

export function embedCharacterPath(version: VersionKey, name: string): `/embed/${VersionKey}/characters/${string}` {
  return `/embed${characterPath(version, name)}` as `/embed/${VersionKey}/characters/${string}`;
}

export function embedLoreEntryPath(
  version: VersionKey,
  entry: Pick<LoreRecord, 'id' | 'category' | 'title'>,
): `/embed/${VersionKey}/lore/${string}/${string}` {
  return `/embed${loreEntryPath(version, entry)}` as `/embed/${VersionKey}/lore/${string}/${string}`;
}

export function resolveEmbedModalPath(canonicalPath: string): Route {
  const url = new URL(canonicalPath, 'https://daoyuan.local');
  if (url.pathname.startsWith('/embed/')) {
    return `${url.pathname}${url.search}` as Route;
  }
  if (
    /^\/v\d+\/characters\/[^/]+$/.test(url.pathname)
    || /^\/v\d+\/lore\/[^/]+\/[^/]+$/.test(url.pathname)
    || isWorkshopEntryPath(url.pathname)
  ) {
    return `/embed${url.pathname}${url.search}` as Route;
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
