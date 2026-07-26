import type { LoreCategory } from '@daoyuan/catalog/lore/domain';
import { buildSearchText, matchesSearchText, searchMatchPriority } from '@daoyuan/catalog/search';

export type SearchableLoreEntry = {
  id: number;
  category: LoreCategory;
  title: string;
  keys: string[];
  rawText?: string;
  searchText?: string;
};

export type SearchableLoreGroup<TEntry extends SearchableLoreEntry> = {
  category: LoreCategory;
  count: number;
  entries: TEntry[];
};

export type LoreSearchTextEntry = {
  id: number;
  searchText: string;
};

export function hasCompleteLoreSearchIndex(
  entries: readonly Pick<SearchableLoreEntry, 'id'>[],
  searchEntries: readonly LoreSearchTextEntry[],
): boolean {
  if (entries.length !== searchEntries.length) return false;

  const entryIds = new Set(entries.map((entry) => entry.id));
  return searchEntries.every((entry) => entryIds.has(entry.id));
}

export function mergeLoreSearchText<TEntry extends SearchableLoreEntry>(
  entries: readonly TEntry[],
  searchEntries: readonly LoreSearchTextEntry[],
): TEntry[] {
  const searchTextById = new Map(
    searchEntries.map((entry) => [entry.id, entry.searchText]),
  );

  return mergeLoreSearchTextFromMap(entries, searchTextById);
}

function mergeLoreSearchTextFromMap<TEntry extends SearchableLoreEntry>(
  entries: readonly TEntry[],
  searchTextById: ReadonlyMap<number, string>,
): TEntry[] {
  return entries.map((entry) => {
    const searchText = searchTextById.get(entry.id);
    return searchText === undefined ? entry : { ...entry, searchText };
  });
}

export function mergeLoreGroupSearchText<TEntry extends SearchableLoreEntry>(
  groups: readonly SearchableLoreGroup<TEntry>[],
  searchEntries: readonly LoreSearchTextEntry[],
): Array<SearchableLoreGroup<TEntry>> {
  const searchTextById = new Map(
    searchEntries.map((entry) => [entry.id, entry.searchText]),
  );

  return groups.map((group) => ({
    ...group,
    entries: mergeLoreSearchTextFromMap(group.entries, searchTextById),
  }));
}

export function loreEntrySearchText(entry: SearchableLoreEntry): string {
  return buildSearchText([entry.category, entry.title, ...entry.keys, entry.searchText, entry.rawText]);
}

export function loreEntrySearchMatchPriority(
  entry: SearchableLoreEntry,
  normalizedQuery: string,
): number {
  return searchMatchPriority(normalizedQuery, {
    primaryText: entry.title,
    importantParts: [entry.category, ...entry.keys],
    fullText: loreEntrySearchText(entry),
  });
}

export function filterLoreEntries<TEntry extends SearchableLoreEntry>(
  entries: readonly TEntry[],
  normalizedQuery: string,
): TEntry[] {
  if (!normalizedQuery) return [...entries];

  return entries
    .map((entry, index) => ({
      entry,
      index,
      priority: loreEntrySearchMatchPriority(entry, normalizedQuery),
    }))
    .filter(({ entry }) => matchesSearchText(loreEntrySearchText(entry), normalizedQuery))
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.index - b.index;
    })
    .map(({ entry }) => entry);
}

export function filterLoreGroups<TEntry extends SearchableLoreEntry>(
  groups: readonly SearchableLoreGroup<TEntry>[],
  normalizedQuery: string,
): Array<SearchableLoreGroup<TEntry>> {
  if (!normalizedQuery) return [...groups];

  return groups
    .map((group) => {
      const entries = filterLoreEntries(group.entries, normalizedQuery);
      return {
        ...group,
        count: entries.length,
        entries,
      };
    })
    .filter((group) => group.count > 0);
}
