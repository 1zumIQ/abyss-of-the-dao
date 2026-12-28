import { ALCHEMY } from './alchemy';
import { APE } from './ape';
import { ARMY } from './army';
import { BARGAIN } from './bargain';
import { BOTTLE } from './bottle';
import { CITY } from './city';
import { DEER } from './deer';
import { DESK } from './desk';
import { DRAGON } from './dragon';
import { FALLS } from './falls';
import { FEATHER } from './feather';
import { FOX } from './fox';
import type { Outline } from './ground';
import { HUNDRED } from './hundred';
import { KUN } from './kun';
import { MONK } from './monk';
import { MOONS } from './moons';
import { RABBIT } from './rabbit';
import { SHED } from './shed';
import { SUNSET } from './sunset';
import { TENTH } from './tenth';
import { VEINS } from './veins';
import { WEB } from './web';

/**
 * A great scene of which the lore tells nothing, or only that it happened. It is painted into its land and lives there as the places do, but it has no name and no mark, and
 * nobody lives in it: a reader finds it and wakes it, and chooses nothing by it. The line around it is where it answers.
 */
export type Wonder = Outline & Readonly<{
  /** The line around it once a reader has woken it, if it does not go back to where it was. */
  changed?: Outline;
  /** A place whose painting wakes it. The name and the mark of that still choose the place. */
  place?: string;
  /** CSS pixels across at which even a small figure can be made out. */
  meantFrom?: number;
}>;

/** Each has a module of its own name in `art`, `life` and `render`, and its shaders and the programs that make its art are found under that as well. */
export const WONDERS = {
  veins: VEINS, city: CITY, monk: MONK, dragon: DRAGON, kun: KUN, deer: DEER, army: ARMY,
  alchemy: ALCHEMY, web: WEB, moons: MOONS,
  tenth: TENTH, sunset: SUNSET, fox: FOX, rabbit: RABBIT, shed: SHED,
  falls: FALLS, hundred: HUNDRED, bargain: BARGAIN, bottle: BOTTLE,
  feather: FEATHER, ape: APE, desk: DESK,
} as const satisfies Readonly<Record<string, Wonder>>;
export type WonderId = keyof typeof WONDERS;
export const WONDER_IDS = Object.keys(WONDERS) as readonly WonderId[];
