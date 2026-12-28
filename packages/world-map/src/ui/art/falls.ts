import { outlineOf, under } from './ground';
import { tracing } from './scroll';

/** Below the star pool of Kunlun. Measure in pixels of the finest tile, down from the cut. */
const tile = { column: 47, row: 66, x: 312, y: 676 } as const;
export const onFalls = tracing(tile.column, tile.row, tile.x, tile.y);
const gleam = [-24, 1.5] as const;

export const FALLS = {
  tile, gleam, pool: [-14, 207], ledge: 65,
  /** The narrow strip of wet rock behind the lower curtain, including the still water at its foot. */
  rock: [-104, -40, 184, 284],
  body: under([onFalls(-280, -180), onFalls(280, 280)]),
  place: 'kunlun', meantFrom: 20,
  ...outlineOf([[-49, 2], [-32, -21], [19, -23], [32, -6], [25, 18], [-31, 23]].map(([x, y]) => onFalls(x, y))),
} as const;
