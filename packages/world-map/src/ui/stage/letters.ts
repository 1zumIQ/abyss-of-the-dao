import type { Lettering } from './contract';
import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { heavier } from '../render/lettering';
import type { Size } from './labels';

/** The longest row of the sheet, in pixels. */
const SHEET = 2048;
/** How a name is written: with which letters, how far apart, how high its line is and how far that is from its label's corner; all lengths in CSS pixels. */
type Hand = Readonly<{ weight: string; size: number; family: string; spacing: number; line: number; aside: number; above: number }>;
/** The shadow that keeps letters legible on the painting: how blurred, how far down and how strong each layer of it is. The deeper one is that of a land's larger name. */
const SHADOWS = {
  place: [[2, 0, 1], [4, 0, 1], [6, 1, 1], [12, 0, 0.7]],
  land: [[2, 0, 1], [5, 0, 1], [4, 1, 1], [16, 0, 0.9]],
} as const;
/** The room around a name that its shadow needs, in CSS pixels. */
const ROOM = { place: 15, land: 21 } as const;
/** The weight of the chosen place's name. */
const HEAVIER = '700';

const handOf = (label: Element): Hand => {
  const { fontWeight, fontSize, fontFamily, letterSpacing, lineHeight, paddingLeft, paddingTop } = getComputedStyle(label);
  return { weight: fontWeight, size: parseFloat(fontSize), family: fontFamily, spacing: parseFloat(letterSpacing) || 0, line: parseFloat(lineHeight), aside: parseFloat(paddingLeft), above: parseFloat(paddingTop) };
};
const fontOf = ({ size, family }: Hand, weight: string) => `${weight} ${size}px ${family}`;

/** A name to be written: whose it is, and the label that it fills. */
export type Named = Readonly<{ id: string; kind: keyof typeof ROOM; element: HTMLElement; size: Size }>;

/** The rows of the sheet from there on, which hold names of one kind. */
type Band = Readonly<{ kind: Named['kind']; from: number }>;

/** Puts what the letters on a sheet cover into red, and their shadow into green. */
function shaded(letters: CanvasRenderingContext2D, bands: readonly Band[], ratio: number): HTMLCanvasElement {
  const { canvas: written } = letters;
  const { width, height } = written;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  context.fillRect(0, 0, width, height);
  for (const [index, { kind, from }] of bands.entries()) {
    const down = (bands[index + 1]?.from ?? height) - from;
    context.save();
    context.beginPath();
    context.rect(0, from, width, down);
    context.clip();
    for (const [blur, fall, strength] of SHADOWS[kind]) {
      // The letters themselves are drawn far above the sheet, so only their shadow falls on it.
      context.shadowColor = `rgb(0 255 0 / ${strength})`;
      context.shadowBlur = blur * ratio;
      context.shadowOffsetY = fall * ratio + height * 2;
      context.drawImage(written, 0, from, width, down, 0, from - height * 2, width, down);
    }
    context.restore();
  }
  letters.setTransform(1, 0, 0, 1, 0, 0);
  letters.globalCompositeOperation = 'source-in';
  letters.fillStyle = '#f00';
  letters.fillRect(0, 0, width, height);
  context.globalCompositeOperation = 'lighter';
  context.drawImage(written, 0, 0);
  return canvas;
}

/**
 * Writes the names of the map with the page's own letters, once for each size of them, on a sheet that the map takes them from. The page's
 * stylesheet says how they are written. `onWritten` gets the sheet, once the letters are there.
 */
export function createLetters(life: Lifetime, onWritten: (lettering: Lettering) => void) {
  let writing = life.child();
  let written = '';

  function draw(names: readonly Named[], hands: ReadonlyMap<Named['kind'], Hand>, ratio: number, context: CanvasRenderingContext2D) {
    const bands: Band[] = [];
    const cells = new Map<string, Readonly<{ x: number; y: number; room: number }>>();
    const works: { name: Named; hand: Hand; weight: string; x: number; y: number }[] = [];
    let [x, y, row] = [0, 0, 0];
    for (const name of names) {
      const [hand, room] = [hands.get(name.kind), ROOM[name.kind]];
      if (!hand) continue;
      if (bands.at(-1)?.kind !== name.kind) {
        [x, y, row] = [0, y + row, 0];
        bands.push({ kind: name.kind, from: y });
      }
      for (const [key, weight] of name.kind === 'place' ? [[name.id, hand.weight], [heavier(name.id), HEAVIER]] : [[name.id, hand.weight]]) {
        const [across, down] = [name.size.width, name.size.height].map((side) => Math.ceil((side + room * 2) * ratio) + 1);
        if (x + across > SHEET) [x, y, row] = [0, y + row, 0];
        cells.set(key, { x, y, room });
        works.push({ name, hand, weight, x: x / ratio + room, y: y / ratio + room });
        [x, row] = [x + across, Math.max(row, down)];
      }
    }
    const { canvas } = context;
    [canvas.width, canvas.height] = [SHEET, y + row];
    context.scale(ratio, ratio);
    context.fillStyle = '#f7f0de';
    for (const { name: { element }, hand, weight, x: west, y: north } of works) {
      context.font = fontOf(hand, weight);
      const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = context.measureText('');
      const baseline = north + hand.above + (hand.line - Math.round(ascent) - Math.round(descent)) / 2 + Math.round(ascent);
      let at = west + hand.aside;
      for (const letter of element.textContent) {
        context.fillText(letter, at, baseline);
        at += context.measureText(letter).width + hand.spacing;
      }
    }
    writing.await(Effect.promise(() => createImageBitmap(shaded(context, bands, ratio))), (outcome) => {
      if (outcome.kind === 'succeeded') onWritten({ sheet: outcome.value, ratio, cells });
    });
  }

  return {
    /** Forgets what was written, so that it is written again for a map that begins anew. */
    forget() { written = ''; },
    /** Writes them anew where their letters have changed. */
    write(names: readonly Named[], ratio: number) {
      const context = document.createElement('canvas').getContext('2d');
      if (!context) return;
      const hands = new Map(names.map(({ kind, element }) => [kind, element] as const).reverse());
      const drawn = new Map([...hands].map(([kind, element]) => [kind, handOf(element)]));
      const key = JSON.stringify([ratio, ...drawn]);
      if (key === written) return;
      written = key;
      writing.close();
      writing = life.child();
      const text = names.map(({ element }) => element.textContent).join('');
      const fonts = [...drawn.values()].flatMap((hand) => [hand.weight, HEAVIER].map((weight) => fontOf(hand, weight)));
      // Letters that cannot be loaded are replaced by those of the system, as everywhere on the page.
      writing.await(Effect.promise(() => Promise.allSettled(fonts.map((font) => document.fonts.load(font, text)))), () => { draw(names, drawn, ratio, context); });
    },
  };
}
