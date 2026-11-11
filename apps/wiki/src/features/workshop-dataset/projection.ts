import 'server-only';

import type { ManagedImage } from '@daoyuan/content/images';
import type {
  WikiEntryDocument,
  WikiWorkshopCharacterIndex,
  WikiWorkshopLoreIndex,
} from '@daoyuan/content/wiki-dataset';
import type { FilterableCharacter } from '@/shared/character/character-filters';
import type { WorkshopEntry } from '@/platform/catalog';

/**
 * Serializable views of the catalog's Workshop content for its pages. The
 * lists come from the catalog's indexes alone; an entry page reads its
 * document and its Dataset's package.
 */

/** A package as a list names it and filters by it. */
export type WorkshopPackageView = Readonly<{ packageId: string; title: string }>;

/** A gallery card; its facets and extras are what the gallery filters by. */
export type WorkshopCharacterCard = FilterableCharacter & Readonly<{
  id: string;
  packageId: string;
  title: string;
  portrait: ManagedImage | null;
}>;

export type WorkshopCharacterList = Readonly<{
  packages: readonly WorkshopPackageView[];
  characters: readonly WorkshopCharacterCard[];
}>;

export type WorkshopLoreListEntry = Readonly<{ id: string; packageId: string; title: string; category: string }>;

export type WorkshopLoreList = Readonly<{
  packages: readonly WorkshopPackageView[];
  lore: readonly WorkshopLoreListEntry[];
}>;

export type WorkshopEntryView = Readonly<{
  packageId: string;
  packageTitle: string;
  document: WikiEntryDocument;
}>;

const NO_PACKAGES: readonly WorkshopPackageView[] = [];

/** The gallery of the catalog's character index; empty when the catalog publishes none. */
export function workshopCharacterList(index: WikiWorkshopCharacterIndex | null): WorkshopCharacterList {
  if (index === null) return { packages: NO_PACKAGES, characters: [] };
  return {
    packages: index.packages,
    characters: index.characters.map(({ id, packageId, title, image, facets = {}, extras }) => ({
      id,
      packageId,
      title,
      portrait: image ?? null,
      facets,
      ...(extras === undefined ? {} : { extras }),
    })),
  };
}

/** The Lore list of the catalog's Lore index; empty when the catalog publishes none. */
export function workshopLoreList(index: WikiWorkshopLoreIndex | null): WorkshopLoreList {
  return index ?? { packages: NO_PACKAGES, lore: [] };
}

export function workshopEntryView({ workshopPackage, document }: WorkshopEntry): WorkshopEntryView {
  return { packageId: workshopPackage.packageId, packageTitle: workshopPackage.title, document };
}
