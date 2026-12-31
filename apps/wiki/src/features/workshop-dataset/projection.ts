import 'server-only';

import { characterPath } from '@daoyuan/content/character/routes';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import type {
  WikiWorkshopCharacterIndex,
  WikiWorkshopCharacterSummary,
  WikiWorkshopLoreIndex,
} from '@daoyuan/content/wiki-dataset';
import { builtinWikiEntryNumber, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath, type WikiCitedEntryLink } from '@daoyuan/content/wiki-dataset/routes';
import type { WorkshopLoreEntry, WorkshopLoreList } from '@/features/lore/lore-source';
import type { WorkshopCitedEntry, WorkshopEntry } from '@/platform/catalog';
import { listNeighbours, type CharacterNeighbour, type ListNeighbours } from '@/shared/catalog/list-neighbours';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';

/**
 * Serializable views of the catalog's Workshop content for its pages. The
 * Lore list and the neighbours a detail page steps to come from the
 * catalog's indexes alone; an entry page reads its document and its
 * Dataset's manifest. The Workshop characters are the gallery's own
 * projection.
 */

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
  return workshopCharacterNeighboursAt(characters, characters.findIndex(({ id }) => id === entryId));
}

/** A refresh already knows each character's position as it walks the index. */
export function workshopCharacterNeighboursAt(
  characters: readonly WikiWorkshopCharacterSummary[],
  position: number,
): ListNeighbours<CharacterNeighbour> {
  const { previous, next } = listNeighbours(characters, position);
  const neighbour = (character: WikiWorkshopCharacterSummary | null) => (
    character && { name: character.title, path: workshopEntryPath('character', character.id) }
  );
  return { previous: neighbour(previous), next: neighbour(next) };
}

/**
 * A cited entry as a link to its own page: a Workshop entry's detail route,
 * or a builtin entry's route in the game version its Dataset describes. None
 * for a builtin Dataset of a version this deployment does not publish: a
 * Dataset can be produced and cited before its version is.
 */
function citationLink({ presentation, summary }: WorkshopCitedEntry): WikiCitedEntryLink | null {
  if (presentation.kind === 'workshop') {
    return { title: summary.title, path: workshopEntryPath(summary.kind, summary.id) };
  }
  const version = normalizeVersionKey(presentation.version);
  const number = builtinWikiEntryNumber(summary.id);
  if (version === undefined || number === null) return null;
  if (summary.kind === 'character') return { title: summary.title, version, path: characterPath(version, summary.title) };
  const category = LORE_CATEGORIES.find((candidate) => candidate === summary.category);
  return category === undefined ? null : {
    title: summary.title,
    version,
    path: loreEntryPath(version, { id: number, category, title: summary.title }),
  };
}

/** An entry with its package, the package's other entries, which its body links, and the entries it cites. */
export function workshopEntryView<Kind extends WikiEntryKind>(
  { workshopPackage, document, packageEntries, citedEntries, releases }: WorkshopEntry<Kind>,
): WorkshopEntryView<Kind> {
  const citations = citedEntries.flatMap((cited) => citationLink(cited) ?? []);
  return {
    packageId: workshopPackage.packageId,
    packageTitle: workshopPackage.title,
    ...(workshopPackage.cover === undefined ? {} : { packageCover: workshopPackage.cover }),
    document,
    packageEntries: packageEntries.flatMap(({ id, kind, title, aliases, category }) => (
      id === document.id ? [] : [{ id, kind, title, aliases, category }]
    )),
    ...(citations.length === 0 ? {} : { citations }),
    releases,
  };
}
