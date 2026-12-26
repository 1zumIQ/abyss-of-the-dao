import { DRAGON_PICTURES, FINEST_LEVEL, FRONTS, KUN_PICTURES, KUN_REELS, MOTION_WINDOWS, SHEETS, tilesOver, type Picture, type SeenTile } from '../art/index';
import { around, overlap, type Window } from '../art/ground';
import { WATERS, WONDERS } from '../art/wonders';
import { SUBMERGED, watersAt } from '../life/kun';
import { reachOf } from '../life/living';
import { clamp } from '../math';
import type { Wanted } from './films';
import { touches, type Look, type Moment, type Size } from './look';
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
  deep: Picture | undefined;
  /** The glow in the eyes of the dragon in it, and the fires that burn once a reader stirs it, which few ever do. */
  glow: readonly Picture[]; fires: readonly Picture[];
}>;

/** The ground on which the dragon lies. */
const DRAGON = reachOf({ kind: 'dragon' });

/**
 * As many pixels across as a picture is worth loading with, when it is drawn over so many. The graphics card would read a coarser
 * level of a larger one, so nothing is lost.
 */
export const widthFor = (whole: number, shown: number) => whole >> Math.max(0, Math.floor(Math.log2(whole / shown)));

/** What a view shows; `still` leaves out all that is only there to move. */
export function contentsOf(look: Look, still: boolean): Contents {
  const { view, scale, level, ground } = look;
  const near = <Each extends Readonly<{ at: Window }>>(windows: readonly Each[]) => (still ? [] : windows.filter(({ at }) => at[2] * 2 * view.scale > MOVING_FROM && overlap(around(at), ground)));
  const fitted = <Each extends Readonly<{ at: Window; width: number }>>(windows: readonly Each[], on: 'maps' | 'fronts') => (
    near(windows).map((each) => ({ ...each, width: widthFor(each.width, each.at[2] * 2 * scale * TARGETS[on].scale) }))
  );
  const sea = WONDERS.kun.body;
  const lies = !still && touches(look, look.on(DRAGON.at), DRAGON.radius * scale);
  // A sheet that was halved more often than three times could not be packed.
  const burning = (...names: readonly (keyof typeof DRAGON_PICTURES)[]) => (lies ? names.map((name) => {
    const { width, units, ...picture } = DRAGON_PICTURES[name];
    return { ...picture, width: Math.max(width >> 3, widthFor(width, units * scale)) };
  }) : []);
  return {
    tiles: tilesOver(clamp(Math.floor(level + FADE_FROM), 0, FINEST_LEVEL), ground),
    windows: fitted(MOTION_WINDOWS, 'maps'), fronts: fitted(FRONTS, 'fronts'), sheets: near(SHEETS),
    deep: overlap(ground, sea) ? { ...KUN_PICTURES.deep, width: widthFor(KUN_PICTURES.deep.width, (sea[2] - sea[0]) * scale) } : undefined,
    glow: burning('glow'), fires: burning('eye', 'embers', 'flames'),
  };
}

/** Pixels across the two layers of a film, and across the ground that the camera of the leap shows of it where it is nearest, in 亿里. */
const [FILM_WIDTH, NEAREST] = [3584, 1980];
/** What the leap of the Kun needs: its skin until it has dived, and the films of its water. As soon as a reader points at it the skin and the first film are asked for, so that they are there when the leap begins. */
export function kunIn({ pointed, awake: { kun: since } }: Pick<Moment, 'pointed' | 'awake'>, { width, height, ratio }: Size) {
  if (since === undefined && pointed !== 'kun') return;
  const time = since ?? 0;
  // On a very fine screen half as many pixels look as good.
  const scale = Math.min(width, height) / NEAREST / Math.max(1, ratio / 2);
  const films = watersAt(time).slice(0, since === undefined ? 1 : undefined).map(({ water, frame }): Wanted => {
    const [west, , east] = WATERS[water].area;
    return { key: water, reels: KUN_REELS[water], width: Math.min(FILM_WIDTH, 4 * Math.ceil((east - west) * scale / 2)), frame };
  });
  return { films, skin: time < SUBMERGED ? KUN_PICTURES.body : undefined };
}

/** The pictures to load. Of a view that a flight is only `passing` they are the painting alone: what moves in it would be gone before it has come in. */
export const picturesIn = ({ tiles, windows, fronts, sheets, deep, glow }: Contents, passing = false): readonly Picture[] => (passing ? tiles : [...tiles, ...(deep ? [deep] : []), ...windows, ...fronts, ...sheets, ...glow]);
