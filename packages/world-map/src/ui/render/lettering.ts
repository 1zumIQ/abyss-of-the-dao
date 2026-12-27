/** The names as the page has drawn them, all on one sheet: each with some room around it for its shadow, and those of places in heavier letters as well, for the chosen one. */
export type Lettering = Readonly<{
  sheet: ImageBitmap;
  /** Pixels of the sheet to a CSS pixel. */
  ratio: number;
  /** The north-west corner of each, in pixels of the sheet, and the room around it, in CSS pixels. */
  cells: ReadonlyMap<string, Readonly<{ x: number; y: number; room: number }>>;
}>;
/** What the heavier letters of a name are called there. */
export const heavier = (id: string) => `${id} heavier`;
