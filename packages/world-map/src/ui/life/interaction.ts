import type { Extent, Point } from '@daoyuan/world-map/atlas';

/** A hand on the picture. A stroke that can start an action also knows where it came from and which spots are free of labels. */
export type Hand = Readonly<{
  at: Point; spot: Point; scale: number; ratio: number; held: boolean; clock: number;
  stroke?: Readonly<{ from?: Point; clear(spot: Point): boolean }>;
}>;
/** A step of a drag, the first or a later one, in CSS pixels, and the ground that shows after it. */
export type Drag = Readonly<{ first: boolean; by: Point; ground: Extent; scale: number; ratio: number; clock: number }>;
export type Touch = Readonly<{ spot: Point; part: number }>;
/** A tap, or a hand that has rested on something for long enough and has `held` it since. */
export type Press = Pick<Touch, 'part'> & Readonly<{ clock: number; now: number; since?: number; held?: boolean }>;
