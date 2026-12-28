import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The study of the valley south-west of the loop in the river. Two pixels to an 亿里, counted from its north-west corner. */
export const WEB_SIZE = [1800, 1120] as const;
export const webSpot = (x: number, y: number): Point => [3500 + x / 2, -1080 - y / 2];
export const webGround = (left: number, top: number, right: number, bottom: number): Extent => [...webSpot(left, bottom), ...webSpot(right, top)];

/** The twin grey teeth, the trees on the far ridge, the crowns to the east, then the near rocks from right to left. */
export const PINS = [
  [757, 393], [1055, 174], [1351, 299], [1470, 492], [1549, 829], [1435, 848],
  [1007, 829], [740, 844], [434, 596], [694, 564], [837, 459],
] as const satisfies readonly Point[];

/** The outermost knot of each spoke, clockwise, and which peak holds it up. The middle of the snare hangs below centre. */
export const SPOKES = [
  [796, 539, 0], [870, 496, 10], [927, 434, 0], [1003, 433, 1], [1058, 389, 1],
  [1126, 425, 2], [1215, 416, 2], [1267, 471, 2], [1341, 522, 3], [1317, 582, 3],
  [1391, 649, 4], [1339, 689, 4], [1302, 746, 5], [1225, 747, 5], [1146, 781, 6],
  [1064, 767, 6], [954, 795, 7], [889, 741, 7], [798, 709, 7], [770, 637, 8], [840, 598, 9],
] as const;
export const CRAG = webSpot(...PINS[0]);
export const HUB: Point = [1072, 622];

/** Twelve drawings of the leg in the same study, four across and three down. */
export const LEG = { corner: [240, 42], size: [576, 384], columns: 4, rows: 3 } as const;

export const WEB = {
  body: webGround(0, 0, ...WEB_SIZE),
  ...outlineOf([
    [407, 578], [686, 537], [771, 502], [730, 374], [796, 380], [920, 412], [1030, 161],
    [1084, 160], [1099, 381], [1360, 270], [1386, 313], [1301, 448], [1488, 467],
    [1492, 511], [1392, 600], [1578, 822], [1550, 870], [1420, 881], [1218, 780],
    [1015, 855], [947, 849], [727, 874], [700, 817], [741, 679], [575, 680], [410, 617],
  ].map(([x, y]) => webSpot(x, y))),
} as const;
