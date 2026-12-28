import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { ARMY } from '../art/army';
import { FILMS, FRAMES_A_SECOND, type Playing } from '../art/films';
import type { Land } from '../art/ground';
import { along, smooth, type Keys } from '../math';

/**
 * What happens once a reader has pressed the ice over the host. The first time a fissure runs along the edge of the snowfield, some lumps roll down, and then the whole front breaks off and is lost in its own snow. The camera
 * goes into that, comes out of it before the first banner, and then draws back slowly until one sees how many they are. Later nothing is left to fall: the wind drives snow over the wall and lets go of it again, and the camera
 * goes the same way. In all of it nothing of the host moves.
 */

/** When the ice does what, in seconds after the press: the fissure begins and has reached both ends, the first lump goes, and then all of it. Once snow hides the whole wall, and before that clears from the first banner on, the land has changed. */
export const FALL = { cracks: 0.9, cracked: 1.95, first: 2.05, goes: 3.75, hidden: 7.3, clears: 8.4 } as const;
/** When the film of that begins, in seconds after the press. */
export const FALL_FROM = 0.6;
/** The film at a moment, as long as it shows. */
export function fallAt(since: number): Playing | undefined {
  const at = since - FALL_FROM;
  return at * FRAMES_A_SECOND < FILMS['army-fall'].frames ? { film: 'army-fall', at } : undefined;
}

/** The camera's way: the seconds after the press, the middle of what it shows, and how much of the ground that is at least to each side of it and up and down. */
type Way = readonly (readonly [time: number, east: number, north: number, across: number, up: number])[];
const WAYS: Readonly<Record<Land, Way>> = {
  untouched: [
    [0, -766, 1582, 286, 194], [2.6, -766, 1584, 286, 194], [4.6, -766, 1552, 304, 214], [6.8, -764, 1534, 330, 238], [9.2, -878, 1630, 124, 87], [11.6, -874, 1627, 128, 90], [19.4, -766, 1545, 306, 219], [23, -766, 1545, 310, 222],
  ],
  changed: [[0, -790, 1575, 260, 185], [3.4, -878, 1630, 124, 87], [6, -874, 1627, 128, 90], [13.6, -766, 1545, 306, 219], [17, -766, 1545, 310, 222]],
};
/** How many seconds it is awake. */
const LASTS: Readonly<Record<Land, number>> = { untouched: 23.8, changed: 17.6 };
const tracksOf = (way: Way) => ([1, 2, 3, 4] as const).map((axis): Keys => way.map((key) => [key[0], key[axis]] as const));
const TRACKS = { untouched: tracksOf(WAYS.untouched), changed: tracksOf(WAYS.changed) } as const satisfies Readonly<Record<Land, readonly Keys[]>>;
/** The ground that the camera shows at a moment. */
export function shownAt(since: number, land: Land): Extent {
  const [east, north, across, up] = TRACKS[land].map((track) => along(track, since));
  return [east - across, north - up, east + across, north + up];
}
/** The closest that it comes, and the farthest. */
export const [NEAREST, FARTHEST] = [shownAt(WAYS.untouched[4][0], 'untouched'), shownAt(WAYS.untouched[3][0], 'untouched')];

/** How hard the ground shakes: a groan, the crack, and all the ice that strikes the valley. */
const SHAKES: Keys = [[0, 0], [0.55, 0.2], [0.95, 0.95], [1.5, 0.42], [2.4, 0.3], [3.5, 0.3], [4.2, 0.9], [5.1, 1.6], [6.1, 1.9], [7.1, 1.3], [8.3, 0.5], [9.6, 0.14], [11, 0]];
/** It is felt in full up to so many 亿里 from its middle, and not at all from so many on. */
const [FELT, UNFELT] = [600, 1500];
const [WEST, SOUTH, EAST, NORTH] = ARMY.bounds;
const feltAt = ([east, north]: Point) => smooth((UNFELT - Math.hypot(east - (WEST + EAST) / 2, north - (SOUTH + NORTH) / 2)) / (UNFELT - FELT));

export const ARMY_COURSE = {
  lasts: (land: Land) => LASTS[land], shot: { view: (since: number, _aspect: number, land: Land) => ({ bounds: shownAt(since, land) }), enters: 1.7, leaves: 2.8 },
  quake: (since: number, land: Land, at: Point) => (land === 'untouched' ? along(SHAKES, since) * feltAt(at) : 0), changes: true,
} as const;

/** How the land lies that the map paints under the film. */
export const liesAt = (since: number): Land => (since < FALL.hidden ? 'untouched' : 'changed');
/** How far the haze goes by the maps of the land that is left, from 0 to 1. The snow hides how that comes. */
export const goesByLeft = (since: number) => smooth((since - FALL.hidden) / 0.5);

/** What the wind does with the snow on the wall at a moment: how much of it drifts there, how hard it blows, both from 0 to 1, and how far around the first banner it has let go of that, in 亿里. */
export type Drift = Readonly<{ amount: number; gust: number; parted: number }>;
/** Nobody has touched it. */
export const CALM: Drift = { amount: 0.5, gust: 0, parted: 0 };
/** What it does while the host is up, and before and after that it is calm. The first time the falling ice brings snow of its own, and the wind only comes back after it. */
export function driftAt(since: number | undefined, land: Land): Drift {
  if (since === undefined) return CALM;
  if (land === 'untouched') return { ...CALM, amount: CALM.amount * (1 - smooth((since - 0.2) / 0.7) + smooth((since - 14.5) / 4)) };
  const blows = smooth(since / 1.5) * smooth((9.5 - since) / 4);
  return { amount: Math.max(CALM.amount, blows), gust: blows, parted: 620 * smooth((since - 2.6) / 7) * smooth((LASTS.changed - since) / 3) };
}
