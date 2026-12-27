import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';

/** The inlet north of the footprints on the west coast of 北冥. Four pixels of the study to an 亿里. */
const [wide, high] = [1536, 1024];
export const sunsetSpot = (x: number, y: number): Point => [-1634 + (x - wide / 2) / 4, 3090 + (high / 2 - y) / 4];

export const SUNSET = {
  wide, high, resting: 576, body: under([sunsetSpot(0, 0), sunsetSpot(wide, high)]),
  /** The close study of the ice alone, between the snow lip and the water. */
  glass: { left: 474, top: 336, width: 600, height: 400 },
  sun: [777, 534, 52],
  meantFrom: 52,
  ...outlineOf([
    [551, 461], [615, 458], [685, 470], [763, 439], [853, 419], [934, 403], [1018, 418],
    [984, 530], [964, 602], [926, 696], [831, 687], [731, 666], [594, 647], [529, 563],
  ].map(([x, y]) => sunsetSpot(x, y))),
} as const;
