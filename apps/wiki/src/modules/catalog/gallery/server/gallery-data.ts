import 'server-only';

import { getVersionDataset } from '@/modules/catalog/character/query';
import {
  characterAffiliations,
  characterCardSummary,
  type CharacterPortraitAsset,
  type CharacterRecord,
} from '@daoyuan/catalog/character/domain';
import { buildSearchText } from '@daoyuan/catalog/search';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type {
  GalleryCharacter,
  GalleryData,
} from '@/modules/catalog/gallery/contracts';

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

export async function loadVersionGalleryData(version: VersionKey): Promise<GalleryData> {
  const dataset = await getVersionDataset(version);
  return {
    characters: dataset.characters.map(projectGalleryCharacter),
  };
}
