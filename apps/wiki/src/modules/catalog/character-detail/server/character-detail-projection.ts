import 'server-only';

import type { LoreIndexEntry } from '@daoyuan/catalog/lore/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';

import {
  getCharacterRouteContext,
  type CharacterRouteContext,
} from '@/modules/catalog/character/query';
import { getLoreIndexData } from '@/modules/catalog/lore/query';

export type CharacterLoreLinkEntry = Pick<
  LoreIndexEntry,
  'id' | 'category' | 'title' | 'keys'
>;

export type CharacterDetailRouteData = CharacterRouteContext & {
  version: VersionKey;
  loreEntriesForLinks: CharacterLoreLinkEntry[];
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
    loreEntriesForLinks: loreData.entries.map((entry) => ({
      id: entry.id,
      category: entry.category,
      title: entry.title,
      keys: [...entry.keys],
    })),
  };
}
