import 'server-only';

import type { LoreIndexEntry } from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { CatalogReader, CharacterRouteContext } from '@daoyuan/catalog-data/server/catalog';

type CharacterLoreLinkEntry = Pick<
  LoreIndexEntry,
  'id' | 'category' | 'title' | 'keys'
>;

export type CharacterDetailRouteData = CharacterRouteContext & {
  version: VersionKey;
  loreEntriesForLinks: CharacterLoreLinkEntry[];
};

export async function getCharacterDetailRouteData(
  catalog: CatalogReader,
  versionValue: unknown,
  rawName: string,
): Promise<CharacterDetailRouteData | null> {
  const [context, loreData] = await Promise.all([
    catalog.getCharacterRouteContext(versionValue, rawName),
    catalog.getLoreIndexData(versionValue),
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
