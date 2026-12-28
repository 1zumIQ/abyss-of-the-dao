import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';

/** The round paving under the lone pine where the stream leaves 青丘. Coordinates on the close painting, from its top left. */
const [wide, high, scale] = [1536, 1024, 32];
export const foxSpot = (x: number, y: number): Point => [3046 + (x - wide / 2) / scale, 959 + (high / 2 - y) / scale];

export const FOX = {
  place: 'qingqiu', meantFrom: 24,
  wide, high, scale, body: under([foxSpot(0, 0), foxSpot(wide, high)]),
  feet: [804, 542],
  /** The last row has a mask of the near sprays. Its source rectangle is on the painting, its destination in cells. */
  sheet: {
    cell: 224, sole: [127, 205], columns: 8, rows: 9,
    boughs: [710, 392, 640, 400], mask: [4, 8, 2, 1],
  },
  ...outlineOf([
    [648, 492], [686, 432], [785, 396], [852, 403], [898, 475], [903, 552], [848, 589], [723, 576], [650, 546],
  ].map(([x, y]) => foxSpot(x, y))),
} as const;
