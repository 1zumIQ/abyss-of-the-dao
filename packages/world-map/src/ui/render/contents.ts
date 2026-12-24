import { FINEST_LEVEL, FRONTS, MOTION_WINDOWS, SHEETS, tilesOver, type Tile } from '../art/index';
import type { Look } from './look';

/** Width in CSS pixels from which the maps of a window and what was cut out of it are worth loading. */
export const MOVING_FROM = 170;
/** A level fades in over half a doubling, before the coarser one under it looks soft. */
export const FADE_FROM = 0.74;

/** The pictures a view needs. */
export type Contents = Readonly<{
  /** Coarse to fine and each level from the north-west on, the order in which they hand over to each other. */
  tiles: readonly Tile[];
  /** The maps of the windows, the outlines and the cut-outs, where they are large enough for anything to move in them. */
  windows: typeof MOTION_WINDOWS;
  fronts: typeof FRONTS;
  sheets: typeof SHEETS;
}>;

/** What a view shows; `still` leaves out all that is only there to move. */
export function contentsOf({ view, scale, level, width, height, ground }: Look, still: boolean): Contents {
  const finest = Math.min(FINEST_LEVEL, Math.max(0, Math.floor(level + FADE_FROM)));
  const near = <Window extends Readonly<{ at: readonly [east: number, north: number, half: number] }>>(windows: readonly Window[]) => (still ? [] : windows.filter(({ at: [east, north, half] }) => (
    half * 2 * view.scale > MOVING_FROM && Math.abs(east - view.east) < half + width / 2 / scale && Math.abs(north - view.north) < half + height / 2 / scale
  )));
  return {
    tiles: Array.from({ length: finest + 1 }, (_, each) => tilesOver(each, ground)).flat(),
    windows: near(MOTION_WINDOWS), fronts: near(FRONTS), sheets: near(SHEETS),
  };
}

export const picturesIn = ({ tiles, windows, fronts, sheets }: Contents) => [...tiles, ...windows, ...fronts, ...sheets];
