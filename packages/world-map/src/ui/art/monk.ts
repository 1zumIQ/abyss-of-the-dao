import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The turn in the paving below the long stair, between the chain tower and the first two golden trees. */
const FEET: Point = [-1852.7, -411.9];
/** The view painted over for the last few steps to the gate, 1370 by 900 pixels at 17.4 pixels per 亿里. */
const [across, below] = [685 / 17.4, 450 / 17.4];
export const MONK = {
  place: 'xumi', feet: FEET, meantFrom: 32,
  gate: [-1855 - across, -407 - below, -1855 + across, -407 + below],
  ...outlineOf([
    [-8, .5], [-5, 3.5], [-3, 7], [2, 7], [4.5, 4], [6, -.7], [3.5, -2.7], [-4, -2.1],
  ].map(([x, y]): Point => [FEET[0] + x, FEET[1] + y])),
} as const;

/** A cell in pixels, where his sandals stand, pixels per 亿里 and the last drawing of each movement. */
export const MONK_SHEET = {
  width: 192, height: 160, columns: 8, foot: [116, 134], scale: 25,
  rest: 23, up: 35, stroke: 53, down: 63,
} as const;

/** Lips of dunes, traced north to south. From each the wind lifts a veil this long and this high, in 亿里. */
export const CRESTS = [
  [-2102, 1683, 386, 45], [-2367, 1515, 670, 55], [-3210, 1434, 447, 42], [-3369, 1153, 459, 32],
  [-2580, 1140, 689, 60], [-2306, 839, 540, 37], [-3635, 565, 375, 35], [-3184, 529, 474, 55],
  [-2752, 557, 405, 39], [-2301, 493, 601, 55], [-1927, 348, 521, 41], [-2183, 284, 735, 61],
  [-2486, 263, 672, 49], [-3130, 231, 564, 51], [-3297, 78, 517, 42], [-3482, 36, 484, 32],
  [-2370, 90, 505, 64], [-2631, -66, 832, 77], [-2742, -113, 731, 36], [-3705, -163, 382, 39],
  [-2730, -278, 634, 49], [-2098, -340, 531, 35], [-2237, -453, 809, 72], [-2297, -521, 611, 48],
  [-3104, -728, 448, 42], [-2088, -768, 769, 61], [-3116, -837, 482, 37], [-2714, -967, 657, 60],
  [-1913, -1004, 615, 51], [-2280, -1015, 526, 48], [-2028, -1338, 535, 39], [-2668, -1374, 617, 58],
  [-2968, -1525, 465, 37], [-3485, -1364, 425, 32],
] as const;
