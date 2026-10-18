import type { CatalogChangelogArtifactEntry } from '@daoyuan/catalog-data/artifacts';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/catalog/versioning';

export type ChangelogItem = Omit<CatalogChangelogArtifactEntry, 'version'> & {
  version: VersionKey;
};

export function getPreviousChangelogVersion(version: VersionKey): VersionKey | undefined {
  const currentIndex = PUBLISHED_VERSION_KEYS.indexOf(version);
  return currentIndex > 0 ? PUBLISHED_VERSION_KEYS[currentIndex - 1] : undefined;
}
