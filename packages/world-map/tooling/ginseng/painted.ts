/** How the rough root is laid out for a painter: drawings in a row, rows, pixels of a cell and to a map unit, and where in its cell the spot between the soles lies. `cels.py` reads this as well. */
export const PAINTED_ROOT = { columns: 6, rows: 4, cell: 832, scale: 168, foot: [.5, .93] } as const;
/** Drawings that were changed after their sheet had been painted, by the first and the last of a run. They were painted again, on a ninth sheet. */
export const AGAIN = { berry: [3, 8], toss: [0, 6], caught: [0, 2] } as const;
/**
 * Drawings whose arms were painted later: with a berry between both hands, and folded. The same painter had a sheet for each lot, and all but the arms of them stayed as it was.
 * So many of its drawings lie in a row, and so on, as above.
 */
export const ARMS = {
  grips: { runs: { berry: [3, 8] }, columns: 3, rows: 2, wide: 832, high: 832, scale: 168, foot: [.5, .93] },
  folds: { runs: { dare: [0, 4] }, columns: 3, rows: 2, wide: 832, high: 832, scale: 168, foot: [.5, .93] },
  holds: { runs: { charm: [0, 5], toss: [0, 1], don: [1, 4] }, columns: 4, rows: 3, wide: 1242, high: 1104, scale: 200, foot: [.5, .94] },
} as const;
/** The same for the pot in every view, the stone in every view, the leaves and the charm, and what is small. Each thing keeps its cell of the map's sheets, so many times as large. */
export const PAINTED_THINGS = { columns: 6, rows: 3, wide: 832, high: 1109, times: 3.4 } as const;
export const PAINTED_STONES = { columns: 4, rows: 4, wide: 1248, high: 832, times: 3.4 } as const;
export const PAINTED_LEAVES = { columns: 2, rows: 2, wide: 1248, high: 832, times: 6 } as const;
export const PAINTED_SMALL = { columns: 2, rows: 2, wide: 2496, high: 1664, times: 12 } as const;
export const PAINTED_MODEL = { columns: 4, rows: 2, wide: 1248, high: 1664, scale: 252, foot: [.5, .9] } as const;
