import type { WikiWorkshopCharacterIndex, WikiWorkshopLoreIndex, WikiWorkshopPackage } from '@daoyuan/content/wiki-dataset';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

/** A catalog's Workshop indexes; null where it publishes no entry of the kind. */
export type WikiWorkshopIndexes = Readonly<{
  characters: WikiWorkshopCharacterIndex | null;
  lore: WikiWorkshopLoreIndex | null;
}>;

export type WikiWorkshopEntryLink = Readonly<{ id: string; title: string }>;

export type WikiWorkshopEntryGroup = WikiWorkshopPackage & Readonly<{
  /** Entries by category in order of first appearance; characters have no category, so theirs is empty. */
  sections: Readonly<Record<WikiEntryKind, ReadonlyMap<string, readonly WikiWorkshopEntryLink[]>>>;
}>;

/**
 * The entries of the given kinds by package, in index order. Packages are told
 * apart by ID, never by title, and one without such an entry is left out.
 */
export function groupWorkshopEntries(
  { characters, lore }: WikiWorkshopIndexes,
  kinds: readonly WikiEntryKind[],
): readonly WikiWorkshopEntryGroup[] {
  const groups = new Map([...characters?.packages ?? [], ...lore?.packages ?? []].map(({ packageId, title }) => [
    packageId,
    { packageId, title, sections: { character: new Map<string, WikiWorkshopEntryLink[]>(), lore: new Map<string, WikiWorkshopEntryLink[]>() } },
  ]));
  const entries = {
    character: characters?.characters.map((entry) => ({ ...entry, category: '' })) ?? [],
    lore: lore?.lore ?? [],
  };
  for (const kind of kinds) {
    for (const { packageId, id, title, category } of entries[kind]) {
      const section = groups.get(packageId)?.sections[kind];
      const listed = section?.get(category);
      if (listed) listed.push({ id, title });
      else section?.set(category, [{ id, title }]);
    }
  }
  return [...groups.values()].filter((group) => kinds.some((kind) => group.sections[kind].size > 0));
}
