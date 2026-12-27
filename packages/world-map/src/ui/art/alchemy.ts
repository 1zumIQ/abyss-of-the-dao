import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';

/** The flagstones beyond the eastern ridge of 杏临谷, traced on a close view of the map at 28 pixels per 亿里. */
const [wide, high] = [1536, 1024];
export const alchemySpot = (x: number, y: number): Point => [138 + (x - wide / 2) / 28, -1032 + (high / 2 - y) / 28];

export const ALCHEMY = {
  place: 'xinglingu',
  wide, high, resting: 576, body: under([alchemySpot(0, 0), alchemySpot(wide, high)]),
  /** The exposed rafters and the loose roof side by side, then four rows of the disciple, his feet on the same line in each cell. */
  sheet: { left: 576, top: 288, width: 512, height: 256, cell: 256, foot: 234 },
  ...outlineOf([
    [239, 651], [335, 570], [395, 539], [535, 518], [592, 490], [597, 426], [652, 441], [747, 356],
    [850, 311], [882, 311], [900, 367], [920, 359], [967, 360], [971, 415], [1070, 408],
    [1083, 461], [1020, 518], [1016, 603], [1114, 633], [1183, 697], [906, 759], [583, 766],
  ].map(([x, y]) => alchemySpot(x, y))),
} as const;
