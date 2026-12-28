import type { Point } from '@daoyuan/world-map/atlas';

/**
 * A face of its own for the login: every letter is one thread laid round pegs, so all of its bends are parts of circles. It is measured in heights of a capital, from the foot of the
 * letter's left stem. Shaders work out how far a pixel is from the middle of the nearest stroke, which keeps it sharp at every size.
 */
type Stroke = Readonly<{ from: Point; to: Point }> | Readonly<{ round: Point; radius: number; /** In degrees, against the clock from the east. */ turns: readonly [from: number, to: number] }>;
type Letter = Readonly<{ wide: number; strokes: readonly Stroke[] }>;

const line = (...points: readonly Point[]): Stroke[] => points.slice(1).map((to, index) => ({ from: points[index], to }));
const bend = (x: number, y: number, radius: number, from: number, to: number): Stroke => ({ round: [x, y], radius, turns: [from, to] });

export const ALPHABET = {
  A: { wide: .74, strokes: [...line([0, 0], [0, .63]), bend(.37, .63, .37, 0, 180), ...line([.74, .63], [.74, 0]), ...line([0, .33], [.74, .33])] },
  C: { wide: .64, strokes: [...line([.64, 1], [.32, 1]), bend(.32, .68, .32, 90, 180), ...line([0, .68], [0, .32]), bend(.32, .32, .32, 180, 270), ...line([.32, 0], [.64, 0])] },
  D: { wide: .7, strokes: [...line([.36, 1], [0, 1], [0, 0], [.36, 0]), bend(.36, .66, .34, 0, 90), ...line([.7, .66], [.7, .34]), bend(.36, .34, .34, 270, 360)] },
  E: { wide: .6, strokes: [...line([.6, 1], [.26, 1]), bend(.26, .74, .26, 90, 180), ...line([0, .74], [0, .26]), bend(.26, .26, .26, 180, 270), ...line([.26, 0], [.6, 0]), ...line([0, .5], [.5, .5])] },
  G: { wide: .68, strokes: [...line([.62, 1], [.32, 1]), bend(.32, .68, .32, 90, 180), ...line([0, .68], [0, .32]), bend(.32, .32, .32, 180, 270), ...line([.32, 0], [.68, 0], [.68, .46], [.42, .46])] },
  H: { wide: .7, strokes: [...line([0, 0], [0, 1]), ...line([.7, 0], [.7, 1]), ...line([0, .5], [.7, .5])] },
  I: { wide: 0, strokes: line([0, 0], [0, 1]) },
  L: { wide: .54, strokes: [...line([0, 1], [0, .24]), bend(.24, .24, .24, 180, 270), ...line([.24, 0], [.54, 0])] },
  M: { wide: .92, strokes: [...line([0, 0], [0, .77]), bend(.23, .77, .23, 0, 180), ...line([.46, .77], [.46, .2]), bend(.69, .77, .23, 0, 180), ...line([.92, .77], [.92, 0])] },
  N: { wide: .7, strokes: line([0, 0], [0, 1], [.7, 0], [.7, 1]) },
  O: { wide: .76, strokes: [bend(.38, .62, .38, 0, 180), ...line([0, .62], [0, .38]), bend(.38, .38, .38, 180, 360), ...line([.76, .38], [.76, .62])] },
  R: { wide: .66, strokes: [...line([0, 0], [0, 1], [.4, 1]), bend(.4, .74, .26, -90, 90), ...line([.4, .48], [0, .48]), ...line([.34, .48], [.66, 0])] },
  S: { wide: .62, strokes: [...line([.58, 1], [.25, 1]), bend(.25, .75, .25, 90, 270), ...line([.25, .5], [.37, .5]), bend(.37, .25, .25, -90, 90), ...line([.37, 0], [.02, 0])] },
  T: { wide: .7, strokes: [...line([0, 1], [.7, 1]), ...line([.35, 1], [.35, 0])] },
  U: { wide: .7, strokes: [...line([0, 1], [0, .35]), bend(.35, .35, .35, 180, 360), ...line([.7, .35], [.7, 1])] },
} as const satisfies Readonly<Record<string, Letter>>;
export type Capital = keyof typeof ALPHABET;
export const CAPITALS = Object.keys(ALPHABET) as readonly Capital[];

/** Half the breadth of a stroke. */
export const THICK = .095;
/** The air between two letters, and that between two words. */
const [AIR, WORDS] = [.4, .84] as const;

/** Where each letter of a line begins, from the left end of the line, and how long that is, stroke ends included. */
export function setLine(text: string): Readonly<{ letters: readonly Readonly<{ capital: Capital; at: number }>[]; long: number }> {
  const letters: { capital: Capital; at: number }[] = [];
  let at = THICK;
  let last = 0;
  for (const sign of text) {
    if (sign === ' ') {
      at += WORDS - AIR;
      continue;
    }
    const capital = sign as Capital;
    letters.push({ capital, at });
    last = at + ALPHABET[capital].wide;
    at = last + AIR;
  }
  return { letters, long: last + THICK };
}

/**
 * The strokes of all letters as rows of four numbers, two rows a stroke: the ends of a line and nothing, or the middle and the radius of a bend, then the way from there to the middle of the
 * bend and the sine and the cosine of half its turn. `begins` says which stroke each letter begins with, and one more where the last ends.
 */
export function strokeTable() {
  const rows: (readonly number[])[] = [];
  const begins = [0];
  for (const capital of CAPITALS) {
    for (const stroke of ALPHABET[capital].strokes as readonly Stroke[]) {
      if ('from' in stroke) rows.push([...stroke.from, ...stroke.to], [0, 0, 0, 0]);
      else {
        const [middle, half] = [stroke.turns[0] + stroke.turns[1], stroke.turns[1] - stroke.turns[0]].map((turn) => turn * Math.PI / 360);
        rows.push([...stroke.round, stroke.radius, 1], [Math.cos(middle), Math.sin(middle), Math.sin(half), Math.cos(half)]);
      }
    }
    begins.push(rows.length / 2);
  }
  return { rows, begins };
}
