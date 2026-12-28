import type { Extent, Point } from '@daoyuan/world-map/atlas';
import type { Picture } from '../art/index';
import type { Laid } from './cutouts';
import type { Frame } from './look';
import type { Draw } from './recorder';

/** A hand on the picture: where it is on the stage in CSS pixels and on the ground, at how many of them per 亿里, how many pixels of the canvas make one, and whether it is a finger that drags. */
export type Hand = Readonly<{ at: Point; spot: Point; scale: number; ratio: number; held: boolean; clock: number }>;
/** A step of a drag, the first or a later one, in CSS pixels, and the ground that shows after it. */
export type Drag = Readonly<{ first: boolean; by: Point; ground: Extent; scale: number; ratio: number; clock: number }>;

/**
 * A small scene that goes on by itself where a reader comes close. Nobody has to wake it, and it neither takes the camera nor stands for a place.
 * What a hand has done to it is its own to remember. All that it answers goes by what was painted last.
 */
export type Encounter = Readonly<{
  /** Looks ahead at a frame before anything of it is painted, and gives the pictures that it takes. Hears of every frame. */
  needs?(frame: Frame): readonly Picture[];
  /** What moves with the cutouts of the painting. */
  lay?(frame: Frame): Laid | undefined;
  paint?(draw: Draw, frame: Frame, laid: readonly Laid[]): void;
  /** What of it lies at a spot, give or take so many 亿里. Without a `tap` it keeps a press from the ground beneath it, but offers nothing. */
  under?(spot: Point, room: number): Readonly<{ tap?(clock: number): void }> | undefined;
  /** A hand comes close, whether it presses or not. Tells whether that startled anybody. */
  approach?(spot: Point, clock: number): boolean;
  /** A hand moves over the map, or is lifted off it. */
  brush?(hand: Hand): void;
  lift?(): void;
  drag?(drag: Drag): void;
}>;
