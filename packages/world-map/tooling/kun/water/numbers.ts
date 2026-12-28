import { mix, smooth } from '@daoyuan/world-map/ui/tooling';

/** A spot in the picture, in map units from where the Kun crosses the water: to the east, and up the picture. */
export type Seen = readonly [east: number, up: number];
/** A place on the sea, from there too: to the east and to the north. */
export type Place = readonly [east: number, north: number];
/** A spot in the world: to the east, to the north and up. */
export type Spot = readonly [east: number, north: number, up: number];
type Numbers = readonly number[];

export const degrees = (value: number) => (value * Math.PI) / 180;
export const smoothstep = (low: number, high: number, value: number) => smooth((value - low) / (high - low));

/** What lies such a share of the way from one to the other. */
export const between = <Of extends Numbers>(one: Of, other: Of, share: number) => (
  one.map((value, index) => mix(value, other[index], share)) as unknown as Of);
/** The curve through four values, between the middle two. */
const curve = (a: number, b: number, c: number, d: number, t: number) => (
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))));
/** What rows of numbers hold between two of them, `at` counting the rows. They lie on a smooth curve, which goes on beyond the first and the last. */
export function amid<Row extends Numbers>(rows: readonly Row[], at: number): Row {
  const k = Math.min(Math.max(Math.floor(at), 0), rows.length - 2);
  const [b, c] = [rows[k], rows[k + 1]];
  const before = rows[k - 1] ?? b.map((value, axis) => 2 * value - c[axis]);
  const after = rows[k + 2] ?? c.map((value, axis) => 2 * value - b[axis]);
  return b.map((value, axis) => curve(before[axis], value, c[axis], after[axis], at - k)) as unknown as Row;
}
