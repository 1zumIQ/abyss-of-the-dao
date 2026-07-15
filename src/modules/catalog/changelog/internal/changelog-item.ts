import type { CharacterImageSize } from '@/modules/catalog/character/domain';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@/modules/catalog/versioning';

export type ChangelogItem = {
  version: string;
  label: string;
  added: Array<{
    name: string;
    gender: string;
    realm: string;
    realmTier: string;
    affiliation: string;
    imageThumb: string;
    imageThumbSize?: CharacterImageSize;
  }>;
  removed: Array<{
    name: string;
  }>;
  updated: Array<{
    name: string;
    image?: {
      oldThumb: string;
      oldThumbSize?: CharacterImageSize;
      newThumb: string;
      newThumbSize?: CharacterImageSize;
    };
    settings: Array<{
      field: string;
      oldValue: string;
      newValue: string;
    }>;
    textUpdatedFields: string[];
    gender: string;
    realm: string;
    realmTier: string;
    affiliation: string;
    imageThumb: string;
    imageThumbSize?: CharacterImageSize;
  }>;
};

export function getPreviousChangelogVersion(version: string): VersionKey | undefined {
  const currentIndex = PUBLISHED_VERSION_KEYS.indexOf(version as VersionKey);
  return currentIndex > 0 ? PUBLISHED_VERSION_KEYS[currentIndex - 1] : undefined;
}
