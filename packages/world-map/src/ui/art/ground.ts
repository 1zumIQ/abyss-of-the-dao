import type { Extent, Point } from '@daoyuan/world-map/atlas';

/** A square of the ground: its middle and half its width, in 亿里. */
export type Window = readonly [east: number, north: number, half: number];

export const middleOf = ([west, south, east, north]: Extent): Point => [(west + east) / 2, (south + north) / 2];
export const around = ([east, north, half]: Window): Extent => [east - half, north - half, east + half, north + half];
/** Where the pixels of a study lie on the ground, by a spot that one of them shows and so many pixels to an 亿里. They count from its north-west corner. */
export const studied = ([east, north]: Point, [left, top]: Point, scale: number) => (x: number, y: number): Point => [east + (x - left) / scale, north + (top - y) / scale];
/** The ground that some spots lie on. */
export function under(spots: readonly Point[]): Extent {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of spots) {
    west = Math.min(west, x);
    south = Math.min(south, y);
    east = Math.max(east, x);
    north = Math.max(north, y);
  }
  return [west, south, east, north];
}
/** The line and its enclosing rectangle stay in the same coordinates, even on a moving island. */
export const outlineOf = (line: readonly Point[]) => ({ line, bounds: under(line) } as const);
export type Outline = ReturnType<typeof outlineOf>;
export const holds = ([west, south, east, north]: Extent, [x, y]: Point) => x > west && y > south && x < east && y < north;
export const overlap = (a: Extent, b: Extent) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** How the land of a wonder lies: as nobody ever disturbed it, or as the wonder has left it for good. */
export type Land = 'untouched' | 'changed';
