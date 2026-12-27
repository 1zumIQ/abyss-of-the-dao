import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';

/** Two studies of 碧玉温泉, 1440 by 900. The first looks just east of the low pine on the south bank, the second across the pool. */
export const BANK_SCALE = 30;
export const bank = (x: number, y: number): Point => [2986 + (x - 720) / BANK_SCALE, 1335 + (450 - y) / BANK_SCALE];
export const pool = (x: number, y: number): Point => [3004 + (x - 720) / 13, 1361 + (450 - y) / 13];

export const SHED = {
  place: 'biyu', meantFrom: 42,
  paving: [160, 336],
  shore: under([bank(158, 300), bank(1080, 586)]),
  /** The lip of the wet tail on the stones, then the first fold to break the surface. */
  shallows: under([bank(596, 235), bank(1196, 535)]),
  water: under([pool(-820, -380), pool(2300, 1180)]),
  /** The grass lies on either side of the snake. Both skins are unrolled, torn end first. */
  bank: {
    width: 640, height: 544, stone: [0, 304, 640, 240],
    wisp: [0, 0, 640, 104], behind: [0, 104, 320, 200], before: [320, 104, 320, 200],
  },
  /** Where the two jaws meet on their drawings, and the joint the lower one turns on. */
  lip: [266, 108], hinge: [93, 100],
  action: {
    width: 1920, height: 384,
    cast: [0, 0, 1920, 208], neck: [0, 208, 960, 176], head: [960, 208, 304, 176],
    jaw: [1264, 208, 304, 176], tongue: [1568, 208, 256, 88],
  },
  ...outlineOf([
    [585, 466], [704, 427], [755, 434], [779, 386], [845, 343], [981, 318], [1045, 343],
    [1038, 407], [939, 444], [899, 443], [879, 509], [809, 551], [694, 541], [590, 551],
  ].map(([x, y]) => bank(x, y))),
} as const;

/** Distance along the seam, position and full width. Negative distances lead back under the grass. */
export const ON_STONE = [
  [-320, 339, 512, 26], [-245, 406, 491, 26], [-173, 472, 505, 29], [-105, 535, 490, 30],
  [-64, 576, 480, 34], [0, 640, 489, 46], [45, 684, 480, 38], [117, 754, 493, 32],
  [171, 807, 483, 43], [203, 831, 462, 31], [242, 818, 426, 29], [273, 825, 400, 34],
  [325, 874, 384, 25], [382, 931, 387, 21], [451, 996, 362, 12],
];

/** Distance and both hems. The inner one folds back tightly on the turn, while the outer one goes on almost straight. */
export const IN_WATER = [
  [0, 389, 459, 294, 582], [82, 443, 497, 398, 619], [181, 505, 504, 516, 605],
  [247, 565, 518, 557, 594], [325, 637, 494, 649, 612], [461, 766, 489, 796, 577],
  [555, 834, 470, 907, 535], [602, 807, 444, 925, 461], [668, 751, 427, 890, 381],
  [755, 661, 413, 773, 379], [830, 610, 361, 722, 350], [885, 626, 293, 723, 330],
  [964, 713, 259, 765, 308], [1038, 810, 273, 802, 319], [1128, 898, 295, 873, 370],
  [1226, 978, 367, 951, 391], [1287, 1021, 365, 1022, 411], [1350, 1087, 367, 1099, 384],
  [1405, 1123, 332, 1132, 340],
];
