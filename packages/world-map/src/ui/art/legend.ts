import { CAPITALS } from './thread-type';

/**
 * What the login says, and how high its letters stand, in shares of the shorter side of the canvas: `size` for letters that the page writes with its own fonts, `drawn` for those of
 * `thread-type.ts`, and how far apart the first are, in shares of their size.
 */
export const SAYS = {
  motto: { size: .04, drawn: .02, spread: .62 },
  // As large as the ring allows that is tied round them.
  sight: { size: .12, drawn: .042, spread: 0 }, hearing: { size: .12, drawn: .033, spread: 0 }, taste: { size: .12, drawn: .038, spread: 0 },
  smell: { size: .12, drawn: .034, spread: 0 }, touch: { size: .12, drawn: .031, spread: 0 },
  bound: { size: .024, drawn: .0155, spread: .9 }, destination: { size: .172, drawn: .09, spread: .18 },
  tongue: { size: .024, drawn: .0155, spread: .5 }, language: { size: .024, drawn: .0155, spread: .5 },
} as const;
export type Said = keyof typeof SAYS;
export const SAID = Object.keys(SAYS) as readonly Said[];

/** Whether the drawn letters can write it. All else is written by the page. */
export const isDrawn = (text: string) => Array.from(text.toUpperCase()).every((sign) => sign === ' ' || CAPITALS.some((capital) => capital === sign));

/** How high a line of the page's letters is on the sheet, in sizes of these. */
export const CELL_HEIGHT = 1.16;
/** Where a text lies on the sheet, in pixels from its north-west corner. */
export type Cell = Readonly<{ x: number; y: number; width: number; height: number }>;
/** All that the login says in one language: in drawn letters, or on a sheet whose red channel tells what the letters of the page cover. */
export type Legend = Readonly<{ sheet: ImageBitmap | null; lines: ReadonlyMap<string, string>; cells: ReadonlyMap<string, Cell> }>;
