import 'server-only';

import type { VersionKey } from '@daoyuan/content/versioning';
import { getCharacterDetailRouteData, type CharacterDetailRouteData } from '@/shared/catalog/character-detail-projection';
import type { CatalogReader } from '@/shared/catalog/reader';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';

type FoundModalCharacterRouteData = CharacterDetailRouteData & {
  kind: 'found';
};

type MissingModalCharacterRouteData = {
  kind: 'missing-in-version';
  version: VersionKey;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
  versionsWithCharacter: VersionKey[];
  aliases: readonly string[];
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
    aliases: availability.aliases,
  };
}
