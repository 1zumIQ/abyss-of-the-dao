import type { LoreCategory } from './lore';
import { buildSearchText, filterBySearchText } from './searchText';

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

export function loreEntrySearchText(entry: SearchableLoreEntry): string {
  return entry.searchText ?? buildSearchText([entry.category, entry.title, ...entry.keys, entry.rawText]);
}

export function filterLoreEntries<TEntry extends SearchableLoreEntry>(
  entries: readonly TEntry[],
  normalizedQuery: string,
): TEntry[] {
  return filterBySearchText(entries, normalizedQuery, loreEntrySearchText);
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
