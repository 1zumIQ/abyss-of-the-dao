import 'server-only';

import type {
  CharacterNavigationEntry,
  CharacterRecord,
} from '@/modules/catalog/character/domain';
import {
  getAllKnownCharacterLinks,
  getCharacterRouteContext,
  getCharacterVersionAvailability,
} from '@/modules/catalog/character/query';
import type { LoreIndexEntry } from '@/modules/catalog/lore/domain';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  type VersionKey,
} from '@/modules/catalog/versioning';

export type ModalCharacterLoreLinkEntry = Pick<
  LoreIndexEntry,
  'id' | 'category' | 'title' | 'keys'
>;

export type FoundModalCharacterRouteData = {
  kind: 'found';
  character: CharacterRecord;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
  version: VersionKey;
  versionsWithCharacter: VersionKey[];
  charactersForNavigation: CharacterNavigationEntry[];
  loreEntriesForLinks: ModalCharacterLoreLinkEntry[];
};

export type MissingModalCharacterRouteData = {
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
  const version = normalizeVersionKey(versionValue);
  if (!version) throw new Error('Invalid version');

  const [context, loreData] = await Promise.all([
    getCharacterRouteContext(version, rawName),
    getLoreIndexData(version),
  ]);
  if (context) {
    return {
      kind: 'found',
      ...context,
      version: loreData.version,
      loreEntriesForLinks: loreData.entries.map(toLoreLinkEntry),
    };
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

function toLoreLinkEntry(entry: LoreIndexEntry): ModalCharacterLoreLinkEntry {
  return {
    id: entry.id,
    category: entry.category,
    title: entry.title,
    keys: [...entry.keys],
  };
}
