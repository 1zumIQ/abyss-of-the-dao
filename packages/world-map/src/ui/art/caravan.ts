import type { Extent, Point } from '@daoyuan/world-map/atlas';

/** The road above the sword heap, traced on the 1920 by 1008 stage at -1584,105,16. */
export const PASS: Point = [-1584, 105];
export const SCALE = 16;
export const atPass = (x: number, y: number): Point => [PASS[0] + (x - 960) / SCALE, PASS[1] + (504 - y) / SCALE];
export const ROAD: Extent = [...atPass(400, 601), ...atPass(1360, 263)];

/** The double rock on the left, the spur above the sandfall and the broken ridge at the far turn.
 * Both the paint and the hand stop at this edge. */
export const RIM = [
  [418, 285], [438, 405], [462, 409], [474, 421], [478, 438], [506, 453], [511, 477],
  [531, 478], [546, 499], [574, 514], [598, 575], [688, 589], [717, 553], [740, 534], [758, 527],
  [774, 533], [784, 552], [789, 573], [822, 584], [858, 574], [893, 573], [938, 556],
  [1010, 566], [1158, 569], [1199, 429], [1206, 418], [1217, 396], [1239, 375], [1259, 374], [1270, 296],
] as const;
