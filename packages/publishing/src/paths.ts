import type { VersionKey } from '@daoyuan/content/versioning';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';

export function characterMarkdownPath(version: VersionKey, name: string): `/md/${VersionKey}/characters/${string}` {
  return `/md/${version}/characters/${encodeURIComponent(name)}`;
}

export function loreMarkdownPath(version: VersionKey, entry: Pick<LoreRecord, 'id' | 'category' | 'title'>): `/md/${VersionKey}/lore/${string}/${string}` {
  const publicPath = loreEntryPath(version, entry);
  return `/md${publicPath}` as `/md/${VersionKey}/lore/${string}/${string}`;
}

/** Canonical absolute URL of a public path under the App-selected site URL. */
export function absolutePublicUrl(siteUrl: URL, path: string): string {
  return new URL(path, siteUrl).toString();
}
