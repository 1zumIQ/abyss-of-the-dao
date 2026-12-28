import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, studied, under } from './ground';

/** The turf between the third rib and the pale path in 陨圣乱墟, on the view that was painted over, 48 pixels to a map unit. */
const [wide, high, scale] = [1536, 1024, 48];
const ribs = studied([5643, 155 + high / scale], [0, 0], scale);
/** The near front paw of the coffer. Everything that happens is measured from here in map units, to the right and up. */
const FOOT = ribs(624, 692);

export const CHEST = {
  place: 'yunsheng', meantFrom: 26, foot: FOOT, bed: under([ribs(0, 0), ribs(wide, high)]),
  /** The coffer with the boots that stick out of it, and the elder sister who waits beside them. */
  ...outlineOf([
    [-1.3, 0], [-1.3, 2.4], [-.5, 3.05], [1.9, 3.35], [2.6, 2.5], [2.9, .9], [2.3, -.25], [0, -.35],
  ].map(([x, y]): Point => [FOOT[0] + x, FOOT[1] + y])),
  /** Where she waits, where she takes hold of the boots, and where her little sister comes down. */
  waits: 4.3, pulls: 1.85, lands: 6.75,
  /** The coins that lead up to it, in the order in which one finds them, and the gap out of which they come. */
  trail: [[6.6, -.36], [5.55, -.2], [4.35, -.42], [3.6, -.14], [2.95, .12]], gap: [1.35, 1.78],
} as const;

/** Where a run of drawings begins on its sheet, and how many there are. */
export type Run = Readonly<{ from: number; count: number }>;
/** Runs lie one after the other in the order in which they are listed. */
function following<Name extends string>(counts: Readonly<Record<Name, number>>) {
  let from = 0;
  return Object.fromEntries(Object.entries<number>(counts).map(([name, count]) => {
    const run: Run = { from, count };
    from += count;
    return [name, run];
  })) as Readonly<Record<Name, Run>>;
}

/** Drawings of the chest, 36 pixels to a map unit. The foot is the spot on the ground in each cell, from its north-west corner. */
export const CHEST_SHEET = {
  scale: 36,
  coffer: {
    cell: [160, 136], foot: [49, 128], grid: [16, 12],
    runs: following({ rest: 16, coin: 13, slurp: 3, kick: 12, heave: 38, rise: 3, swell: 15, gasp: 13, lick: 25, bait: 1, lift: 13, lean: 12, bite: 28 }),
  },
  people: {
    cell: [124, 128], foot: [64, 120], grid: [16, 9],
    /** How high above that spot the middle of someone in the air lies, in map units. */
    airborne: .8,
    runs: following({ idle: 12, stroll: 12, leave: 20, gust: 16, back: 13, halt: 2, sigh: 11, tumble: 11, dizzy: 16, notice: 12, dash: 12 }),
  },
  /** What a quiet map shows, in cells of the coffer: the boots that swing, the toes that prick up, the sister who waits, and last the grass before the paws. */
  quiet: { grid: [8, 4], runs: following({ rest: 16, toes: 2, idle: 12, fringe: 1 }) },
} as const;
