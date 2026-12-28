import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';
import { ORIGIN, TILE_UNITS } from './scroll';

/** The brush table on the thin bank of cloud outside the south-eastern arc. Measure down from its far edge. */
const [width, height, scale, sky] = [1536, 1344, 4.8, 336];
export const deskSpot = (x: number, y: number): Point => [6470 + (x - width / 2) / scale, -3075 + (460 - y) / scale];
const island: Point = [5410, -2490];

/** The two axes lean apart towards the reader. The painting stays put as the right one travels across it. */
const paper = { left: 456, lean: -95, span: 744, spread: 155, top: 316, depth: 295, pivot: 800, slope: .034 };
export function onPaper(u: number, v: number): Point {
  const x = paper.left + v * paper.lean + u * (paper.span + v * paper.spread);
  return [x, paper.top + v * paper.depth + (x - paper.pivot) * paper.slope];
}

/** The square of the mortal world on the silk, and the same patch of water on both maps. */
const chart = { x: .224, y: .045, width: .532, height: .91 };
const dot = onPaper(chart.x + chart.width * (island[0] - ORIGIN.west) / TILE_UNITS,
  chart.y + chart.height * (ORIGIN.north - island[1]) / TILE_UNITS);

/** One unbroken stroke from the far side of the wrist round the five fingers to the near side. */
const contour: readonly Point[] = [
  [0, -37], [39, -44], [84, -62], [119, -65],
  [151, -77], [196, -89], [219, -87], [218, -80], [204, -73], [174, -64], [146, -48],
  [193, -59], [245, -68], [269, -68], [277, -62], [269, -54], [250, -49], [213, -40], [160, -24],
  [218, -31], [274, -32], [297, -29], [305, -22], [295, -15], [269, -11], [216, -7], [164, 0],
  [208, 5], [255, 10], [279, 16], [284, 25], [269, 31], [247, 31], [207, 28], [157, 29],
  [139, 36], [145, 50], [167, 69], [195, 84], [205, 95], [193, 100], [171, 95],
  [135, 82], [95, 69], [61, 50], [28, 41], [0, 40],
];

export const DESK = {
  width, height, scale, sky, chart, paper, dot, island, pineWidth: 234,
  hand: {
    contour, wrist: [601, 459], width: 736, height: 320, origin: [406, 126], columns: 6, rows: 9, density: .75,
    flat: 1, lifted: 12, reach: 23, grip: 30, slip: 43, release: 53,
  },
  /** The foothold, the scroll in pieces, the brush and the rock under the pine share one sheet. */
  sheet: {
    table: [0, 0, width, 1024], mount: [16, 1040, 928, 480], roller: [968, 1056, 72, 432],
    pen: [1056, 1040, 112, 480], cord: [1184, 1040, 336, 112], pine: [1184, 1168, 336, 224],
  },
  body: under([deskSpot(0, -sky), deskSpot(width, height)]),
  sea: [island[0] - 203, island[1] - 151, island[0] + 203, island[1] + 122],
  /** The nib, shaft and knot through one dip. Leave the lamp, the inkstone and the rest of the paper alone. */
  meantFrom: 16,
  ...outlineOf([[-82, 26], [-60, -163], [82, -512], [171, -628], [337, -570], [295, -401], [113, -36], [42, 51]]
    .map(([x, y]) => deskSpot(dot[0] + x, dot[1] + y))),
} as const;
