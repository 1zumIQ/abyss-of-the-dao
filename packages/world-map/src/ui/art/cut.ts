import type { Point } from '@daoyuan/world-map/atlas';

/** A sheet of drawings that were cut close, as `tooling/kit/cels.py` writes it down. */
export type Cut = Readonly<{ size: readonly [wide: number, high: number]; step: number; boxes: readonly (readonly [left: number, top: number, wide: number, high: number, west: number, north: number])[] }>;

/** Where a drawing lies on its sheet, by its corner, its width and its height, and where in that a spot of its cell is, all in pixels of the sheet. Outside of it there is nothing. */
export function boxOf({ step, boxes }: Cut, drawing: number, [x, y]: Point): Readonly<{ box: readonly number[]; sole: Point }> {
  const [left, top, wide, high, west, north] = boxes[drawing];
  return { box: [left * step, top * step, wide * step, high * step], sole: [x - west * step, y - north * step] };
}
