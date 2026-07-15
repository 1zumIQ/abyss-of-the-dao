import 'server-only';

import type { CharacterLinkEntry } from '@/modules/catalog/character/domain';
import { getAllKnownCharacterLinks } from '@/modules/catalog/character/query';
import type {
  LoreIndexEntry,
  LoreRecord,
} from '@/modules/catalog/lore/domain';
import { getLoreEntryData } from '@/modules/catalog/lore/query';
import type { VersionKey } from '@/modules/catalog/versioning';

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
  const loreData = await getLoreEntryData(versionValue, rawCategory, rawEntry);
  if (!loreData) return null;
  const characterLinks = await getAllKnownCharacterLinks();

  return {
    version: loreData.version,
    entry: loreData.entry,
    loreEntries: loreData.entries,
    characterLinks,
  };
}
