import type { VersionKey } from '@daoyuan/content/versioning';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { characterPath } from '@daoyuan/content/character/routes';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';

export function characterMarkdownPath(version: VersionKey, name: string): `/md/${VersionKey}/characters/${string}` {
  return `/md${characterPath(version, name)}`;
}

export function loreMarkdownPath(version: VersionKey, entry: Pick<LoreRecord, 'id' | 'category' | 'title'>): `/md/${VersionKey}/lore/${string}/${string}` {
  const publicPath = loreEntryPath(version, entry);
  return `/md${publicPath}` as `/md/${VersionKey}/lore/${string}/${string}`;
}

/** The Markdown representation of a Workshop detail route, `/md/<kind>/workshop/<uuid>`. */
export function workshopEntryMarkdownPath(kind: WikiEntryKind, entryId: string): `/md/${string}` {
  return `/md${workshopEntryPath(kind, entryId)}`;
}

/** Canonical absolute URL of a public path under the App-selected site URL. */
export function absolutePublicUrl(siteUrl: URL, path: string): string {
  return new URL(path, siteUrl).toString();
}
