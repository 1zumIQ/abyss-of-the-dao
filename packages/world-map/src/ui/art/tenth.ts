import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, under } from './ground';
import { FINEST_LEVEL, ORIGIN, scaleOf, TILE_OVERLAP, TILE_PIXELS } from './scroll';

/** A tracing on the finest tile, measured from just above the tip of the higher spire. */
const [column, row, left, top, side, height] = [56, 62, 484, 48, 256, 304];
const spot = (x: number, y: number): Point => [
  ORIGIN.west + (column * TILE_PIXELS + left - TILE_OVERLAP + x) / scaleOf(FINEST_LEVEL),
  ORIGIN.north - (row * TILE_PIXELS + top - TILE_OVERLAP + y) / scaleOf(FINEST_LEVEL),
];

/** A square around the window in the tracing, and the last drawing of each movement of the shadow and silk. */
const sheet = { x: 72, y: 183, cell: 64, columns: 8, enters: 15, turns: 22, reaches: 35, drawn: 52, falls: 63 } as const;

export const TENTH = {
  place: 'wanbaolou', meantFrom: 16,
  tile: { column, row, left, top, side, height, scale: 2 },
  body: under([spot(0, 0), spot(side, height)]),
  /** Only the light between the two posts, down to the sill. */
  ...outlineOf([[77, 239], [77, 201], [87, 191], [119, 191], [130, 201], [130, 239]].map(([x, y]) => spot(x, y))),
  lamp: spot(sheet.x + sheet.cell / 2, sheet.y + sheet.cell / 2), sheet,
} as const;
