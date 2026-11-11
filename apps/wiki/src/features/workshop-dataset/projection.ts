import 'server-only';

import type { WikiEntryKind, WikiWorkshopCharacterIndex, WikiWorkshopLoreIndex } from '@daoyuan/content/wiki-dataset';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import type { LoreListGroup, WorkshopLoreEntry, WorkshopLoreSource } from '@/features/lore/lore-source';
import type { CharacterNeighbour } from '@/features/modal/character/character-entry';
import type { WorkshopEntry } from '@/platform/catalog';
import { listNeighbours, type ListNeighbours } from '@/shared/catalog/list-neighbours';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';

/**
 * Serializable views of the catalog's Workshop content for its pages. The
 * Lore list and the neighbours a detail page steps to come from the
 * catalog's indexes alone; an entry page reads its document and its
 * Dataset's manifest. The Workshop characters are the gallery's own
 * projection.
 */

/** The Lore pages' Workshop source and its entries by category. */
type WorkshopLoreList = Readonly<{
  source: WorkshopLoreSource;
  groups: readonly LoreListGroup<WorkshopLoreEntry>[];
}>;

/**
 * The Lore list of the catalog's Lore index, by category in the order of
 * each category's first entry, an entry's aliases as its keys; empty when the
 * catalog publishes none.
 */
export function workshopLoreList(index: WikiWorkshopLoreIndex | null): WorkshopLoreList {
  if (index === null) return { source: { kind: 'workshop', packages: [] }, groups: [] };
  const categories = new Map<string, WorkshopLoreEntry[]>();
  for (const { id, packageId, title, aliases, category } of index.lore) {
    const entry = { id, packageId, category, title, keys: aliases };
    const entries = categories.get(category);
    if (entries) entries.push(entry);
    else categories.set(category, [entry]);
  }
  return {
    source: { kind: 'workshop', packages: index.packages },
    groups: [...categories].map(([category, entries]) => ({ category, count: entries.length, entries })),
  };
}

/** A Lore entry's neighbours in its category of the Workshop Lore list, as a builtin entry's are in its version's. */
export function workshopLoreNeighbours(
  { groups }: WorkshopLoreList,
  entryId: string,
): ListNeighbours<WorkshopLoreEntry> {
  const entries = groups.find((group) => group.entries.some(({ id }) => id === entryId))?.entries ?? [];
  return listNeighbours(entries, entries.findIndex(({ id }) => id === entryId));
}

/** A character's neighbours in the Workshop character index, the gallery's order. */
export function workshopCharacterNeighbours(
  index: WikiWorkshopCharacterIndex | null,
  entryId: string,
): ListNeighbours<CharacterNeighbour> {
  const characters = index?.characters ?? [];
  const { previous, next } = listNeighbours(characters, characters.findIndex(({ id }) => id === entryId));
  const neighbour = (character: (typeof characters)[number] | null) => (
    character && { name: character.title, path: workshopEntryPath('character', character.id) }
  );
  return { previous: neighbour(previous), next: neighbour(next) };
}

/** An entry with its package and the package's other entries, which its body links. */
export function workshopEntryView<Kind extends WikiEntryKind>(
  { workshopPackage, document, packageEntries }: WorkshopEntry<Kind>,
): WorkshopEntryView<Kind> {
  return {
    packageId: workshopPackage.packageId,
    packageTitle: workshopPackage.title,
    document,
    packageEntries: packageEntries.flatMap(({ id, kind, title, aliases, category }) => (
      id === document.id ? [] : [{ id, kind, title, aliases, category }]
    )),
  };
}
