import 'server-only';

import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  getCharacterDetailRouteData,
  type CharacterDetailRouteData,
} from '@/modules/catalog/character-detail/server';
import { requireWikiCatalogVersion } from '@daoyuan/catalog-data/server/version';
import { wikiCatalog } from '@/platform/catalog';

type FoundModalCharacterRouteData = CharacterDetailRouteData & {
  kind: 'found';
};

type MissingModalCharacterRouteData = {
  kind: 'missing-in-version';
  version: VersionKey;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
  versionsWithCharacter: VersionKey[];
};

export type ModalCharacterRouteData =
  | FoundModalCharacterRouteData
  | MissingModalCharacterRouteData;

export async function getModalCharacterRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterRouteData | null> {
  const version = requireWikiCatalogVersion(versionValue);
  const routeData = await getCharacterDetailRouteData(version, rawName);
  if (routeData) {
    return {
      kind: 'found',
      ...routeData,
    };
  }

  const availability = await wikiCatalog.getCharacterVersionAvailability(rawName);
  if (!availability) return null;

  return {
    kind: 'missing-in-version',
    version,
    canonicalName: availability.canonicalName,
    matchedBy: availability.matchedBy,
    versionsWithCharacter: availability.versions,
  };
}

export async function getAllModalCharacterRouteParams(): Promise<Array<{
  version: VersionKey;
  name: string;
}>> {
  const names = (await wikiCatalog.getAllKnownCharacterLinks()).map((character) => character.name);
  return PUBLISHED_VERSION_KEYS.flatMap((version) => (
    names.map((name) => ({ version, name }))
  ));
}
