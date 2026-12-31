import type { CatalogChangelogArtifactEntry, CatalogChangelogUpdatedItem } from '@daoyuan/data/artifacts';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';

/** What the timeline shows of a version's changes. */
export type ChangelogItem = Pick<CatalogChangelogArtifactEntry, 'label' | 'removed'> & {
  version: VersionKey;
  added: Pick<
    CatalogChangelogArtifactEntry['added'][number],
    'name' | 'gender' | 'realm' | 'affiliation' | 'portrait'
  >[];
  updated: (Pick<CatalogChangelogUpdatedItem, 'name' | 'settings' | 'textUpdatedFields' | 'portrait'> & {
    /** The portrait before this version, when the version changed it. */
    previousPortrait?: CatalogChangelogUpdatedItem['portrait'];
  })[];
};

export function getPreviousChangelogVersion(version: VersionKey): VersionKey | undefined {
  const currentIndex = PUBLISHED_VERSION_KEYS.indexOf(version);
  return currentIndex > 0 ? PUBLISHED_VERSION_KEYS[currentIndex - 1] : undefined;
}
