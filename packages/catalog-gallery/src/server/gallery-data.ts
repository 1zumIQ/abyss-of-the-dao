import 'server-only';

import {
  characterCardSummary,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  type CharacterData,
  type CharacterRecord,
} from '@daoyuan/content/character/domain';
import {
  type VersionKey,
} from '@daoyuan/content/versioning';
import type { ApplauseFeaturedTop } from '@daoyuan/applause/protocol';
import { unavailableFeaturedTop } from '@daoyuan/applause/server/featured-top';
import type {
  GalleryCharacter,
  GalleryData,
} from '@daoyuan/catalog-gallery/contracts';
import { toWikiPortraitSource } from '@daoyuan/catalog-data/domain/character';
import type { CatalogReader } from '@daoyuan/catalog-data/server/catalog';
import { requireWikiCatalogVersion } from '@daoyuan/catalog-data/server/version';

/** What the gallery reads besides its own projection. */
export type GalleryDataSources = Readonly<{
  catalog: Pick<CatalogReader, 'getVersionDataset'>;
  /** The featured applause row; when it fails, the gallery shows the row as unavailable. */
  loadFeaturedTop(version: VersionKey): Promise<ApplauseFeaturedTop>;
}>;

export function projectGalleryCharacter(character: CharacterRecord): GalleryCharacter {
  const portrait = toWikiPortraitSource(characterPrimaryPortraitFor(character));
  const femalePortrait = hasFemalePortraitVariant(character)
    ? toWikiPortraitSource(characterPrimaryPortraitFor(character, 'female'))
    : undefined;
  const specialPortrait = hasSpecialPortraitVariant(character)
    ? toWikiPortraitSource(characterPrimaryPortraitFor(character, 'special'))
    : undefined;

  return {
    id: character.id,
    name: character.name,
    aliases: character.aliases,
    affiliation: character.affiliation,
    ...(character.affiliations ? { affiliations: character.affiliations } : {}),
    gender: character.gender,
    world: character.world,
    realm: character.realm,
    realmTier: character.realmTier,
    ...(portrait ? { portrait } : {}),
    ...(femalePortrait ? { femalePortrait } : {}),
    ...(specialPortrait ? { specialPortrait } : {}),
    cardSummary: characterCardSummary(character),
  };
}

/** Gallery data per version, keeping each version's dataset for the process lifetime. */
export function createGalleryDataLoader(sources: GalleryDataSources) {
  const galleryDatasets = new Map<VersionKey, Promise<CharacterData>>();

  async function resolveFeaturedTop(version: VersionKey): Promise<ApplauseFeaturedTop> {
    try {
      return await sources.loadFeaturedTop(version);
    } catch {
      // The featured row is optional: runtime/Redis failures never block the
      // gallery characters themselves.
      return unavailableFeaturedTop();
    }
  }

  function getGalleryDataset(version: VersionKey): Promise<CharacterData> {
    const cached = galleryDatasets.get(version);
    if (cached) return cached;

    const dataset = sources.catalog.getVersionDataset(version);
    galleryDatasets.set(version, dataset);
    void dataset.catch(() => {
      if (galleryDatasets.get(version) === dataset) {
        galleryDatasets.delete(version);
      }
    });

    return dataset;
  }

  async function loadVersionGalleryData(
    versionValue: unknown,
  ): Promise<GalleryData> {
    const version = requireWikiCatalogVersion(versionValue);
    const dataset = await getGalleryDataset(version);

    return {
      sourceVersion: version,
      generatedAt: dataset.generatedAt,
      characters: dataset.characters.map(projectGalleryCharacter),
      featuredTop: await resolveFeaturedTop(version),
    };
  }

  return Object.freeze({ loadVersionGalleryData });
}
