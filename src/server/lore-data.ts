import 'server-only';

import { CONCRETE_VERSION_KEYS, normalizeVersionKey, type VersionKey } from '../config/versions';
import { LORE_CATEGORIES, type LoreCategory, type LoreRecord } from '../domain/lore';
import {
  decodeLoreRouteSegment,
  isCanonicalLoreCategory,
  isCanonicalLoreEntrySlug,
  loreEntrySlug,
  parseLoreEntrySlug,
  type LoreCategoryRouteParams,
  type LoreEntryRouteParams,
} from '../domain/loreRoute';
import { loadDatasetIndex, loadLoreEntry, loadLoreIndex } from './dataset';

export type LoreIndexEntry = {
  id: number;
  category: LoreCategory;
  title: string;
  keys: string[];
  searchText?: string;
};

export type LoreCategoryGroup = {
  category: LoreCategory;
  count: number;
  entries: LoreIndexEntry[];
};

export type LoreIndexRouteData = {
  version: VersionKey;
  generatedAt: string;
  groups: LoreCategoryGroup[];
  entries: LoreIndexEntry[];
  characterLinks: LoreCharacterLink[];
};

export type LoreCategoryRouteData = LoreIndexRouteData & {
  category: LoreCategory;
  categoryEntries: LoreRecord[];
};

export type LoreEntryRouteData = LoreIndexRouteData & {
  category: LoreCategory;
  entry: LoreRecord;
  previousEntry: LoreIndexEntry | null;
  nextEntry: LoreIndexEntry | null;
  categoryEntries: LoreIndexEntry[];
};

export type LoreCharacterLink = {
  name: string;
  aliases: string[];
};

export async function getLoreIndexRouteData(versionValue: unknown): Promise<LoreIndexRouteData> {
  const version = requireServerVersion(versionValue);
  const loreIndex = await loadLoreIndex(version);
  const characterIndex = await loadDatasetIndex(version);
  const entries = loreIndex.entries.map((entry) => ({
    id: entry.id,
    category: entry.category,
    title: entry.title,
    keys: [...entry.keys],
    searchText: entry.searchText,
  }));

  return {
    version,
    generatedAt: loreIndex.generatedAt,
    groups: groupLoreEntries(entries),
    entries,
    characterLinks: characterIndex.characters.map((character) => ({
      name: character.name,
      aliases: [...character.aliases],
    })),
  };
}

export async function getLoreCategoryRouteData(
  versionValue: unknown,
  rawCategory: string,
): Promise<LoreCategoryRouteData | null> {
  const indexData = await getLoreIndexRouteData(versionValue);
  const category = resolveLoreCategory(rawCategory);
  if (!category || !isCanonicalLoreCategory(rawCategory, category)) return null;

  const categoryIndexEntries = indexData.entries.filter((entry) => entry.category === category);
  if (categoryIndexEntries.length === 0) return null;

  const categoryEntries = await Promise.all(
    categoryIndexEntries.map(async (entry) => {
      const file = await loadLoreEntry(indexData.version, entry.id);
      return file.entry;
    }),
  );

  return {
    ...indexData,
    category,
    categoryEntries,
  };
}

export async function getLoreEntryRouteData(
  versionValue: unknown,
  rawCategory: string,
  rawEntry: string,
): Promise<LoreEntryRouteData | null> {
  const indexData = await getLoreIndexRouteData(versionValue);
  const category = resolveLoreCategory(rawCategory);
  if (!category || !isCanonicalLoreCategory(rawCategory, category)) return null;

  const parsed = parseLoreEntrySlug(rawEntry);
  if (!parsed) return null;

  const indexEntry = indexData.entries.find((entry) => entry.id === parsed.id);
  if (!indexEntry || indexEntry.category !== category || indexEntry.title !== parsed.title) return null;

  const file = await loadLoreEntry(indexData.version, indexEntry.id);
  if (file.entry.category !== category || !isCanonicalLoreEntrySlug(rawEntry, file.entry)) return null;

  const categoryEntries = indexData.entries.filter((entry) => entry.category === category);
  const entryIndex = categoryEntries.findIndex((entry) => entry.id === file.entry.id);

  return {
    ...indexData,
    category,
    entry: file.entry,
    previousEntry: entryIndex > 0 ? categoryEntries[entryIndex - 1] : null,
    nextEntry: entryIndex >= 0 && entryIndex < categoryEntries.length - 1 ? categoryEntries[entryIndex + 1] : null,
    categoryEntries,
  };
}

export async function getAllLoreCategoryRouteParams(): Promise<LoreCategoryRouteParams[]> {
  const params: LoreCategoryRouteParams[] = [];

  for (const version of CONCRETE_VERSION_KEYS) {
    const index = await loadLoreIndex(version);
    for (const category of LORE_CATEGORIES) {
      if (index.stats.byCategory[category] > 0) {
        params.push({ version, category });
      }
    }
  }

  return params;
}

export async function getAllLoreEntryRouteParams(): Promise<LoreEntryRouteParams[]> {
  const params: LoreEntryRouteParams[] = [];

  for (const version of CONCRETE_VERSION_KEYS) {
    const index = await loadLoreIndex(version);
    for (const entry of index.entries) {
      params.push({
        version,
        category: entry.category,
        entry: loreEntrySlug(entry),
      });
    }
  }

  return params;
}

export async function getAllKnownLoreCharacterLinks(): Promise<LoreCharacterLink[]> {
  const byName = new Map<string, Set<string>>();

  for (const version of CONCRETE_VERSION_KEYS) {
    const index = await loadDatasetIndex(version);
    for (const character of index.characters) {
      const aliases = byName.get(character.name) ?? new Set<string>();
      for (const alias of character.aliases) {
        if (alias) aliases.add(alias);
      }
      byName.set(character.name, aliases);
    }
  }

  return Array.from(byName, ([name, aliases]) => ({
    name,
    aliases: Array.from(aliases),
  }));
}

function groupLoreEntries(entries: LoreIndexEntry[]): LoreCategoryGroup[] {
  return LORE_CATEGORIES
    .map((category) => {
      const categoryEntries = entries.filter((entry) => entry.category === category);
      return {
        category,
        count: categoryEntries.length,
        entries: categoryEntries,
      };
    })
    .filter((group) => group.count > 0);
}

function resolveLoreCategory(rawCategory: string): LoreCategory | null {
  const decoded = decodeLoreRouteSegment(rawCategory);
  return LORE_CATEGORIES.includes(decoded as LoreCategory) ? (decoded as LoreCategory) : null;
}

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) {
    throw new Error('Invalid version');
  }
  return version;
}
