import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** On the east gallery of 广寒宫, behind the snowy rail between the small lantern and the high pavilion. */
const FEET: Point = [74.43, 3099.45];
export const RABBIT = {
  feet: FEET, place: 'guanghan', meantFrom: 20,
  ...outlineOf([
    [-3.4, -.15], [-3.4, 2.1], [-2.8, 4.5], [-1, 5.15], [0, 6], [2.6, 6], [3.2, 3.5], [3.2, -.15],
  ].map(([x, y]): Point => [FEET[0] + x, FEET[1] + y])),
} as const;

/** Two low sprays and the flower between them, traced from the tips of the ice petals. */
export const SPRIGS: readonly Point[] = [[71.1, 3116.43], [74.84, 3117.85], [75.97, 3122]];

/** Each drawing uses a 160-unit square, 22 units per 亿里. The nearest view needs 127 pixels of it. */
export const RABBIT_SHEET = {
  side: 160, foot: [80, 139], bowl: [42, 108], scale: 22, grid: [8, 10], pixels: 128,
  raised: 15, hidden: 32, blink: 36, reach: 44, upturned: 60, stone: 68, peek: 71, flower: 72,
} as const;
