import type { Extent, Point } from '@daoyuan/world-map/atlas';
import type { Land } from '../art/ground';
import type { WonderId } from '../art/wonders';
import { smooth } from '../math';
import { ARMY_COURSE } from './army';
import { CITY_COURSE } from './city';
import { DEER_COURSE } from './deer';
import { DRAGON_COURSE } from './dragon';
import { KUN_COURSE } from './kun';
import { VEINS_COURSE } from './veins';

/**
 * How the camera goes with a wonder: to the ground that `view` gives for so many seconds after the press, in the first of them (`enters`), and back to where the reader was in the last ones (`leaves`).
 * Where that gives nothing for a land the camera stays with the reader.
 */
type Shot = Readonly<{
  view(since: number, aspect: number, land: Land): Readonly<{ bounds: Extent; /** A location whose name and mark would lie over it. */ behind?: string }> | undefined;
  enters: number;
  leaves: number;
}>;
/** What becomes of a wonder that a reader has woken, by the seconds since then and by how its land lay. */
export type Course = Readonly<{
  /** After how many seconds it sleeps again. Until then a press leaves it alone. */
  lasts(land: Land): number;
  shot?: Shot;
  /** How hard it shakes the ground at a spot, and how dark it makes the land around it, from 0 to 1. */
  quake?(since: number, land: Land, at: Point): number;
  dusk?(since: number, land: Land): number;
  /** Whether it leaves its land changed for good. */
  changes?: boolean;
}>;
export const COURSES: Readonly<Record<WonderId, Course>> = { veins: VEINS_COURSE, city: CITY_COURSE, dragon: DRAGON_COURSE, kun: KUN_COURSE, deer: DEER_COURSE, army: ARMY_COURSE };

/** The wonders that are awake, each with how many seconds have gone by for it since the press. */
export type WonderTimes = Readonly<Partial<Record<WonderId, number>>>;
/** The spots of the ground on which they were pressed. */
export type WonderSpots = Readonly<Partial<Record<WonderId, Point>>>;

/** What the camera shows of a wonder at a moment, how far it has gone there, and what steps aside for it. It begins and ends in the reader's own view. */
export function shotAt({ lasts, shot }: Course, since: number, land: Land, aspect: number) {
  const shown = shot?.view(since, aspect, land);
  if (!shot || !shown) return undefined;
  return { ...shown, share: smooth(since / shot.enters) * smooth((lasts(land) - since) / shot.leaves) };
}

const AT_REST: Point = [0, 0];
/** By how many CSS pixels a wonder that is awake shakes the ground at a spot, to the east and to the north: too fast for anybody to see an order in it. It goes by the time of the wonder, and stands still with that. */
export function joltOf({ quake }: Course, since: number | undefined, land: Land, at: Point): Point {
  const hard = since === undefined ? 0 : quake?.(since, land, at) ?? 0;
  if (since === undefined || hard < 0.01) return AT_REST;
  const jolt = (fast: number, ahead: number) => Math.sin(since * fast + ahead) + 0.6 * Math.sin(since * fast * 1.73 + 2 * ahead);
  return [1.6 * hard * jolt(71, 1), 2.2 * hard * jolt(83, 4)];
}
