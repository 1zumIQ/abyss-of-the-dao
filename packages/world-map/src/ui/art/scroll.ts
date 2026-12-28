import type { Extent, Point } from '@daoyuan/world-map/atlas';

/** The scroll that is painted, and how its zoom pyramid is cut into tiles: `index.ts` says how they are named. The programs in `tooling` read these numbers as well, so this module knows no file. */

export const TILE_PIXELS = 1024;
/** Pixels a tile shows beyond each edge of its square. */
export const TILE_OVERLAP = 12;
/** So far before its end, as a share of a square, the paint of a level begins to fade towards ground that it does not paint. */
export const TILE_FADES = 0.12;
export const FINEST_LEVEL = 7;
/** Levels up to this one cover the whole scroll. */
export const WHOLE_LEVEL = 3;
/** Width of a level 0 tile in 亿里. */
export const TILE_UNITS = 12_800;
export const ORIGIN = { west: -5660, north: 6278 } as const;
/** The whole scroll. */
export const SCROLL: Extent = [-5660, -6522, 7140, 12_678];
/** So far from the middle of the mortal world the wall of heaven begins, in 亿里. */
export const WALL = 5150;

/** Pixels per 亿里 at a level. */
export const scaleOf = (level: number) => (TILE_PIXELS / TILE_UNITS) * 2 ** level;
/** The level that has so many pixels per 亿里, whole or between two. */
export const levelOf = (scale: number) => Math.log2(scale / scaleOf(0));

/** A tracing on a tile of the finest level, in pixels from a point on the file, including its rim. */
export const tracing = (column: number, row: number, left: number, top: number) => (x: number, y: number): Point => [
  ORIGIN.west + (column * TILE_PIXELS + left - TILE_OVERLAP + x) / scaleOf(FINEST_LEVEL),
  ORIGIN.north - (row * TILE_PIXELS + top - TILE_OVERLAP + y) / scaleOf(FINEST_LEVEL),
];
