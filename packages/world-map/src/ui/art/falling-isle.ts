import type { Point } from '@daoyuan/world-map/atlas';
import { CUTOUTS } from './cutouts';

/** In the blue current between the twin halls and the two upright shards at 五行碎层. */
export const PERCH: Point = [70.7, 1253.5];
/** The fold just above the gate and its other edge in the spray below the falls, relative to the perch. */
export const LIP: Point = [3.4, -28.6];
export const SPRAY: Point = [0, 15.2];
export const STEP: Point = [SPRAY[0] - LIP[0], SPRAY[1] - LIP[1]];

/** The original stone, roof and loose chips are all on the same sheet, in the order of suiceng.things. */
export const SHARDS = CUTOUTS.suiceng.pieces;
export const STONE = {
  paving: SHARDS[5].sheet, cliff: SHARDS[8].sheet, roof: SHARDS[0].sheet,
  chips: SHARDS.slice(12, 15).map(({ sheet }) => sheet),
};

/** The paving of the southern slab meets the cliff below the twin halls. Each pair is in pixels from
 * that cutout's top left, followed by the depth of the shared edge towards the reader in 亿里. */
export const RIM = [
  [6, 171, 8, 78, -.45], [42, 174, 40, 74, .42], [87, 179, 76, 82, 1.64],
  [119, 181, 110, 86, 2.35], [155, 182, 145, 89, 3.28], [198, 161, 171, 103, 3.12],
  [228, 146, 202, 118, 2.98], [262, 133, 231, 131, 2.77], [294, 121, 261, 140, 2.58],
  [321, 112, 287, 149, 2.42], [343, 86, 304, 157, 1.66], [372, 78, 312, 152, 1.38],
  [397, 69, 321, 172, .6], [415, 55, 325, 208, .17], [429, 46, 328, 230, -.92],
] as const;

/** The double eaves and lit windows on the long western bridge. Each row gives the left, height and right. */
export const LANTERN = [
  [107, 110, 165], [107, 165, 168], [100, 181, 178], [113, 187, 184],
  [100, 193, 177], [114, 194, 177], [115, 209, 166],
] as const;
