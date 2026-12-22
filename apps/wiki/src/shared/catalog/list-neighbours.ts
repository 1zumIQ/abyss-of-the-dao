/** The entries before and after a list's entry, which a detail page's bottom bar links. */
export type ListNeighbours<Entry> = Readonly<{ previous: Entry | null; next: Entry | null }>;

/** The neighbours of the entry at `index`; none at the list's ends or for an entry the list does not hold (-1). */
export function listNeighbours<Entry>(entries: readonly Entry[], index: number): ListNeighbours<Entry> {
  return index === -1
    ? { previous: null, next: null }
    : { previous: entries[index - 1] ?? null, next: entries[index + 1] ?? null };
}

/** A character beside the page's in its version's or the Workshop's order, as the bottom bar links it. */
export type CharacterNeighbour = Readonly<{ name: string; path: string }>;
