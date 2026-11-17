import type { PortraitVariant } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { ApplauseFeaturedTop } from '@daoyuan/applause/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { WikiPortraitSource } from '@/shared/character/portrait';
import { resolvePreferredPortraitVariant, type PortraitPreferences } from '@/features/preferences/preferences';

/**
 * Where a gallery's characters come from: one game version's Dataset, or
 * every public Workshop package. What differs between the two is answered
 * by `gallery-source.ts`.
 */
export type GallerySource =
  | Readonly<{ kind: 'builtin'; version: VersionKey }>
  | Readonly<{ kind: 'workshop' }>;

/** A card's character, in the builtin record's terms whatever its source. */
type GalleryCharacterFields = Pick<
  CharacterRecord,
  | 'name'
  | 'aliases'
  | 'affiliation'
  | 'affiliations'
  | 'gender'
  | 'world'
  | 'realm'
  | 'realmTier'
> & {
  /** Favorites, search keys, element keys and transition names name a character by it. */
  entryId: WikiEntryId;
  cardSummary: string;
  portrait?: WikiPortraitSource;
  femalePortrait?: WikiPortraitSource;
  specialPortrait?: WikiPortraitSource;
};

/** A character of a game version, numbered as applause and the version's ordering know it. */
export type BuiltinGalleryCharacter = GalleryCharacterFields & Pick<CharacterRecord, 'id'>;

/** A Workshop character, with the package that publishes it. */
export type WorkshopGalleryCharacter = GalleryCharacterFields & { packageId: string };

export type GalleryCharacter = BuiltinGalleryCharacter | WorkshopGalleryCharacter;

export function isBuiltinGalleryCharacter(character: GalleryCharacter): character is BuiltinGalleryCharacter {
  return 'id' in character;
}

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

/** A Workshop package as the gallery's package filter names it. */
export type GalleryPackage = Readonly<{ packageId: string; title: string }>;

export type BuiltinGalleryData = {
  source: Extract<GallerySource, { kind: 'builtin' }>;
  generatedAt: string;
  characters: BuiltinGalleryCharacter[];
  /**
   * SSR-resolved previous-week featured Top N for this version. `unavailable`
   * (or an older payload without the field) renders no featured row.
   */
  featuredTop?: ApplauseFeaturedTop;
};

export type WorkshopGalleryData = {
  source: Extract<GallerySource, { kind: 'workshop' }>;
  /** The packages of the catalog's character index, in its order. */
  packages: readonly GalleryPackage[];
  characters: WorkshopGalleryCharacter[];
};

export type GalleryData = BuiltinGalleryData | WorkshopGalleryData;

export const GALLERY_ORDER_MODES = ['legacy', 'discovery', 'ranked'] as const;

export type GalleryOrderMode = (typeof GALLERY_ORDER_MODES)[number];

export type GalleryFeaturedRow =
  | { state: 'loading' }
  | { state: 'ready'; count: number; source: 'previous' | 'current' };
