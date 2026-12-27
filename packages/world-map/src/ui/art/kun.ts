import type { Extent } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The Kun lies just off the north-eastern headland of 北冥雪原. The water between the flukes and the fine barbels stays open. */
export const KUN = {
  /** The ground on which its shadow in the deep is painted. */
  body: [1531.2, 3163.2, 3988.8, 4776],
  ...outlineOf([
    [1885, 4020], [1855, 3945], [1880, 3875], [2000, 3770], [2220, 3720], [2435, 3735], [2515, 3655], [2870, 3500], [3060, 3460], [3055, 3520], [2945, 3665], [2970, 3750],
    [2825, 3845], [2790, 3920], [3060, 3920], [3220, 3985], [3365, 4165], [3590, 4295], [3700, 4465], [3690, 4510], [3570, 4450], [3390, 4420], [3310, 4345],
    [3180, 4485], [2980, 4500], [2930, 4475], [3090, 4290], [3210, 4215], [3150, 4150], [2965, 4215], [2955, 4310], [2815, 4450], [2640, 4430], [2605, 4525], [2220, 4330], [2135, 4230], [1965, 4135],
  ]),
} as const;

/** How many pixels wide and high the sheet of its shadow in the deep is. */
export const KUN_DEEP = [768, 480] as const;
/** Where each part of its skin lies on its sheet, in pixels: its left and upper edge, its width and its height. The trunk is unrolled from the nose to the tail, and from the back over the flank to the belly. */
export const KUN_SHEET = {
  width: 2048, height: 1536,
  trunk: [16, 16, 2016, 560], flukes: [1072, 616, 752, 552], fin: [16, 632, 916, 488], crest: [16, 1200, 1520, 304],
} as const;

/** The map is seen 30.7 degrees above the water: how much of a way to the north, and how much of a way up, goes up the picture. */
export const [TILT, RISE] = [.51, Math.sqrt(1 - .51 ** 2)];

/** The ground on which the films of its sea lie: where it leaps out of that, and where it dives into it. */
export const SEAS = {
  breach: [960, 3187.7, 3760, 5212.3],
  dive: [-3820, 2922.7, -1020, 4947.3],
} as const satisfies Readonly<Record<string, Extent>>;
/** The farthest that a picture of them can tell the water to move until the next one, in 亿里. */
export const WATER_REACH = 80;
/** How far within what is before the Kun, or how far from it, a picture can tell a spot to be, in 亿里. */
export const WATER_EDGE = 6;
/** The plain dark sea on which their water is painted: red, green and blue, of 255. */
export const WATER_GROUND = [8, 22, 41] as const;
