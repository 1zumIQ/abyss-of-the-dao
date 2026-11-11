import type { LoreListEntry, LoreListGroup } from './lore-source';

export function groupRankedLoreEntries<TEntry extends LoreListEntry>(
  groups: readonly LoreListGroup<TEntry>[],
  rankedEntries: readonly TEntry[],
): Array<LoreListGroup<TEntry>> {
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
