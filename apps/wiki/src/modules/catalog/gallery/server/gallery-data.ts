import 'server-only';

import { getVersionDataset } from '@/modules/catalog/character/query';
import {
  characterAffiliations,
  characterCardSummary,
  type CharacterData,
  type CharacterPortraitAsset,
  type CharacterRecord,
} from '@daoyuan/catalog/character/domain';
import { buildSearchText } from '@daoyuan/catalog/search';
import {
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  gallerySearchIndexCodec,
  type GallerySearchIndexData,
  type GallerySearchIndexEntry,
} from '@/modules/catalog/client-data/domain';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from '@/modules/catalog/client-data/server';
import type {
  GalleryCharacter,
  GalleryData,
} from '@/modules/catalog/gallery/contracts';

const galleryDatasets = new Map<VersionKey, Promise<CharacterData>>();
const gallerySearchIndexResources = new Map<
  VersionKey,
  Promise<WikiCatalogProjectionResource<GallerySearchIndexData>>
>();

function projectPortraitAsset(asset: CharacterPortraitAsset): GalleryCharacter['portraitVariants'] {
  return {
    female: {
      image: asset.image,
      ...(asset.imageSize ? { imageSize: asset.imageSize } : {}),
      ...(asset.imageThumb ? { imageThumb: asset.imageThumb } : {}),
      ...(asset.imageThumbSize ? { imageThumbSize: asset.imageThumbSize } : {}),
    },
  };
}

export function projectGalleryCharacter(character: CharacterRecord): GalleryCharacter {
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
    image: character.image,
    ...(character.imageSize ? { imageSize: character.imageSize } : {}),
    ...(character.imageThumb ? { imageThumb: character.imageThumb } : {}),
    ...(character.imageThumbSize ? { imageThumbSize: character.imageThumbSize } : {}),
    ...(character.portraitVariants?.female
      ? { portraitVariants: projectPortraitAsset(character.portraitVariants.female) }
      : {}),
    cardSummary: characterCardSummary(character),
  };
}

export function projectGallerySearchIndexEntry(
  character: CharacterRecord,
): GallerySearchIndexEntry {
  return {
    id: character.id,
    searchText: buildSearchText([
      character.name,
      ...character.aliases,
      character.affiliation,
      ...characterAffiliations(character),
      character.realm,
      character.realmTier,
      character.rawText,
    ]),
  };
}

export async function loadVersionGalleryData(
  versionValue: unknown,
): Promise<GalleryData> {
  const version = requireServerVersion(versionValue);
  const [dataset, searchIndexResource] = await Promise.all([
    getGalleryDataset(version),
    getGallerySearchIndexResource(version),
  ]);

  return {
    sourceVersion: version,
    generatedAt: dataset.generatedAt,
    searchIndexRevision: searchIndexResource.revision,
    characters: dataset.characters.map(projectGalleryCharacter),
  };
}

export async function getGallerySearchIndexData(
  versionValue: unknown,
): Promise<GallerySearchIndexData> {
  return (await getGallerySearchIndexResource(versionValue)).data;
}

export async function getGallerySearchIndexResource(
  versionValue: unknown,
): Promise<WikiCatalogProjectionResource<GallerySearchIndexData>> {
  const version = requireServerVersion(versionValue);
  const cached = gallerySearchIndexResources.get(version);
  if (cached) return cached;

  const resource = getGalleryDataset(version).then((dataset) => (
    createWikiCatalogProjectionResource(gallerySearchIndexCodec, {
      sourceVersion: version,
      generatedAt: dataset.generatedAt,
      entries: dataset.characters.map(projectGallerySearchIndexEntry),
    })
  ));
  gallerySearchIndexResources.set(version, resource);
  void resource.catch(() => {
    if (gallerySearchIndexResources.get(version) === resource) {
      gallerySearchIndexResources.delete(version);
    }
  });

  return resource;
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
