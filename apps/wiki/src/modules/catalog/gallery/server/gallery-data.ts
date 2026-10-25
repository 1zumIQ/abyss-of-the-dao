import 'server-only';

import { getVersionDataset } from '@/modules/catalog/character/query';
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
import {
  resolveGalleryFeaturedTop,
  unavailableFeaturedTop,
} from '@daoyuan/applause/server/featured-top';
import {
  applauseCatalogRuntime,
  getApplauseRuntimeServices,
} from '@/modules/catalog/applause/server';
import type {
  GalleryCharacter,
  GalleryData,
} from '@/modules/catalog/gallery/contracts';
import { toWikiPortraitSource } from '@/modules/catalog/character/contracts';
import { requireWikiCatalogVersion } from '@/modules/catalog/version/server';

const galleryDatasets = new Map<VersionKey, Promise<CharacterData>>();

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

export async function loadVersionGalleryData(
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

async function resolveFeaturedTop(version: VersionKey): Promise<ApplauseFeaturedTop> {
  try {
    const services = getApplauseRuntimeServices(applauseCatalogRuntime);
    return await resolveGalleryFeaturedTop({
      version,
      repository: services.repository,
      publishedVersionKeys: applauseCatalogRuntime.publishedVersionKeys,
      loadDataset: applauseCatalogRuntime.loadFeaturedTopDataset,
    });
  } catch {
    // The featured row is optional: runtime/Redis failures never block the
    // gallery characters themselves.
    return unavailableFeaturedTop();
  }
}

function getGalleryDataset(version: VersionKey): Promise<CharacterData> {
  const cached = galleryDatasets.get(version);
  if (cached) return cached;

  const dataset = getVersionDataset(version);
  galleryDatasets.set(version, dataset);
  void dataset.catch(() => {
    if (galleryDatasets.get(version) === dataset) {
      galleryDatasets.delete(version);
    }
  });

  return dataset;
}
