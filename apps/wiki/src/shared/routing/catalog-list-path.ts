import type { Route } from 'next';
import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { versionPath, type VersionKey } from '@daoyuan/content/versioning';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';

/** Workshop spans no game version. Both catalogs keep the reader in their current source. */
export function catalogListPath(kind: WikiEntryKind, version: VersionKey | null): Route {
  if (version === null) return workshopListPath(kind) as Route;
  return (kind === 'character' ? versionPath(version) : loreIndexPath(version)) as Route;
}

/** A version's fortunes; no other source has them. */
export function fortuneIndexPath(version: VersionKey): `/${VersionKey}/fortunes` {
  return `/${version}/fortunes`;
}
