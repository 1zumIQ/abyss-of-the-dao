import type { SHEETS } from '@daoyuan/world-map/ui/tooling';

/** What the map knows of a film, as `bake.ts` tells it. */
export type Film = Readonly<{
  name: 'breach' | 'dive';
  /**
   * The middle of the ground on which it lies, in map units from where the Kun crosses the water: to the east, and up
   * the picture. And its width and height.
   */
  ground: readonly [east: number, up: number, width: number, height: number];
  /** When it begins, in seconds after the press, and how many pictures it shows in one. */
  begins: number;
  pace: number;
  /** The pixels of its sheets, and where on them each part stands, in shares of that. */
  size: readonly [width: number, height: number];
  parts: typeof SHEETS['water'];
  /**
   * The farthest from the edge of what is before the Kun that is told, and the farthest that water is told to go until
   * the next picture, in map units.
   */
  edge: number;
  reach: number;
  /** The plain sea on which it is drawn: red, green and blue, of 255. */
  plain: readonly number[];
  /** Where the server has what `coast.py` has worked out. */
  coast: string;
  /** Whether nothing is drawn but the bare form of the sea, lit like clay. */
  bare: boolean;
}>;

/** A part of a picture, in pixels. */
export type Rectangle = readonly [left: number, top: number, width: number, height: number];
/** Where a part of a sheet stands. */
export const partOf = ({ size: [width, height], parts }: Film, part: keyof Film['parts']): Rectangle => {
  const [x, y, wide, high] = parts[part];
  return [Math.round(x * width), Math.round(y * height), Math.round(wide * width), Math.round(high * height)];
};
/** The groups of eight by eight pixels in which a kernel goes over it. */
export const groupsOf = ([, , width, height]: Rectangle) => [Math.ceil(width / 8), Math.ceil(height / 8)] as const;
