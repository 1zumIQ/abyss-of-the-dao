import type { Extent } from '@daoyuan/world-map/atlas';
import { CITY_PICTURES, DRAGON_PICTURES, FINEST_LEVEL, FRONTS, KUN_PICTURES, KUN_REELS, MOTION_WINDOWS, SHEETS, tilesOver, VEIN_PICTURES, type Picture } from '../art/index';
import { around, overlap, type Window } from '../art/ground';
import { VEIN_PASSES, WATERS, WONDERS } from '../art/wonders';
import { CITY_TIME } from '../life/city';
import { SUBMERGED, watersAt } from '../life/kun';
import { reachOf } from '../life/living';
import { VEIN_TIME } from '../life/veins';
import { clamp } from '../math';
import type { Wanted } from './films';
import { areaOf, touches, windowOf, type Look, type Moment, type Size } from './look';
import { TARGETS } from './pipelines';

/** Width in CSS pixels from which the maps of a window and what was cut out of it are worth loading. */
export const MOVING_FROM = 170;
/** A level fades in over half a doubling, before the coarser one under it looks soft. */
export const FADE_FROM = 0.74;

/** The pictures and placements are derived together when the view changes. */
export type Contents = ReturnType<typeof contentsOf>;

/** The ground on which the dragon lies. */
const DRAGON = reachOf({ kind: 'dragon' });
// The camera crosses several zoom levels. Decode the two animation sheets once for the entire shot.
const RIDGES = [VEIN_PICTURES.light, VEIN_PICTURES.stone] as const;

/**
 * As many pixels across as a picture is worth loading with, when it is drawn over so many. The graphics card would read a coarser
 * level of a larger one, so nothing is lost.
 */
export const widthFor = (whole: number, shown: number) => whole >> Math.max(0, Math.floor(Math.log2(whole / shown)));

/** What a view shows; `still` leaves out all that is only there to move. */
export function contentsOf(look: Look, still: boolean) {
  const { view, scale, level, ground } = look;
  const near = <Each extends Readonly<{ at: Window }>>(windows: readonly Each[]) => (still ? [] : windows.filter(({ at }) => at[2] * 2 * view.scale > MOVING_FROM && overlap(around(at), ground)));
  const fitted = <Each extends Readonly<{ at: Window; width: number }>>(windows: readonly Each[], on: 'maps' | 'fronts') => near(windows).map((each) => {
    const area = windowOf(look, each.at);
    return { ...each, area, width: widthFor(each.width, area[2] * TARGETS[on].scale) };
  });
  const inset = (picture: Picture & { width: number }, body: Extent) => overlap(ground, body)
    ? { ...picture, width: widthFor(picture.width, (body[2] - body[0]) * scale) } : undefined;
  const lies = !still && touches(look, look.on(DRAGON.at), DRAGON.radius * scale);
  // A sheet that was halved more often than three times could not be packed.
  const burning = (...names: readonly (keyof typeof DRAGON_PICTURES)[]) => (lies ? names.map((name) => {
    const { width, units, ...picture } = DRAGON_PICTURES[name];
    return { ...picture, width: Math.max(width >> 3, widthFor(width, units * scale)) };
  }) : []);
  const tiles = tilesOver(clamp(Math.floor(level + FADE_FROM), 0, FINEST_LEVEL), ground);
  const windows = fitted(MOTION_WINDOWS, 'maps');
  const fronts = fitted(FRONTS, 'fronts');
  const sheets = near(SHEETS);
  const deep = inset(KUN_PICTURES.deep, WONDERS.kun.body);
  const ruins = inset(CITY_PICTURES.ruins, WONDERS.city.body);
  const ridges = WONDERS.veins.body;
  const veins = !still && (ridges[2] - ridges[0]) * view.scale > MOVING_FROM && overlap(ground, ridges)
    ? { area: areaOf(look, ridges), wanted: RIDGES } : undefined;
  const veinPasses = veins ? VEIN_PASSES.flatMap((pass, row) => overlap(ground, pass) ? [{ row, area: areaOf(look, pass) }] : []) : [];
  const glow = burning('glow');
  const wanted: Picture[] = [...tiles];
  if (deep) wanted.push(deep);
  if (ruins) wanted.push(ruins);
  if (veinPasses.length) wanted.push(VEIN_PICTURES.hint);
  wanted.push(...windows, ...fronts, ...sheets, ...glow);
  return { tiles, windows, fronts, sheets, ruins, veins, veinPasses, wanted, fires: burning('eye', 'embers', 'flames') } as const;
}

/** The last stretch of the return flight needs only the original painting. */
export function veinsIn({ veins }: Contents, since: number | undefined) {
  if (since !== undefined && since < VEIN_TIME.clear) return veins;
}

const SHADOWS = [CITY_PICTURES.time] as const;
const REBUILD = [...SHADOWS, CITY_PICTURES.city] as const;
const AFTERGLOW = [] as const;

/** Hover needs the shadow map alone. The departing sand still samples the city. The final light needs neither sheet. */
export function cityIn(since: number | undefined, wind: number) {
  if (since === undefined) return wind > 0 ? SHADOWS : undefined;
  if (since < CITY_TIME.clear) return REBUILD;
  if (since < CITY_TIME.daylight) return AFTERGLOW;
}

/** Pixels across a film, and across the ground that the camera of the leap shows of it where it is nearest, in 亿里. */
const [FILM_WIDTH, NEAREST] = [2080, 1980];
/** What the leap of the Kun needs: its skin until it has dived, and the films of its water. As soon as a reader points at it the skin and the first film are asked for, so that they are there when the leap begins. */
export function kunIn({ pointed, awake: { kun: since } }: Pick<Moment, 'pointed' | 'awake'>, { width, height, ratio }: Size) {
  if (since === undefined && pointed !== 'kun') return;
  const time = since ?? 0;
  // On a very fine screen half as many pixels look as good.
  const scale = Math.min(width, height) / NEAREST / Math.max(1, ratio / 2);
  const films = watersAt(time).slice(0, since === undefined ? 1 : undefined).map(({ water, frame }): Wanted => {
    const [west, , east] = WATERS[water].area;
    return { key: water, reels: KUN_REELS[water], width: Math.min(FILM_WIDTH, 2 * Math.ceil((east - west) * scale / 2)), frame };
  });
  return { films, skin: time < SUBMERGED ? KUN_PICTURES.body : undefined };
}

/** The pictures to load. Of a view that a flight is only `passing` they are the painting alone: what moves in it would be gone before it has come in. */
export const picturesIn = ({ tiles, wanted }: Contents, passing = false): readonly Picture[] => passing ? tiles : wanted;
