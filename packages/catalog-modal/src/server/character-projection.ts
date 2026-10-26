import 'server-only';

import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  getCharacterDetailRouteData,
  type CharacterDetailRouteData,
} from '@daoyuan/catalog-modal/character-detail/server';
import type { CatalogReader } from '@daoyuan/catalog-data/server/catalog';
import { requireWikiCatalogVersion } from '@daoyuan/catalog-data/server/version';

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
  catalog: CatalogReader,
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterRouteData | null> {
  const version = requireWikiCatalogVersion(versionValue);
  const routeData = await getCharacterDetailRouteData(catalog, version, rawName);
  if (routeData) {
    return {
      kind: 'found',
      ...routeData,
    };
  }

  const availability = await catalog.getCharacterVersionAvailability(rawName);
  if (!availability) return null;

  return {
    kind: 'missing-in-version',
    version,
    canonicalName: availability.canonicalName,
    matchedBy: availability.matchedBy,
    versionsWithCharacter: availability.versions,
  };
}

export async function getAllModalCharacterRouteParams(catalog: CatalogReader): Promise<Array<{
  version: VersionKey;
  name: string;
}>> {
  const names = (await catalog.getAllKnownCharacterLinks()).map((character) => character.name);
  return PUBLISHED_VERSION_KEYS.flatMap((version) => (
    names.map((name) => ({ version, name }))
  ));
}
