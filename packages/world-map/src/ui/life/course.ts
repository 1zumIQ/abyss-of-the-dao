import type { Extent, Point } from '@daoyuan/world-map/atlas';
import type { EncounterId } from '../art/encounters';
import type { Land } from '../art/ground';
import { smooth } from '../math';

/**
 * How the camera goes with a wonder: to the ground that `view` gives for so many seconds after the press. It is for what spreads over a land, which a reader would otherwise see only a part of, and for what
 * tells its story in a painting of its own that nobody can make out from the map. **Any other small scene has none.** It lives by its place and its mood, and up close one would see how it is made.
 * However a shot is framed, the camera comes no closer than the paint allows (`closestAt` in `art/index.ts`).
 */
export type Shot = Readonly<{
  view(since: number, aspect: number): Readonly<{ bounds: Extent; /** A location whose name and mark would lie over it. */ behind?: string }>;
  /** The seconds after the press at which it sets out, is there, turns back, and is where the reader was. */
  times: readonly [out: number, there: number, turns: number, home: number];
  /** Whether the camera goes each time, because nothing could be seen without it, and not only the first time. */
  always?: boolean;
  /** How many pixels an 亿里 has in the painting of its own that fills the view. Without one the camera comes as close as a reader. */
  paint?: number;
}>;
/** Whether the shared clock can advance, must wait for a resource, or has lost it. */
export type Pace = 'goes' | 'waits' | 'ends';

/** What becomes of a wonder that a reader has woken, by the seconds since then and by how its land lay. */
export type Course = Readonly<{
  /** After how many seconds it ordinarily sleeps again. The lake and the rabbit also depend on the reader's gestures. */
  lasts(land: Land): number;
  shot?: Shot;
  /** How hard it shakes the ground at a spot, and how dark it makes the land around it, from 0 to 1. */
  quake?(since: number, land: Land, at: Point): number;
  dusk?(since: number, land: Land): number;
  /**
   * From this second on it covers all of the map. Unseen, the camera then goes to the view with which the map opens, and stays there, whatever shot it was on. Such a course takes the whole screen, for which its time
   * waits, and until it is over the map takes no input.
   */
  covers?: number;
  /** Stop the clock here until another tap advances the action. */
  pauseAt?(): number;
  /** Once the reader takes back the camera some actions stop out of sight. */
  visible?(ground: Extent, scale: number): boolean;
  /** A gesture can change the remaining duration. */
  update?(since: number, pointed: boolean): void;
  /** Whether a playback that has run to its end is a discovery. Without this every one is. */
  discovered?(): boolean;
  /** Also called when a pending start is cancelled or its pictures fail. */
  end?(since: number, completed: boolean): void;
}>;
/** Active courses, each with how many seconds have gone by for it since the press. */
export type CourseTimes = Partial<Record<EncounterId, number>>;
/** The spots of the ground on which they were pressed. */
export type PressSpots = Readonly<Partial<Record<EncounterId, Point>>>;

/** Only the first playback on this map borrows the camera, unless the scene needs its own painting. */
export function shotFor({ shot }: Course, woken: boolean): Shot | undefined {
  return shot?.always || !woken ? shot : undefined;
}

/** What the camera shows of a wonder at a moment, how far it has gone there, and what steps aside for it. It begins and ends in the reader's own view. */
export function shotAt({ view, times: [out, there, turns, home] }: Shot, since: number, aspect: number) {
  return { ...view(since, aspect), share: smooth((since - out) / (there - out)) * smooth((home - since) / (home - turns)) };
}

export const AT_REST: Point = [0, 0];
/** By how many CSS pixels a wonder that is awake shakes the ground at a spot, to the east and to the north: too fast for anybody to see an order in it. It goes by the time of the wonder, and stands still with that. */
export function joltOf({ quake }: Course, since: number, land: Land, at: Point): Point {
  const hard = quake?.(since, land, at) ?? 0;
  if (hard < 0.01) return AT_REST;
  const jolt = (fast: number, ahead: number) => Math.sin(since * fast + ahead) + 0.6 * Math.sin(since * fast * 1.73 + 2 * ahead);
  return [1.6 * hard * jolt(71, 1), 2.2 * hard * jolt(83, 4)];
}
