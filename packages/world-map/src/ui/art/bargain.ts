import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';

/** The low street viewed at -23,-48,20 on a 1792 by 680 stage. The tile silhouettes and both flights share this tracing. */
export const STREET_SCALE = 20;
export const street = (x: number, y: number): Point => [-23 + (x - 896) / STREET_SCALE, -48 + (340 - y) / STREET_SCALE];

/** The second awning from the left, including the customer standing outside its post. */
export const BARGAIN = {
  place: 'wanbaolou', meantFrom: 32,
  ...outlineOf([
    [612, 595], [612, 526], [655, 489], [720, 438], [839, 438], [824, 587], [766, 599],
  ].map(([x, y]) => street(x, y))),
  customer: [638, 595], merchant: [711, 583],
  way: under([street(120, 110), street(1450, 630)]),
  /** Coordinates within each cell. The last two rows of the chase hold the near roofline. */
  cell: [144, 120], sole: [72, 102],
  stall: { grid: [8, 3], offer: 0, refusal: 11, glint: 22, counter: 23 },
  chase: {
    grid: [8, 13], turn: 0, snatch: 8, stare: 24, spring: 32,
    scramble: 48, leap: 56, escape: 64, pursue: 72, glance: 80, roof: [290, 242, 8, 2],
  },
} as const;
