import type { Land } from '../art/deer';
import { around, overlap, type Window } from '../art/ground';
import { FRONTS, MOTION_WINDOWS, SHEETS, tilesOver, type Picture } from '../art/index';
import { FINEST_LEVEL } from '../art/scroll';
import type { Sized } from '../art/pictures';
import { clamp } from '../math';
import { windowOf, type Look } from './look';
import { TARGETS } from './pipelines';

/** Width in CSS pixels from which the maps of a window and what was cut out of it are worth loading. */
export const MOVING_FROM = 170;
/** A level fades in over half a doubling, before the coarser one under it looks soft. */
export const FADE_FROM = 0.74;

/** The pictures and placements are derived together when the view changes. */
export type Contents = ReturnType<typeof contentsOf>;

/**
 * As many pixels across as a picture is worth loading with, when it is drawn over so many. The graphics card would read a coarser
 * level of a larger one, so nothing is lost.
 */
export const widthFor = (whole: number, shown: number) => whole >> Math.max(0, Math.floor(Math.log2(whole / shown)));
/** A picture on the ground as large as it is worth loading where an 亿里 has so many pixels, halved no more often than so many times. */
export const fitted = ({ width, units, ...picture }: Sized, scale: number, halves = Infinity): Picture => ({ ...picture, width: Math.max(Math.ceil(width / 2 ** halves), widthFor(width, units * scale)) });

/** The level whose tiles are the finest that a view shows. */
export const finestIn = ({ level }: Pick<Look, 'level'>) => clamp(Math.floor(level + FADE_FROM), 0, FINEST_LEVEL);

/** What a view shows of a land; `still` leaves out all that is only there to move. */
export function contentsOf(look: Look, still: boolean, land: Land) {
  const { view, ground } = look;
  const near = <Each extends Readonly<{ at: Window }>>(windows: readonly Each[]) => (still ? [] : windows.filter(({ at }) => at[2] * 2 * view.scale > MOVING_FROM && overlap(around(at), ground)));
  const shown = <Each extends Readonly<{ at: Window; width: number }>>(windows: readonly Each[], on: 'maps' | 'fronts') => near(windows).map((each) => {
    const area = windowOf(look, each.at);
    return { ...each, area, width: widthFor(each.width, area[2] * TARGETS[on].scale) };
  });
  return { tiles: tilesOver(finestIn(look), ground, land), windows: shown(MOTION_WINDOWS[land], 'maps'), fronts: shown(FRONTS[land], 'fronts'), sheets: near(SHEETS) } as const;
}

/** All that either land shows in a view, for one may take the place of the other from one moment to the next. The maps and the outlines of the changed one lie over all others that are as wide, and say that they are its own. */
export function eitherOf(untouched: Contents, changed: Contents) {
  const own = <Each extends Readonly<{ key: string }>>(before: readonly Each[], after: readonly Each[]) => {
    const known = new Set(before.map(({ key }) => key));
    return after.filter(({ key }) => !known.has(key));
  };
  const over = <Each extends Readonly<{ key: string; at: Window }>>(before: readonly Each[], after: readonly Each[]): readonly (Each & Readonly<{ changed?: true }>)[] => (
    [...before, ...own(before, after).map((each) => ({ ...each, changed: true as const }))].sort((a, b) => b.at[2] - a.at[2])
  );
  return { tiles: [...untouched.tiles, ...own(untouched.tiles, changed.tiles)], windows: over(untouched.windows, changed.windows), fronts: over(untouched.fronts, changed.fronts) } as const;
}

/** The pictures of all that, in the order in which they are to load. */
export const picturesIn = ({ tiles, windows, fronts, sheets }: Contents): readonly Picture[] => [...tiles, ...windows, ...fronts, ...sheets];
