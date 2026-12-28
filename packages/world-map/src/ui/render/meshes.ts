import { chance } from '../math';

/** The unit square as one strip. */
export const QUAD = Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1);

/** A triangle that covers the unit square and as much again to the north and to the east. */
export const WHOLE = Float32Array.of(0, 0, 2, 0, 0, 2);

/** So many rows of numbers without order, which a key tells from other seeds. */
export const seedsOf = (count: number, key: number) => ({ row: 'seed', data: Float32Array.from({ length: count * 4 }, (_, index) => chance(index, key)) }) as const;

/** Consecutive rows of one mesh. */
export function joined(lists: readonly ArrayLike<number>[]): Float32Array {
  const all = new Float32Array(lists.reduce((sum, list) => sum + list.length, 0));
  let end = 0;
  for (const list of lists) {
    all.set(list, end);
    end += list.length;
  }
  return all;
}

/** The unit square in rows of so many cells, fine enough to bend, as one strip. */
export function gridOf(columns: number, rows: number) {
  // Each row repeats its first and last vertex to disconnect the neighbouring strips.
  const grid = new Float32Array(4 * (columns + 2) * rows);
  let end = 0;
  for (let row = 0; row < rows; row++) {
    const top = row / rows;
    const bottom = (row + 1) / rows;
    grid[end++] = 0;
    grid[end++] = top;
    for (let column = 0; column <= columns; column++) {
      const x = column / columns;
      grid[end++] = x;
      grid[end++] = top;
      grid[end++] = x;
      grid[end++] = bottom;
    }
    grid[end++] = 1;
    grid[end++] = bottom;
  }
  return grid;
}
