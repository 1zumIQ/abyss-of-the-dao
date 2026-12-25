/** The unit square as one strip. */
export const QUAD = Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1);

/** A triangle that covers the unit square and as much again to the north and to the east. */
export const WHOLE = Float32Array.of(0, 0, 2, 0, 0, 2);

/** Lists of numbers one after the other, in a list that may be longer; what is left of it stays nothing. */
export function joined(lists: readonly ArrayLike<number>[], length = lists.reduce((sum, list) => sum + list.length, 0)): Float32Array {
  const all = new Float32Array(length);
  let end = 0;
  for (const list of lists) {
    all.set(list, end);
    end += list.length;
  }
  return all;
}

/** The unit square in rows of so many cells, fine enough to bend, as one strip. */
export const gridOf = (columns: number, rows: number) => joined(Array.from({ length: rows }, (_, row) => [
  0, row / rows,
  ...Array.from({ length: columns + 1 }, (__, column) => [column / columns, row / rows, column / columns, (row + 1) / rows]).flat(),
  1, (row + 1) / rows,
]));
