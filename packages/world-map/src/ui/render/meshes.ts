/** The unit square as one strip. */
export const QUAD = Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1);

/** A triangle that covers the unit square and as much again to the north and to the east. */
export const WHOLE = Float32Array.of(0, 0, 2, 0, 0, 2);

/** The unit square in rows of so many cells, fine enough to bend, as one strip. */
export function gridOf(columns: number, rows: number): Float32Array {
  return Float32Array.from(Array.from({ length: rows }, (_, row) => [
    0, row / rows,
    ...Array.from({ length: columns + 1 }, (__, column) => [column / columns, row / rows, column / columns, (row + 1) / rows]).flat(),
    1, (row + 1) / rows,
  ]).flat());
}
