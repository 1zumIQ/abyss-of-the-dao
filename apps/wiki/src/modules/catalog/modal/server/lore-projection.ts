import 'server-only';

import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type {
  LoreIndexEntry,
  LoreRecord,
} from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { wikiCatalog } from '@/platform/catalog';

export type ModalLoreRouteData = {
  version: VersionKey;
  entry: LoreRecord;
  loreEntries: LoreIndexEntry[];
  characterLinks: CharacterLinkEntry[];
};

export async function getModalLoreRouteData(
  versionValue: unknown,
  rawCategory: string,
  rawEntry: string,
): Promise<ModalLoreRouteData | null> {
  const loreData = await wikiCatalog.getLoreEntryData(versionValue, rawCategory, rawEntry);
  if (!loreData) return null;
  const characterLinks = await wikiCatalog.getAllKnownCharacterLinks();

  return {
    version: loreData.version,
    entry: loreData.entry,
    loreEntries: loreData.entries,
    characterLinks,
  };
}
