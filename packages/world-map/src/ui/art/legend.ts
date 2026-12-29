/**
 * What the login says in the reader's language, beside its own English: the names of the five senses once they are found, the language itself, and where it leads. Also how large the signs are where they stand
 * largest: `size` in shares of the shorter side of the canvas, and `spread` how far apart they are, in shares of that. Small type is in the plain face of the page. Only the name of the destination, which is large
 * enough for it, is in the page's serif.
 */
export const SAYS = {
  touch: { face: 'plain', size: .038, spread: .06 }, sight: { face: 'plain', size: .038, spread: .06 }, hearing: { face: 'plain', size: .038, spread: .06 },
  taste: { face: 'plain', size: .038, spread: .06 }, smell: { face: 'plain', size: .038, spread: .06 },
  language: { face: 'plain', size: .044, spread: .08 }, destination: { face: 'serif', size: .165, spread: .16 },
} as const;
export type Said = keyof typeof SAYS;
export const SAID = Object.keys(SAYS) as readonly Said[];

/** How high a line of letters is on the sheet, in sizes of these. */
export const CELL_HEIGHT = 1.16;
/** Where a text lies on the sheet, in pixels from its north-west corner. */
export type Cell = Readonly<{ x: number; y: number; width: number; height: number }>;
/** All that the login says in one of the reader's languages: the texts as they are, and a sheet on which the page has written them, whose red channel tells what the letters cover. */
export type Legend = Readonly<{ sheet: ImageBitmap | null; lines: ReadonlyMap<string, string>; cells: ReadonlyMap<string, Cell> }>;
