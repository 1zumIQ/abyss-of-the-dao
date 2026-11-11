import type { Route } from 'next';
import { characterPath } from '@daoyuan/content/character/routes';
import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { versionPath, type VersionKey } from '@daoyuan/content/versioning';
import { workshopEntryPath, workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/workshop-search';
import type { CatalogSearchIdentity } from '@/shared/search/search-source';
import type { GalleryCharacter, GallerySource } from '@/features/gallery/gallery';
import {
  BUILTIN_GALLERY_FILTER_OPTIONS,
  carriedGalleryFilterOptions,
  type GalleryFilterOptions,
} from '@/features/gallery/filter-characters';
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';

/**
 * Everything a gallery does differently by source. The gallery page, its
 * filters, grid and cards are one implementation over these answers.
 */

export const WORKSHOP_GALLERY_SOURCE = { kind: 'workshop' } as const satisfies GallerySource;

/**
 * The game version a gallery shows; null for the Workshop gallery, which
 * spans no version. What belongs to a version follows it: applause, weekly
 * ordering, rankings, Fortune, share landings and the default-version
 * redirect.
 */
export function gallerySourceVersion(source: GallerySource): VersionKey | null {
  return source.kind === 'builtin' ? source.version : null;
}

/** The gallery's own path, which a modal opened from it returns to. */
export function gallerySourcePath(source: GallerySource): Route {
  return (source.kind === 'builtin' ? versionPath(source.version) : workshopListPath('character')) as Route;
}

/** The Lore list beside the gallery: its version's, or Workshop Lore. */
export function galleryLorePath(source: GallerySource): Route {
  return (source.kind === 'builtin' ? loreIndexPath(source.version) : workshopListPath('lore')) as Route;
}

/** One key per gallery, for its grid measurements and its cards' view-transition names. */
export function gallerySourceKey(source: GallerySource): string {
  return source.kind === 'builtin' ? source.version : source.kind;
}

/**
 * The options a gallery's filters offer: the game's own values for a version,
 * whose characters they describe, and the values the characters carry for the
 * Workshop, whose packages write their own.
 */
export function galleryFilterOptions(
  source: GallerySource,
  characters: readonly GalleryCharacter[],
): GalleryFilterOptions {
  return source.kind === 'builtin' ? BUILTIN_GALLERY_FILTER_OPTIONS : carriedGalleryFilterOptions(characters);
}

/** The search a gallery's search box queries. */
export function gallerySearchIdentity(source: GallerySource): CatalogSearchIdentity {
  return {
    sourceVersion: source.kind === 'builtin' ? source.version : WORKSHOP_SEARCH_SOURCE,
    scope: 'characters',
  };
}

/** A character's own page: its version's character route, or its Workshop entry route. */
export function galleryCharacterPath(
  source: GallerySource,
  character: Pick<GalleryCharacter, 'name' | 'entryId'>,
): Route {
  return (source.kind === 'builtin'
    ? characterPath(source.version, character.name)
    : workshopEntryPath('character', character.entryId)) as Route;
}

/** A character as the Modal's sequence steps to it: its version's character, or its Workshop entry. */
export function gallerySequenceEntry(
  source: GallerySource,
  character: Pick<GalleryCharacter, 'name' | 'entryId'>,
): ModalCharacterSequenceEntry {
  return source.kind === 'builtin'
    ? { version: source.version, name: character.name }
    : { workshopEntryId: character.entryId };
}
