import { FINEST_LEVEL, FRONTS, MOTION_WINDOWS, SHEETS, tilesOver, type Picture, type SeenTile } from '../art/index';
import { around, overlap, type Window } from '../art/ground';
import { clamp } from '../math';
import type { Look } from './look';
import { TARGETS } from './pipelines';

/** Width in CSS pixels from which the maps of a window and what was cut out of it are worth loading. */
export const MOVING_FROM = 170;
/** A level fades in over half a doubling, before the coarser one under it looks soft. */
export const FADE_FROM = 0.74;

/** The pictures a view needs. */
export type Contents = Readonly<{
  /** Coarse to fine and each level from the north-west on, the order in which they hand over to each other. */
  tiles: readonly SeenTile[];
  /** The maps of the windows, the outlines and the cut-outs, where they are large enough for anything to move in them. */
  windows: typeof MOTION_WINDOWS;
  fronts: typeof FRONTS;
  sheets: typeof SHEETS;
}>;

/**
 * As many pixels across as a picture is worth loading with, when it is drawn over so many. The graphics card would read a coarser
 * level of a larger one, so nothing is lost.
 */
export const widthFor = (whole: number, shown: number) => whole >> Math.max(0, Math.floor(Math.log2(whole / shown)));

/** What a view shows; `still` leaves out all that is only there to move. */
export function contentsOf({ view, scale, level, ground }: Look, still: boolean): Contents {
  const near = <Each extends Readonly<{ at: Window }>>(windows: readonly Each[]) => (still ? [] : windows.filter(({ at }) => at[2] * 2 * view.scale > MOVING_FROM && overlap(around(at), ground)));
  const fitted = <Each extends Readonly<{ at: Window; width: number }>>(windows: readonly Each[], on: 'maps' | 'fronts') => (
    near(windows).map((each) => ({ ...each, width: widthFor(each.width, each.at[2] * 2 * scale * TARGETS[on].scale) }))
  );
  return {
    tiles: tilesOver(clamp(Math.floor(level + FADE_FROM), 0, FINEST_LEVEL), ground),
    windows: fitted(MOTION_WINDOWS, 'maps'), fronts: fitted(FRONTS, 'fronts'), sheets: near(SHEETS),
  };
}

/** The pictures to load. Of a view that a flight is only `passing` they are the painting alone: what moves in it would be gone before it has come in. */
export const picturesIn = ({ tiles, windows, fronts, sheets }: Contents, passing = false): readonly Picture[] => (passing ? tiles : [...tiles, ...windows, ...fronts, ...sheets]);
