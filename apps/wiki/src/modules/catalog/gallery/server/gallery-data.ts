import 'server-only';

import { getVersionDataset } from '@/modules/catalog/character/query';
import {
  characterCardSummary,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  type CharacterData,
  type CharacterRecord,
} from '@daoyuan/catalog/character/domain';
import {
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import type {
  GalleryCharacter,
  GalleryData,
} from '@/modules/catalog/gallery/contracts';
import { toWikiPortraitSource } from '@/modules/catalog/character/contracts';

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
  const version = requireServerVersion(versionValue);
  const dataset = await getGalleryDataset(version);

  return {
    sourceVersion: version,
    generatedAt: dataset.generatedAt,
    characters: dataset.characters.map(projectGalleryCharacter),
  };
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

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}
