import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { CELL_HEIGHT, SAID, SAYS, type Cell, type Legend, type Said } from '../art/legend';

/** Pixels between two texts on the sheet, so that neither shines into the other. */
const GAP = 6;
/** The page's own faces, as style sheets name them. */
export type Faces = Readonly<Record<typeof SAYS[Said]['face'], string>>;
const WEIGHTS = { plain: 500, serif: 700 } as const satisfies Readonly<Record<keyof Faces, number>>;
export type Sayings = Readonly<Record<Said, string>>;

const fontOf = (face: keyof Faces, size: number, faces: Faces) => `${WEIGHTS[face]} ${size}px ${faces[face]}`;

/** Writes all of it on a sheet, in the page's own faces and as large as a canvas with so many pixels on its shorter side shows it. */
export function drawLegend(sayings: Sayings, faces: Faces, short: number): Omit<Legend, 'sheet'> & Readonly<{ sheet: HTMLCanvasElement | null }> {
  const lines = new Map<string, string>(SAID.map((said) => [said, sayings[said]]));
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return { sheet: null, lines, cells: new Map() };
  let [x, y, row, widest] = [0, 0, 0, 0];
  const most = Math.max(1024, Math.ceil(short * 0.9));
  const written = SAID.map((said) => {
    const { face, size: share, spread } = SAYS[said];
    const size = Math.round(share * short);
    const [font, apart, signs] = [fontOf(face, size, faces), spread * size, Array.from(sayings[said])];
    context.font = font;
    const width = Math.ceil(signs.reduce((sum, sign) => sum + context.measureText(sign).width + apart, -apart));
    const height = Math.ceil(size * CELL_HEIGHT);
    if (x + width > most && x > 0) [x, y, row] = [0, y + row + GAP, 0];
    const cell: Cell = { x, y, width, height };
    [x, row, widest] = [x + width + GAP, Math.max(row, height), Math.max(widest, x + width)];
    return { said, signs, font, apart, cell };
  });
  const { canvas } = context;
  [canvas.width, canvas.height] = [widest, y + row];
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#fff';
  for (const { signs, font, apart, cell } of written) {
    context.font = font;
    // A line stands in the middle of its cell by what is seen of it. Fonts differ in where they put their baseline.
    const { actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = context.measureText(signs.join(''));
    let at = cell.x;
    for (const sign of signs) {
      context.fillText(sign, at, cell.y + (cell.height + above - below) / 2);
      at += context.measureText(sign).width + apart;
    }
  }
  return { sheet: canvas, lines, cells: new Map(written.map(({ said, cell }) => [said as string, cell])) };
}

/** Fetches the letters that a legend takes from the page's fonts. Those that cannot be had are replaced by the system's, as everywhere on the page. */
export const lettersFor = (sayings: Sayings, faces: Faces) => Promise.allSettled((['plain', 'serif'] as const).map((face) => (
  document.fonts.load(fontOf(face, 100, faces), SAID.filter((said) => SAYS[said].face === face).map((said) => sayings[said]).join(''))
)));

/** Writes what the login says, once for each language and size of the screen. `onWritten` gets it once the letters are there. */
export function createLegend(life: Lifetime, onWritten: (legend: Legend) => void) {
  let writing = life.child();
  let written = '';
  return {
    /** Has it written again for a map that begins anew. */
    forget() { written = ''; },
    write(sayings: Sayings, faces: Faces, short: number) {
      const key = JSON.stringify([sayings, faces, short]);
      if (key === written) return;
      written = key;
      writing.close();
      writing = life.child();
      writing.await(Effect.promise(() => lettersFor(sayings, faces)), () => {
        const { sheet, ...rest } = drawLegend(sayings, faces, short);
        if (!sheet) onWritten({ ...rest, sheet });
        else writing.await(Effect.promise(() => createImageBitmap(sheet)), (outcome) => { if (outcome.kind === 'succeeded') onWritten({ ...rest, sheet: outcome.value }); });
      });
    },
  };
}
