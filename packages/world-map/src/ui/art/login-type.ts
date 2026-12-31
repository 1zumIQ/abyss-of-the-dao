import type { Point } from '@daoyuan/world-map/atlas';

/**
 * The face of the login: tall narrow letters of one even stroke, squared, with every corner rounded alike. It is measured in heights of a capital, from the foot of the middle of a letter's left stroke. A shader
 * finds how far a pixel is from the nearest stroke, which keeps every letter sharp while it flies past.
 */
type Bend = Readonly<{ round: Point; /** In degrees, against the clock from the east. A corner turns by a quarter. */ from: number }>;
type Stroke = readonly [from: Point, to: Point] | Bend;
type Letter = Readonly<{ wide: number; strokes: readonly Stroke[] }>;

/** How high small letters stand and how wide most of them are, how far some hang down, and the radius of a corner. */
const [SMALL, WIDE, DEEP, CORNER] = [.75, .45, -.27, .15] as const;

const line = (...points: readonly Point[]): Stroke[] => points.slice(1).map((to, index) => [points[index], to]);
/** A stroke that runs level and upright by turns, with a round corner at each turn. */
function run(...points: readonly Point[]): Stroke[] {
  const ways = points.slice(1).map(([x, y], index): Point => [Math.sign(x - points[index][0]), Math.sign(y - points[index][1])]);
  const strokes: Stroke[] = [];
  let begins = points[0];
  points.slice(1).forEach(([x, y], index) => {
    const [way, next] = [ways[index], ways.at(index + 1)];
    if (!next || index === ways.length - 1) {
      strokes.push([begins, [x, y]]);
      return;
    }
    strokes.push([begins, [x - CORNER * way[0], y - CORNER * way[1]]]);
    const turn = (to: Point) => Math.round(Math.atan2(to[1], to[0]) * 180 / Math.PI);
    // Its first spot as the middle of the bend sees it lies against the next way, and its last one along this way.
    const left = way[0] * next[1] - way[1] * next[0] > 0;
    strokes.push({ round: [x + CORNER * (next[0] - way[0]), y + CORNER * (next[1] - way[1])], from: left ? turn([-next[0], -next[1]]) : turn(way) });
    begins = [x + CORNER * next[0], y + CORNER * next[1]];
  });
  return strokes;
}
const stem = (x: number, top: number, foot = 0) => line([x, top], [x, foot]);
/** The shoulder of n, m and h, with the stem on which it comes down. */
const shoulder = (from: number, wide: number) => run([from, SMALL], [from + wide, SMALL], [from + wide, 0]);

const FACE: Readonly<Record<string, Letter>> = {
  D: { wide: .48, strokes: [...stem(0, 1), ...run([0, 1], [.48, 1], [.48, 0], [0, 0])] },
  E: { wide: .44, strokes: [...run([.44, 1], [0, 1], [0, 0], [.44, 0]), ...line([0, .52], [.4, .52])] },
  H: { wide: .5, strokes: [...stem(0, 1), ...stem(.5, 1), ...line([0, .52], [.5, .52])] },
  K: { wide: .48, strokes: [...stem(0, 1), ...line([.45, 1], [0, .4]), ...line([.16, .61], [.48, 0])] },
  L: { wide: .44, strokes: run([0, 1], [0, 0], [.44, 0]) },
  O: { wide: .5, strokes: run([.25, 0], [0, 0], [0, 1], [.5, 1], [.5, 0], [.25, 0]) },
  S: { wide: .47, strokes: run([.45, 1], [0, 1], [0, .52], [.47, .52], [.47, 0], [.01, 0]) },
  T: { wide: .52, strokes: [...line([0, 1], [.52, 1]), ...stem(.26, 1)] },
  a: { wide: WIDE, strokes: run([.03, SMALL], [WIDE, SMALL], [WIDE, 0], [0, 0], [0, .41], [WIDE, .41]) },
  c: { wide: .42, strokes: run([.42, SMALL], [0, SMALL], [0, 0], [.42, 0]) },
  e: { wide: WIDE, strokes: run([.43, 0], [0, 0], [0, SMALL], [WIDE, SMALL], [WIDE, .36], [0, .36]) },
  g: { wide: WIDE, strokes: [...run([WIDE, SMALL], [0, SMALL], [0, 0], [WIDE, 0]), ...run([WIDE, SMALL], [WIDE, DEEP], [.02, DEEP])] },
  h: { wide: WIDE, strokes: [...stem(0, 1), ...shoulder(0, WIDE)] },
  i: { wide: 0, strokes: [...stem(0, SMALL), ...line([0, .985], [0, 1.005])] },
  k: { wide: .42, strokes: [...stem(0, 1), ...line([.39, SMALL], [0, .3]), ...line([.14, .465], [.42, 0])] },
  l: { wide: 0, strokes: stem(0, 1) },
  m: { wide: .76, strokes: [...stem(0, SMALL), ...shoulder(0, .38), ...shoulder(.38, .38)] },
  n: { wide: WIDE, strokes: [...stem(0, SMALL), ...shoulder(0, WIDE)] },
  o: { wide: WIDE, strokes: run([.22, 0], [0, 0], [0, SMALL], [WIDE, SMALL], [WIDE, 0], [.22, 0]) },
  r: { wide: .33, strokes: [...stem(0, SMALL), ...run([0, SMALL], [.33, SMALL], [.33, .54])] },
  s: { wide: .42, strokes: run([.4, SMALL], [0, SMALL], [0, .395], [.42, .395], [.42, 0], [.01, 0]) },
  t: { wide: .36, strokes: [...run([.1, 1], [.1, 0], [.36, 0]), ...line([-.03, SMALL], [.35, SMALL])] },
  u: { wide: WIDE, strokes: [...run([0, SMALL], [0, 0], [WIDE, 0]), ...stem(WIDE, SMALL)] },
  /** What stands in a disc whose sense was found. */
  '✓': { wide: .84, strokes: line([0, .46], [.3, .12], [.84, .88]) },
};
const SIGNS = Object.keys(FACE);
/** Whether the face has all letters of a text. Everything else is written by the page. */
export const isDrawn = (text: string) => Array.from(text).every((sign) => sign === ' ' || sign in FACE);

/** Pairs whose shapes leave more air between them than others. */
const CLOSER: Readonly<Record<string, number>> = { To: .1, Ta: .1, rt: .1, St: .03, ta: .03, Li: .04, ke: .04 };

/** Where each letter of a line begins, by its number in the face, and how long the line is from the middle of its first stroke to that of its last. All in heights of a capital, with so much air between two letters and between two words. */
export function setLine(text: string, air: number, words = air * 2.1): Readonly<{ letters: readonly Readonly<{ letter: number; at: number }>[]; long: number }> {
  const letters: { letter: number; at: number }[] = [];
  let [at, last] = [0, 0];
  Array.from(text).forEach((sign, index) => {
    if (sign === ' ') {
      at += words - air;
      return;
    }
    at -= CLOSER[text.slice(index - 1, index + 1)] ?? 0;
    letters.push({ letter: SIGNS.indexOf(sign), at });
    last = at + FACE[sign].wide;
    at = last + air;
  });
  return { letters, long: last };
}

/**
 * The strokes of all letters as rows of four numbers: the ends of a line, or the middle of a bend with its radius and the way from there to the middle of its quarter, as a number below -1 that holds its angle.
 * `begins` says which stroke each letter begins with, and one more where the last ends.
 */
export function strokeTable() {
  const rows: (readonly [number, number, number, number])[] = [];
  const begins = [0];
  for (const { strokes } of Object.values(FACE)) {
    for (const stroke of strokes) rows.push('round' in stroke ? [...stroke.round, CORNER, -10 - (stroke.from + 45) * Math.PI / 180] : [...stroke[0], ...stroke[1]]);
    begins.push(rows.length);
  }
  return { rows, begins };
}
