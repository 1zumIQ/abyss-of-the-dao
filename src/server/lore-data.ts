import 'server-only';

import {
  getAllKnownCharacterLinks,
  getCharacterNavigationEntries,
} from '@/modules/catalog/character/query';
import type { CharacterLinkEntry } from '@/modules/catalog/character/domain';
import type {
  LoreCategoryData,
  LoreCategoryGroup,
  LoreEntryData,
  LoreIndexData,
  LoreIndexEntry,
} from '@/modules/catalog/lore/domain';
import {
  getLoreCategoryData,
  getLoreEntryData,
  getLoreIndexData,
} from '@/modules/catalog/lore/query';

export type LoreCharacterLink = CharacterLinkEntry;
export type { LoreCategoryGroup, LoreIndexEntry };

export type LoreIndexRouteData = LoreIndexData & {
  characterLinks: LoreCharacterLink[];
};

export type LoreCategoryRouteData = Omit<LoreCategoryData, keyof LoreIndexData> & LoreIndexRouteData;

export type LoreEntryRouteData = Omit<LoreEntryData, keyof LoreIndexData> & LoreIndexRouteData;

export async function getLoreIndexRouteData(versionValue: unknown): Promise<LoreIndexRouteData> {
  const [loreData, characterLinks] = await Promise.all([
    getLoreIndexData(versionValue),
    getVersionCharacterLinks(versionValue),
  ]);
  return { ...loreData, characterLinks };
}

export async function getLoreCategoryRouteData(
  versionValue: unknown,
  rawCategory: string,
): Promise<LoreCategoryRouteData | null> {
  const [loreData, characterLinks] = await Promise.all([
    getLoreCategoryData(versionValue, rawCategory),
    getVersionCharacterLinks(versionValue),
  ]);
  return loreData ? { ...loreData, characterLinks } : null;
}

export async function getLoreEntryRouteData(
  versionValue: unknown,
  rawCategory: string,
  rawEntry: string,
): Promise<LoreEntryRouteData | null> {
  const [loreData, characterLinks] = await Promise.all([
    getLoreEntryData(versionValue, rawCategory, rawEntry),
    getVersionCharacterLinks(versionValue),
  ]);
  return loreData ? { ...loreData, characterLinks } : null;
}

export async function getAllKnownLoreCharacterLinks(): Promise<LoreCharacterLink[]> {
  return getAllKnownCharacterLinks();
}

async function getVersionCharacterLinks(versionValue: unknown): Promise<LoreCharacterLink[]> {
  return (await getCharacterNavigationEntries(versionValue)).map(({ name, aliases }) => ({
    name,
    aliases,
  }));
}
