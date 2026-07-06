import type { Route } from 'next';
import type { VersionKey } from '../config/versions';
import { characterPath } from '../domain/characterRoute';
import type { LoreRecord } from '../domain/lore';
import { loreEntryPath } from '../domain/loreRoute';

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
  if (/^\/v\d+\/characters\/[^/]+$/.test(url.pathname) || /^\/v\d+\/lore\/[^/]+\/[^/]+$/.test(url.pathname)) {
    return `/embed${url.pathname}${url.search}` as Route;
  }
  return canonicalPath as Route;
}
