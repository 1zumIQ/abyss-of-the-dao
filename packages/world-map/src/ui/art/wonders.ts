import { ARMY } from './army';
import { CITY } from './city';
import { DEER } from './deer';
import { DRAGON } from './dragon';
import type { Outline } from './ground';
import { KUN } from './kun';
import { VEINS } from './veins';

/**
 * A great scene of which the lore tells nothing, or only that it happened. It is painted into its land and lives there as the places do, but it has no name and no mark, and
 * nobody lives in it: a reader finds it and wakes it, and chooses nothing by it. The line around it is where it answers.
 */
export type Wonder = Outline & Readonly<{
  /** The line around it once a reader has woken it, if it does not go back to where it was. */
  changed?: Outline;
  /** A place whose painting wakes it. The name and the mark of that still choose the place. */
  place?: string;
}>;

/** Each has a module of its own name in `art`, `life` and `render`, and its shaders and the programs that make its art are found under that as well. */
export const WONDERS = { veins: VEINS, city: CITY, dragon: DRAGON, kun: KUN, deer: DEER, army: ARMY } as const satisfies Readonly<Record<string, Wonder>>;
export type WonderId = keyof typeof WONDERS;
export const WONDER_IDS = Object.keys(WONDERS) as readonly WonderId[];
