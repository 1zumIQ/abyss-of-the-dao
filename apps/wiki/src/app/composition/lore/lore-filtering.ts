import type { LoreCategory } from '@daoyuan/catalog/lore/domain';
import {
  buildSearchText,
  matchesSearchText,
  searchMatchPriority,
} from '@daoyuan/catalog/search/substring';

export type SearchableLoreEntry = {
  id: number;
  category: LoreCategory;
  title: string;
  keys: string[];
  rawText?: string;
};

export type SearchableLoreGroup<TEntry extends SearchableLoreEntry> = {
  category: LoreCategory;
  count: number;
  entries: TEntry[];
};

export function groupRankedLoreEntries<TEntry extends SearchableLoreEntry>(
  groups: readonly SearchableLoreGroup<TEntry>[],
  rankedEntries: readonly TEntry[],
): Array<SearchableLoreGroup<TEntry>> {
  const rank = new Map(rankedEntries.map((entry, index) => [entry.id, index]));

  return groups
    .map((group) => {
      const entries = group.entries
        .filter((entry) => rank.has(entry.id))
        .sort((left, right) => rank.get(left.id)! - rank.get(right.id)!);
      return { ...group, count: entries.length, entries };
    })
    .filter((group) => group.count > 0);
}

export function loreEntrySearchText(entry: SearchableLoreEntry): string {
  return buildSearchText([entry.category, entry.title, ...entry.keys, entry.rawText]);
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
