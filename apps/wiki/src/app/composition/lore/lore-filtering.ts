import type { LoreCategory } from '@daoyuan/catalog/lore/domain';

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
