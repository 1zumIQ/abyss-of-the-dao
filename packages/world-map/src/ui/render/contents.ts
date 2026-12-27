import type { Land } from '../art/deer';
import { DRAGON_PICTURES, FINEST_LEVEL, FRONTS, MOTION_WINDOWS, SHEETS, tilesOver, type Picture, type SeenTile } from '../art/index';
import { around, overlap, type Window } from '../art/ground';
import { reachOf } from '../life/living';
import { clamp } from '../math';
import { touches, type Look } from './look';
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
  windows: (typeof MOTION_WINDOWS)[Land];
  fronts: (typeof FRONTS)[Land];
  sheets: typeof SHEETS;
  /** The glow in the eyes of the dragon in it, and the fires that burn once a reader stirs it, which few ever do. */
  glow: readonly Picture[]; fires: readonly Picture[];
}>;

/** The ground on which the dragon lies. */
const DRAGON = reachOf({ kind: 'asleep', wonder: 'dragon' });

/**
 * As many pixels across as a picture is worth loading with, when it is drawn over so many. The graphics card would read a coarser
 * level of a larger one, so nothing is lost.
 */
export const widthFor = (whole: number, shown: number) => whole >> Math.max(0, Math.floor(Math.log2(whole / shown)));

/** The level whose tiles are the finest that a view shows. */
export const finestIn = ({ level }: Pick<Look, 'level'>) => clamp(Math.floor(level + FADE_FROM), 0, FINEST_LEVEL);

/** What a view shows of a land; `still` leaves out all that is only there to move. */
export function contentsOf(look: Look, still: boolean, land: Land): Contents {
  const { view, scale, ground } = look;
  const near = <Each extends Readonly<{ at: Window }>>(windows: readonly Each[]) => (still ? [] : windows.filter(({ at }) => at[2] * 2 * view.scale > MOVING_FROM && overlap(around(at), ground)));
  const fitted = <Each extends Readonly<{ at: Window; width: number }>>(windows: readonly Each[], on: 'maps' | 'fronts') => (
    near(windows).map((each) => ({ ...each, width: widthFor(each.width, each.at[2] * 2 * scale * TARGETS[on].scale) }))
  );
  const lies = !still && touches(look, look.on(DRAGON.at), DRAGON.radius * scale);
  // A sheet that was halved more often than three times could not be packed.
  const burning = (...names: readonly (keyof typeof DRAGON_PICTURES)[]) => (lies ? names.map((name) => {
    const { width, units, ...picture } = DRAGON_PICTURES[name];
    return { ...picture, width: Math.max(width >> 3, widthFor(width, units * scale)) };
  }) : []);
  return {
    tiles: tilesOver(finestIn(look), ground, land),
    windows: fitted(MOTION_WINDOWS[land], 'maps'), fronts: fitted(FRONTS[land], 'fronts'), sheets: near(SHEETS),
    glow: burning('glow'), fires: burning('eye', 'embers', 'flames'),
  };
}

/** The pictures to load. Of a view that a flight is only `passing` they are the painting alone: what moves in it would be gone before it has come in. */
export const picturesIn = ({ tiles, windows, fronts, sheets, glow }: Contents, passing = false): readonly Picture[] => (passing ? tiles : [...tiles, ...windows, ...fronts, ...sheets, ...glow]);
