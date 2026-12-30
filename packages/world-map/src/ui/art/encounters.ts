import { ALCHEMY } from './alchemy';
import { APE } from './ape';
import { ARMY } from './army';
import { BARGAIN } from './bargain';
import { BOTTLE } from './bottle';
import { CHEST } from './chest';
import { CITY } from './city';
import { DEER } from './deer';
import { DESK } from './desk';
import { DRAGON } from './dragon';
import { DUEL } from './duel';
import { EXPLOSION } from './explosion';
import { FALLS } from './falls';
import { FEATHER } from './feather';
import { FOX } from './fox';
import { GINSENG } from './ginseng';
import { GOURD } from './gourd';
import type { Outline } from './ground';
import { HUNDRED } from './hundred';
import { KUN } from './kun';
import { LINK } from './link';
import { MONK } from './monk';
import { MOONS } from './moons';
import { RABBIT } from './rabbit';
import { SHED } from './shed';
import { SUNS } from './suns';
import { SUNSET } from './sunset';
import { TENTH } from './tenth';
import { VEINS } from './veins';
import { WEB } from './web';

/** Minimum width of a painted target in CSS pixels unless the drawing says otherwise. */
export const MEANT_FROM = 110;

/** An outline on the ground where the encounter answers. Moving figures test their last pose instead. */
export type Target = Outline & Readonly<{
  /** The line around it once a reader has woken it, if it does not go back to where it was. */
  changed?: Outline;
  /** A place whose painting wakes it. The name and the mark of that still choose the place. */
  place?: string;
  /** CSS pixels across at which even a small figure can be made out. */
  meantFrom?: number;
}>;

/** The original artwork is also read by the tools that produce the sheets. */
export const TARGETS = {
  veins: VEINS, city: CITY, monk: MONK, dragon: DRAGON, kun: KUN, deer: DEER, army: ARMY,
  alchemy: ALCHEMY, web: WEB, moons: MOONS,
  tenth: TENTH, sunset: SUNSET, fox: FOX, rabbit: RABBIT, shed: SHED,
  falls: FALLS, hundred: HUNDRED, bargain: BARGAIN, bottle: BOTTLE,
  feather: FEATHER, ape: APE, desk: DESK, chest: CHEST,
  explosion: EXPLOSION, ginseng: GINSENG, gourd: GOURD, suns: SUNS, duel: DUEL,
  // Its login covers the whole map, so it comes last.
  link: LINK,
} as const satisfies Readonly<Record<string, Target>>;
export type TargetId = keyof typeof TARGETS;
export const TARGET_IDS = Object.keys(TARGETS) as readonly TargetId[];
export const isTarget = (id: string): id is TargetId => Object.hasOwn(TARGETS, id);

/** Paint order. This is also the priority of overlapping figures within a pass. */
export const ENCOUNTER_IDS = [
  'ghosts', 'dunes', 'practice', 'woodcutter', 'caravan', 'isle', 'peaches', 'market', 'wedding',
  'peak', 'cranes', 'fishing', 'skiff', 'tails', 'ferry', 'footprints', ...TARGET_IDS,
] as const;
export type EncounterId = typeof ENCOUNTER_IDS[number];
export const isEncounter = (id: string): id is EncounterId => (ENCOUNTER_IDS as readonly string[]).includes(id);
