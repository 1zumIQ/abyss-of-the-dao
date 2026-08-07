import type {
  CharacterRecord,
  PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import type { ApplauseFeaturedTop } from '@daoyuan/catalog/applause/protocol';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { WikiPortraitSource } from '@/modules/catalog/character/contracts';
import {
  resolvePreferredPortraitVariant,
  type PortraitPreferences,
} from '@/modules/catalog/preferences/domain';

export type GalleryCharacter = Pick<
  CharacterRecord,
  | 'id'
  | 'name'
  | 'aliases'
  | 'affiliation'
  | 'affiliations'
  | 'gender'
  | 'world'
  | 'realm'
  | 'realmTier'
> & {
  cardSummary: string;
  portrait?: WikiPortraitSource;
  femalePortrait?: WikiPortraitSource;
  specialPortrait?: WikiPortraitSource;
};

export function galleryHasFemalePortrait(character: GalleryCharacter): boolean {
  return character.gender === '男' && character.femalePortrait !== undefined;
}

export function galleryHasSpecialPortrait(character: GalleryCharacter): boolean {
  return character.specialPortrait !== undefined;
}

export function galleryPreferredPortraitVariant(
  character: GalleryCharacter,
  preferences: PortraitPreferences,
): PortraitVariant {
  return resolvePreferredPortraitVariant(preferences, {
    female: galleryHasFemalePortrait(character),
    special: galleryHasSpecialPortrait(character),
  });
}

export function galleryPortraitFor(
  character: GalleryCharacter,
  variant?: PortraitVariant,
): WikiPortraitSource | undefined {
  if (variant === 'female' && galleryHasFemalePortrait(character)) {
    return character.femalePortrait;
  }
  if (variant === 'special' && galleryHasSpecialPortrait(character)) {
    return character.specialPortrait;
  }
  return character.portrait;
}

export type GalleryData = {
  sourceVersion: VersionKey;
  generatedAt: string;
  characters: GalleryCharacter[];
  /**
   * SSR-resolved previous-week featured Top N for this version. `unavailable`
   * (or an older payload without the field) renders no featured row.
   */
  featuredTop?: ApplauseFeaturedTop;
};

export const GALLERY_ORDER_MODES = ['legacy', 'discovery', 'ranked'] as const;

export type GalleryOrderMode = (typeof GALLERY_ORDER_MODES)[number];

export type GalleryFeaturedRow =
  | { state: 'loading' }
  | { state: 'ready'; count: number; source: 'previous' | 'current' };
