import 'server-only';

import type {
  CharacterNavigationEntry,
  CharacterRecord,
} from '@/modules/catalog/character/domain';
import { getCharacterRouteContext } from '@/modules/catalog/character/query';
import type { LoreIndexEntry } from '@/modules/catalog/lore/domain';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import type { VersionKey } from '@/modules/catalog/versioning';

export type CharacterDetailLoreLinkEntry = Pick<
  LoreIndexEntry,
  'id' | 'category' | 'title' | 'keys'
>;

export type CharacterDetailRouteData = {
  character: CharacterRecord;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
  version: VersionKey;
  versionsWithCharacter: VersionKey[];
  charactersForNavigation: CharacterNavigationEntry[];
  loreEntriesForLinks: CharacterDetailLoreLinkEntry[];
};

export async function getCharacterDetailRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<CharacterDetailRouteData | null> {
  const [context, loreData] = await Promise.all([
    getCharacterRouteContext(versionValue, rawName),
    getLoreIndexData(versionValue),
  ]);
  if (!context) return null;

  return {
    ...context,
    version: loreData.version,
    loreEntriesForLinks: loreData.entries.map(toLoreLinkEntry),
  };
}

function toLoreLinkEntry(entry: LoreIndexEntry): CharacterDetailLoreLinkEntry {
  return {
    id: entry.id,
    category: entry.category,
    title: entry.title,
    keys: [...entry.keys],
  };
}
