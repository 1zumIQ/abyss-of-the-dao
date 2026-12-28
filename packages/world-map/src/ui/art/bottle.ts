import type { Point } from '@daoyuan/world-map/atlas';
import { around, outlineOf, under } from './ground';

/** The last steps between the lilac tree and the white one, traced on the close view of the south shore. */
const [wide, high, scale] = [1536, 1024, 42];
const spot = (x: number, y: number): Point => [5605 + (x - wide / 2) / scale, -82.5 + (high / 2 - y) / scale];
const bank = (x: number, y: number): Point => [5608.5 + (x - wide / 2) / 24.8, -85.8 + (high / 2 - y) / 24.8];
const cell = 512;
const square = (x: number, y: number) => ({ x, y, area: under([spot(x, y), spot(x + cell, y + cell)]) });
const sea: Point = [5641.4, -114.7];

export const BOTTLE = {
  /** The stopper, the two tails of the knot and the exposed shoulder through a whole turn of the swell. */
  ...outlineOf([[-3.4, 1], [-3.1, 2.55], [-2.2, 3.05], [-1, 2.68], [1.85, 1], [2.4, -.35],
    [1.41, -1.32], [-1.78, -1.16], [-3.36, -.28]].map(([x, y]): Point => [sea[0] + x, sea[1] + y])),
  meantFrom: 13, sea, water: around([...sea, 8]),
  /** Pixels on the glass drawing, measured at the waterline and at the open lip. */
  glass: { left: 224, width: 1056, height: 1024, scale: 192, axis: 725, pivot: 565, mouth: 93, stopper: [1169, 778] },
  wide, high, resting: 768, shore: under([bank(0, 0), bank(wide, high)]), detail: under([spot(0, 0), spot(wide, high)]),
  cell, lamp: square(640, 294), flowers: square(935, 354), sill: spot(946, 600),
} as const;
