import 'server-only';

import type {
  CharacterNavigationEntry,
  CharacterRecord,
} from '@/modules/catalog/character/domain';
import {
  getAllKnownCharacterLinks,
  getCharacterNavigationEntries,
  getCharacterVersionAvailability,
  resolveCharacterRouteName,
} from '@/modules/catalog/character/query';
import type { LoreCategory } from '@/modules/catalog/lore/domain';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  type VersionKey,
} from '@/modules/catalog/versioning';

export type CharacterDetailRouteData = {
  character: CharacterRecord;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
  version: VersionKey;
  versionsWithCharacter: VersionKey[];
  charactersForNavigation: CharacterNavigationEntry[];
  loreEntriesForLinks: CharacterModalLoreLinkEntry[];
};

export type ModalCharacterRouteData =
  | ({ kind: 'found' } & CharacterDetailRouteData)
  | {
    kind: 'missing-in-version';
    version: VersionKey;
    canonicalName: string;
    matchedBy: 'name' | 'alias';
    versionsWithCharacter: VersionKey[];
  };

export type CharacterModalLoreLinkEntry = {
  id: number;
  category: LoreCategory;
  title: string;
  keys: string[];
};

export async function getCharacterDetailRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<CharacterDetailRouteData | null> {
  const resolution = await resolveCharacterRouteName(versionValue, rawName);
  if (!resolution) return null;

  const [availability, charactersForNavigation, loreData] = await Promise.all([
    getCharacterVersionAvailability(resolution.canonicalName),
    getCharacterNavigationEntries(versionValue),
    getLoreIndexData(versionValue),
  ]);
  if (!availability) return null;

  return {
    ...resolution,
    version: loreData.version,
    versionsWithCharacter: availability.versions,
    charactersForNavigation,
    loreEntriesForLinks: loreData.entries.map((entry) => ({
      id: entry.id,
      category: entry.category,
      title: entry.title,
      keys: [...entry.keys],
    })),
  };
}

export async function getModalCharacterRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterRouteData | null> {
  const version = normalizeVersionKey(versionValue);
  if (!version) throw new Error('Invalid version');

  const detailRouteData = await getCharacterDetailRouteData(version, rawName);
  if (detailRouteData) {
    return { kind: 'found', ...detailRouteData };
  }

  const availability = await getCharacterVersionAvailability(rawName);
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
  const names = (await getAllKnownCharacterLinks()).map((character) => character.name);
  return PUBLISHED_VERSION_KEYS.flatMap((version) => (
    names.map((name) => ({ version, name }))
  ));
}
