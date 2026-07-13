import 'server-only';

import { resolveMetadataBaseUrl } from '../config/site';
import type { VersionKey } from '../config/versions';
import type { LoreRecord } from '../domain/lore';
import { loreEntryPath } from '../domain/loreRoute';

export function characterMarkdownPath(version: VersionKey, name: string): `/md/${VersionKey}/characters/${string}` {
  return `/md/${version}/characters/${encodeURIComponent(name)}`;
}

export function loreMarkdownPath(version: VersionKey, entry: Pick<LoreRecord, 'id' | 'category' | 'title'>): `/md/${VersionKey}/lore/${string}/${string}` {
  const publicPath = loreEntryPath(version, entry);
  return `/md${publicPath}` as `/md/${VersionKey}/lore/${string}/${string}`;
}

export function absoluteAgentUrl(path: string): string {
  return new URL(path, resolveMetadataBaseUrl()).toString();
}
