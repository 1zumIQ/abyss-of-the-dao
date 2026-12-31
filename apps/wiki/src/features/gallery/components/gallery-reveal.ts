/**
 * The gallery's card entrance: each card rises 0.875rem and settles from 98% over 640ms, rows following each
 * other by 90ms and the cards of a row by 45ms, up to the sixth row and the seventh column. `loading-context.css`
 * plays it, on the loading cards as they mount and on the ready ones inside the reveal window, which stays open until
 * the last card has settled. The rise reaches it from the grid's style, the delay from each card's.
 */
const ROW_STEP_MS = 90;
const ROW_STEP_CAP = 5;
const COLUMN_STEP_MS = 45;
const COLUMN_STEP_CAP = 6;
const CARD_RISE_MS = 640;
/** Quiet margin after the slowest card before the reveal class leaves. */
const SETTLE_MARGIN_MS = 240;

export const GALLERY_REVEAL_WINDOW_MS = ROW_STEP_CAP * ROW_STEP_MS
  + COLUMN_STEP_CAP * COLUMN_STEP_MS
  + CARD_RISE_MS
  + SETTLE_MARGIN_MS;

/** Inject into the grid whose cards rise. */
export const GALLERY_REVEAL_TIMING = { '--gallery-card-rise': `${CARD_RISE_MS}ms` } as const;

/** A card's entrance delay from its place in the grid. */
export function galleryRevealDelay(row: number, column: number): string {
  return `${Math.min(row, ROW_STEP_CAP) * ROW_STEP_MS + Math.min(column, COLUMN_STEP_CAP) * COLUMN_STEP_MS}ms`;
}
