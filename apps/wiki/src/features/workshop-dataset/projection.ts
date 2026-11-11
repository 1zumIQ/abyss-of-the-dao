import 'server-only';

import type {
  WikiEntryDocument,
  WikiWorkshopLoreIndex,
} from '@daoyuan/content/wiki-dataset';
import type { LoreListGroup, WorkshopLoreEntry, WorkshopLoreSource } from '@/features/lore/lore-source';
import type { WorkshopEntry } from '@/platform/catalog';

/**
 * Serializable views of the catalog's Workshop content for its pages. The
 * Lore list comes from the catalog's index alone; an entry page reads its
 * document and its Dataset's package. The Workshop characters are the
 * gallery's own projection.
 */

/** The Lore pages' Workshop source and its entries by category. */
type WorkshopLoreList = Readonly<{
  source: WorkshopLoreSource;
  groups: readonly LoreListGroup<WorkshopLoreEntry>[];
}>;

export type WorkshopEntryView = Readonly<{
  packageId: string;
  packageTitle: string;
  document: WikiEntryDocument;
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

export function workshopEntryView({ workshopPackage, document }: WorkshopEntry): WorkshopEntryView {
  return { packageId: workshopPackage.packageId, packageTitle: workshopPackage.title, document };
}
