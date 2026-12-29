import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { CELL_HEIGHT, SAID, SAYS, type Said } from '../art/legend';
import { isDrawn } from '../art/login-type';
import type { Legend } from './contract';
import { createWriting, lettersOf } from './writing';

/** So long the screen has to keep its size before the texts are written for it. While a window is dragged it has another one with every frame. */
const SETTLES_AFTER = '200 millis';
/** Pixels between two texts on the sheet, so that neither shines into the other. */
const GAP = 6;
/** The page's own faces, as style sheets name them. */
export type Faces = Readonly<Record<typeof SAYS[Said]['face'], string>>;
const WEIGHTS = { plain: 500, serif: 700 } as const satisfies Readonly<Record<keyof Faces, number>>;
export type Sayings = Readonly<Record<Said, string>>;

const fontOf = (face: keyof Faces, size: number, faces: Faces) => `${WEIGHTS[face]} ${size}px ${faces[face]}`;

/** What the page has to write. The rest is in letters that [the login draws by itself](../art/login-type.ts). */
const writtenOf = (sayings: Sayings) => SAID.filter((said) => !isDrawn(sayings[said]));

/** Writes on a sheet what the login cannot, in the page's own faces and as large as a canvas with so many pixels on its shorter side shows it. */
export function drawLegend(sayings: Sayings, faces: Faces, short: number): Omit<Legend, 'sheet' | 'lines'> & Readonly<{ canvas: HTMLCanvasElement }> | undefined {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  let [x, y, row, widest] = [0, 0, 0, 0];
  const most = Math.max(1024, Math.ceil(short * 0.9));
  const written = writtenOf(sayings).map((said) => {
    const { face, size: share, spread } = SAYS[said];
    const size = Math.round(share * short);
    const [font, apart, signs] = [fontOf(face, size, faces), spread * size, Array.from(sayings[said])];
    context.font = font;
    const width = Math.ceil(signs.reduce((sum, sign) => sum + context.measureText(sign).width + apart, -apart));
    const height = Math.ceil(size * CELL_HEIGHT);
    if (x + width > most && x > 0) [x, y, row] = [0, y + row + GAP, 0];
    const cell = { x, y, width, height };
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
  return { canvas, cells: new Map(written.map(({ said, cell }) => [said as string, cell])) };
}

/** Fetches the letters that a legend takes from the page's fonts. */
const lettersFor = (sayings: Sayings, faces: Faces) => lettersOf(writtenOf(sayings).map((said) => [fontOf(SAYS[said].face, 100, faces), sayings[said]] as const));

/** Writes what the login says, once for each language and size of the screen. `onWritten` gets it once the letters are there. */
export function createLegend(life: Lifetime, onWritten: (legend: Legend) => void) {
  const writing = createWriting(life);
  return {
    forget: writing.forget,
    write(sayings: Sayings, faces: Faces, short: number) {
      writing.write(JSON.stringify([sayings, faces, short]), Effect.sleep(SETTLES_AFTER).pipe(Effect.andThen(Effect.promise(() => lettersFor(sayings, faces)))), () => {
        const drawn = drawLegend(sayings, faces, short);
        return drawn && { canvas: drawn.canvas, send: (sheet) => { onWritten({ sheet, lines: new Map(SAID.map((said) => [said, sayings[said]])), cells: drawn.cells }); } };
      });
    },
  };
}
