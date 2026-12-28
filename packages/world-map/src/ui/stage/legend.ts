import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { isDrawn, SAID, SAYS, type Cell, type Legend, type Said } from '../art/legend';

/** Pixels between two texts on the sheet, so that neither shines into the other. */
const GAP = 6;
const WEIGHT = 700;
/** How high a cell is, in sizes of its letters. */
export const CELL_HEIGHT = 1.16;
export type Sayings = Readonly<Record<Said, string>>;

/** Lays out what the drawn letters cannot say on a sheet, in the page's own font and as large as a canvas with so many pixels on its shorter side shows it. */
export function drawLegend(sayings: Sayings, family: string, short: number): Omit<Legend, 'sheet'> & Readonly<{ sheet: HTMLCanvasElement | null }> {
  const lines = new Map<string, string>();
  const written: { said: Said; text: string; size: number; cell: Cell }[] = [];
  const context = document.createElement('canvas').getContext('2d');
  let [x, y, row, widest] = [0, 0, 0, 0];
  const most = Math.max(1024, Math.ceil(short * 0.9));
  for (const said of SAID) {
    const text = sayings[said];
    if (isDrawn(text) || !context) {
      lines.set(said, text.toUpperCase());
      continue;
    }
    const size = Math.round(SAYS[said].size * short);
    const apart = SAYS[said].spread * size;
    context.font = `${WEIGHT} ${size}px ${family}`;
    const width = Math.ceil(Array.from(text).reduce((sum, sign) => sum + context.measureText(sign).width + apart, -apart));
    const height = Math.ceil(size * CELL_HEIGHT);
    if (x + width > most && x > 0) [x, y, row] = [0, y + row + GAP, 0];
    written.push({ said, text, size, cell: { x, y, width, height } });
    [x, row, widest] = [x + width + GAP, Math.max(row, height), Math.max(widest, x + width)];
  }
  const cells = new Map(written.map(({ said, cell }) => [said as string, cell]));
  if (!context || written.length === 0) return { sheet: null, lines, cells };
  const { canvas } = context;
  [canvas.width, canvas.height] = [widest, y + row];
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#fff';
  for (const { said, text, size, cell } of written) {
    context.font = `${WEIGHT} ${size}px ${family}`;
    let at = cell.x;
    for (const sign of text) {
      const { width, actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = context.measureText(sign);
      // A sign stands in the middle of its line by what is seen of it. Fonts differ in where they put their baseline.
      context.fillText(sign, at, cell.y + (cell.height + above - below) / 2);
      at += width + SAYS[said].spread * size;
    }
  }
  return { sheet: canvas, lines, cells };
}

/** Fetches the letters that a legend takes from a font. */
export const lettersFor = (sayings: Sayings, family: string) => document.fonts.load(`${WEIGHT} 100px ${family}`, SAID.map((said) => sayings[said]).filter((text) => !isDrawn(text)).join(''));

/** Writes what the login says, once for each language and size of the screen. `onWritten` gets it once the letters are there. */
export function createLegend(life: Lifetime, onWritten: (legend: Legend) => void) {
  let writing = life.child();
  let written = '';
  return {
    /** Has it written again for a map that begins anew. */
    forget() { written = ''; },
    write(sayings: Sayings, family: string, short: number) {
      const key = JSON.stringify([sayings, family, short]);
      if (key === written) return;
      written = key;
      writing.close();
      writing = life.child();
      // Letters that cannot be loaded are replaced by those of the system, as everywhere on the page.
      writing.await(Effect.promise(() => Promise.allSettled([lettersFor(sayings, family)])), () => {
        const { sheet, ...rest } = drawLegend(sayings, family, short);
        if (!sheet) onWritten({ ...rest, sheet });
        else writing.await(Effect.promise(() => createImageBitmap(sheet)), (outcome) => { if (outcome.kind === 'succeeded') onWritten({ ...rest, sheet: outcome.value }); });
      });
    },
  };
}
