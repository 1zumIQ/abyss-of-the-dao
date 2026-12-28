import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';

/** The red tooth below the twin grey ones, opposite the hanging roots. East and down from its sunlit tip. */
const foot: Point = [1778.12, 1151.48];
const scale = 24;
const spot = (x: number, y: number): Point => [foot[0] + x / scale, foot[1] - y / scale];
export const apeGround = (left: number, top: number, right: number, bottom: number) => under([spot(left, top), spot(right, bottom)]);

export const APE = {
  place: 'wanyao', meantFrom: 13, foot, scale,
  ...outlineOf([
    [-44, 6], [-56, -61], [-82, -119], [-80, -190], [-42, -227], [-7, -221],
    [33, -157], [49, -101], [44, -38], [28, 4],
  ].map(([x, y]) => spot(x, y))),
  perch: apeGround(-204, -397, 137, 44),
  valley: apeGround(-516, -830, 640, 335),
  star: [-78, -275], palms: [-91, -108], heart: [-57, -57],
  cub: {
    grid: [8, 9], size: [224, 240], pixels: [168, 180], sole: [124, 214],
    rest: 8, toes: 20, leap: 27, ask: 28, receive: 40, keep: 51, back: 59, blink: 60, watch: 64, rock: 71,
  },
  /** The last cell holds the profile of the nearer peaks and the red ore. */
  hand: { grid: [4, 5], size: [704, 432], pixels: [512, 320], pinch: [177, 374], shut: 18, tracing: [-216, -533, 864, 864] },
} as const;
