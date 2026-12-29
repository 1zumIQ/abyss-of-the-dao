import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';
import { following } from './runs';

/** The middle of the burrow on which the flat stone lies, on the left bank below the falls. */
const STONE: Point = [3035.95, -287.4];
/** Everything about it is measured from there in map units, to the right and up. */
const about = (...corners: readonly Point[]) => corners.map(([x, y]): Point => [STONE[0] + x, STONE[1] + y]);

export const GINSENG = {
  meantFrom: 20, stone: STONE,
  /** The shore that was painted over the tiles, how many pixels a map unit has in it, and the land around it that was painted finer as well. */
  bank: [2988, -316, 3084, -252] as Extent, fine: 26, land: [2940, -348, 3132, -220] as Extent,
  /** Pixels to a map unit of the bank from afar, of the land, and of the map of what in that is water, mist and leaves. The first two are packed in blocks of four, so each has to stay whole when it is halved. */
  scales: { far: 5, land: 10.5, lie: 8 },
  /** What is new there and has no likeness in the tiles: its middle, to the right and up from the stone, and half its width and height. */
  anew: [0, 3.4, 27, 14],
  /** Where a reader comes as close as the bank was painted. From elsewhere the falls would be seen larger than they can bear. */
  close: [STONE[0] - 3, STONE[1] - 2, STONE[0] + 3, STONE[1] + 2] as Extent,
  /** The stone with the leaves that poke out from under it, and all that stands below it while it is up. */
  flat: about([-3.4, -.2], [-2.6, -1.8], [0, -2.5], [2.8, -2.2], [3.8, -.6], [3.2, 1.3], [0, 2], [-2.6, 1.4]),
  under: about([-3.6, -.4], [-2.6, -2], [0, -2.6], [2.8, -2.3], [3.8, -.6], [3.8, 10.4], [2.2, 11.5], [-2.2, 11.5], [-3.6, 10.4]),
  ...outlineOf(about([-4, -3], [4, -3], [4, 12], [-4, 12])),
  /** The pebbles that somebody laid round it: the middle of each from there, and half its width and height. */
  pebbles: [
    [-1.53, 2.12, 1.24, .71], [.87, 1.99, 1.08, .65], [2.95, 1.36, 1.11, .67], [4.73, .64, 1.21, .62], [5.84, -.38, 1.14, .77], [5.55, -1.12, 1.09, .71], [4.21, -1.7, 1.23, .71],
    [2.15, -2.11, 1.39, .84], [.01, -2.29, .77, .67], [-1.98, -2.1, 1.39, .83], [-4.29, -1.62, 1.36, .8], [-5.82, -.85, 1.15, .77], [-5.79, .62, 1.11, .75], [-4.19, 1.54, 1.12, .71],
  ],
  /** Three small ones that lie loose between them and the stone: the foot of each, and how high it jumps when that comes down. */
  loose: [[-3.72, -.42, 1.15], [-3.02, -1.12, .5], [-3.12, .72, .75]],
  /** Half the width of the burrow under it, and how far its near edge lies below its middle. */
  burrow: [1.85, .57],
} as const;

/** How many things may throw a shadow on the shore: the stone, the root, the pot, two berries and three loose pebbles. And how many rings the pool may have at once. */
export const [CASTS, RINGS] = [8, 2] as const;
/** How wide and how high the light of the charm is drawn, in map units. */
export const FLARE = [26, 16] as const;
/** Half the width of a berry in map units, and how many times as large a square it is drawn in, which leaves room for its soft edge. */
export const BERRY = { half: .27, room: 1.25 } as const;
/** How far from the waterline the map of the shore still tells how far that is, in map units. */
export const SHORE_REACH = 4;

/** The root, 40 pixels to a map unit. The foot is the spot between its soles in each cell. The first sheet has all that the first visit needs. */
export const ROOT_SHEET = {
  scale: 40, cell: [192, 160], foot: [96, 156], grid: [16, 6],
  runs: following({
    spring: 10, blink: 6, wonder: 5, saved: 8, berry: 9, toss: 10, sway: 8, hop: 8, wave: 7, bow: 8, spin: 7, caught: 3, spare: 7,
    peek: 13, climb: 5, ouch: 7, glance: 5, helmet: 6, knock: 3, proud: 5, brace: 4, relief: 5, slip: 6, wait: 3, fetch: 5, charm: 6, don: 5, dare: 5, launched: 5, dusted: 3, shadow: 5,
  }),
} as const;

/**
 * Everything else that is drawn, by its corner, its width and its height on a sheet and the spot by which it is held, in pixels. The stone and the pot turn in
 * space, so there is a view of each for every step of a turn, in rows of so many. Leaves, bump, charm, clods and loose pebbles are finer than the rest.
 */
export const REST_SHEET = {
  size: [512, 384], scale: 40,
  slab: { at: [0, 0, 240, 160], held: [120, 92] },
  /** The same tipped over to the back, held by its middle. */
  lid: { at: [0, 288, 240, 96], held: [120, 48] },
  leaf: { at: [248, 0, 192, 112], count: 2 },
  bump: { at: [440, 0, 72, 64], held: [36, 56] },
  /** The soil at the near edge of the burrow, held by the middle of that. */
  heap: { at: [0, 164, 184, 64], held: [92, 32] },
  clod: { at: [440, 72, 36, 36], held: [18, 18] },
  loose: { at: [0, 236, 48, 40], held: [24, 34] },
} as const;
/** Sixteen puffs of dust, four in a row: full billows, low rolls that race to the left and to the right, airy billows, and the last veils. Each stands on the ground a fifth above the lower edge of its cell. */
export const DUST_SHEET = { cell: [192, 128], grid: [4, 4], ground: .8 } as const;
export const PROPS_SHEET = {
  size: [1920, 640], scale: 40,
  slab: { at: [0, 0, 240, 240], held: [120, 120], views: 15, columns: 8 },
  pot: { at: [0, 480, 160, 160], held: [80, 83], views: 9, columns: 9 },
  charm: { at: [1456, 480, 56, 112], held: [28, 6] },
  /** Its hands by themselves in the drawings in which they hold the charm and the pot, for they lie before both: as high as the middle between them, and over the soles. */
  hands: { at: [1680, 240, 120, 80], held: [60, 37], columns: 2, of: { charm: [0, 5], don: [1, 4] } },
} as const;
