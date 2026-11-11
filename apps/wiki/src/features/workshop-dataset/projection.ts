import 'server-only';

import type { ManagedImage } from '@daoyuan/content/images';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { FilterableCharacter } from '@/shared/character/character-filters';
import type { WorkshopEntry, WorkshopPackage } from '@/platform/catalog';

/**
 * Serializable views of a Workshop Dataset for its pages. Lists come from the
 * pinned manifest; only the package gallery reads documents, for its cards.
 */

export type WorkshopPackageView = Readonly<{
  packageId: string;
  title: string;
  characterCount: number;
  loreCount: number;
}>;

/** A gallery card; its facets and extras come from the entry's summary, which the gallery filters by. */
export type WorkshopCharacterCard = FilterableCharacter & Readonly<{
  id: string;
  title: string;
  aliases: readonly string[];
  summary: string;
  portrait: ManagedImage | null;
}>;

export type WorkshopLoreListEntry = Readonly<{ id: string; title: string; aliases: readonly string[] }>;

export type WorkshopLoreCategoryView = Readonly<{
  category: string;
  entries: readonly WorkshopLoreListEntry[];
}>;

export type WorkshopEntryView = Readonly<{
  packageId: string;
  packageTitle: string;
  document: WikiEntryDocument;
}>;

export function workshopPackageView(workshopPackage: WorkshopPackage): WorkshopPackageView {
  return {
    packageId: workshopPackage.packageId,
    title: workshopPackage.title,
    characterCount: workshopPackage.characters.length,
    loreCount: workshopPackage.lore.length,
  };
}

/** The gallery's cards. The reads are issued in one tick, so the Wiki's store reads them in bulk. */
export async function loadWorkshopCharacterCards(
  workshopPackage: WorkshopPackage,
): Promise<readonly WorkshopCharacterCard[]> {
  const documents = await Promise.all(workshopPackage.characters.map(({ id }) => (
    workshopPackage.dataset.entry(id, 'character')
  )));
  return documents.flatMap((document, index) => {
    if (document === null) return [];
    const { facets = {}, extras } = workshopPackage.characters[index]!;
    return [{
      id: document.id,
      title: document.title,
      aliases: document.aliases,
      summary: document.summary,
      portrait: document.images[0] ?? null,
      facets,
      ...(extras === undefined ? {} : { extras }),
    }];
  });
}

export function workshopLoreCategoryViews(workshopPackage: WorkshopPackage): readonly WorkshopLoreCategoryView[] {
  return workshopPackage.loreCategories.map(({ category, entries }) => ({
    category,
    entries: entries.map(({ id, title, aliases }) => ({ id, title, aliases })),
  }));
}

/** Every Lore entry of the package: the closure its Lore search index holds. */
export function workshopLoreIds(workshopPackage: WorkshopPackage): readonly string[] {
  return workshopPackage.lore.map(({ id }) => id);
}

export function workshopEntryView({ workshopPackage, document }: WorkshopEntry): WorkshopEntryView {
  return { packageId: workshopPackage.packageId, packageTitle: workshopPackage.title, document };
}
