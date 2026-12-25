import type { Extent, Point } from '@daoyuan/world-map/atlas';

/** A square of the ground: its middle and half its width, in 亿里. */
export type Window = readonly [east: number, north: number, half: number];

export const around = ([east, north, half]: Window): Extent => [east - half, north - half, east + half, north + half];
/** The ground that some spots lie on. */
export function under(spots: readonly Point[]): Extent {
  const [easts, norths] = [spots.map(([east]) => east), spots.map(([, north]) => north)];
  return [Math.min(...easts), Math.min(...norths), Math.max(...easts), Math.max(...norths)];
}
export const holds = ([west, south, east, north]: Extent, [x, y]: Point) => x > west && y > south && x < east && y < north;
export const overlap = (a: Extent, b: Extent) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
