import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { BOTTLE } from '../art/bottle';
import { clamp, mix, sample, smooth } from '../math';

const { sea, glass, sill } = BOTTLE;
export const LIP = (glass.pivot - glass.mouth) / glass.scale;
const POP = 1.25;
export const CORK_FLIGHT = .88;
const FREE = 2.32;
const BRUSH = 7.5;
const DOWN = 9.08;
const FOLDED = 10.15;
const LEAVES = 1.9;
const END = 14.74;

/** Ease back far enough to see the next headland before the bird reaches it. A phone travels with it instead. */
export const BOTTLE_COURSE = {
  lasts: () => END,
  shot: {
    enters: 1.23, leaves: LEAVES,
    view(since: number, aspect: number) {
      const wide = smooth((aspect - .55) / 1.08);
      const [, x, y, w, h] = sample([
        [0, sea[0] - 2, sea[1] + 2.7, 10 + 10 * wide, 12.6],
        [2.65, sea[0] - 2.9, sea[1] + 3.3, 10 + 10 * wide, 12.6],
        [4.4, 5630, -104, 14 + 16 * wide, 18.8],
        [5.55, 5622, -98.4, 14 + 17 * wide, 20],
        [7.06, 5612.6, -88.7, 12.5 + 13 * wide, 16.2],
        [9.23, 5606.6, -82.9, 10 + 5.5 * wide, 10.1],
      ], since);
      const bounds: Extent = [x - w, y - h, x + w, y + h];
      return { bounds };
    },
  },
} as const;

/** A tug on the stopper rights the glass. The empty bottle heels over and goes under the next wave. */
export function bottleAt(clock: number, since: number) {
  const age = since - POP;
  const tug = smooth(since / POP);
  const kick = age < 0 ? 0 : Math.sin(13 * age) * Math.exp(-3.4 * age);
  const empty = smooth((since - FREE) / 2);
  const sunk = smooth((since - 3.96) / 2.16);
  const tide = clock * 2.37 + .42 * Math.sin(clock * .92);
  const tilt = .97 + .092 * Math.sin(tide - .55) - .31 * tug + .52 * empty + .28 * kick;
  const x = .19 * Math.sin(tide * .53) + .37 * kick + empty;
  const y = .12 * Math.sin(tide) + .18 * tug - .33 * kick - .34 * empty - 2.33 * sunk;
  const axis = (rise: number): Point => [sea[0] + x - Math.sin(tilt) * rise, sea[1] + y + Math.cos(tilt) * rise];
  const cork = LIP + .23 + .17 * tug;
  const arc = clamp(age / CORK_FLIGHT);
  const dx = mix(x - Math.sin(tilt) * cork, -5.1, arc);
  const dy = mix(y + Math.cos(tilt) * cork, -.59, arc) + 12 * arc * (1 - arc);
  return { x, y, tilt, axis, cork: [dx, dy, tilt + arc * 6.8, age], visible: 1 - sunk };
}

/** Seconds, east, north, size, pitch, bank and how far the breast turns towards us. */
const FLIGHT = [
  [FREE, 5639.1, -111.8, .46, .65, 0, .05],
  [2.87, 5638.46, -109.6, 1.38, .19, -.1, .28],
  [3.39, 5637.42, -108.98, 1.79, -.05, .07, .52],
  [4.05, 5634.2, -106.47, 1.86, -.27, .15, .37],
  [4.86, 5628.4, -105.02, 1.76, .12, -.16, .09],
  [5.46, 5623.67, -103.91, 1.73, -.14, -.29, -.28],
  [6.19, 5618.21, -98.86, 1.68, -.32, .05, -.42],
  [6.96, 5613.46, -91.31, 1.53, -.38, .17, -.34],
  [BRUSH, 5610.02, -86.84, 1.33, -.32, .04, -.19],
  [8.09, 5609.93, -83.12, 1.1, -.03, -.12, .29],
  [8.47, 5609.86, -82.79, .98, .12, .02, .45],
  [8.93, 5609.4, -84.26, .87, -.14, .09, .3],
  [DOWN, ...sill, .86, -.03, 0, .22],
];

/** The first broad downstroke, two strokes up the rock face, a glide and a little backbeat to brake. */
const BEATS = [
  [FREE, 1.48], [3, 1.18], [3.46, .05], [3.79, -.52], [4.42, .48], [5.16, .17],
  [5.48, 1.09], [5.91, -.55], [6.35, 1.21], [6.81, -.48], [7.36, .63],
  [7.96, -.32], [8.36, .61], [8.65, 1.18], [8.95, -.18], [DOWN + .11, .22],
];

/** The same folded paper travels through the throat of the bottle and opens in the wind. The bottom crease lands on the sill. */
export function craneAt(since: number, bottle: ReturnType<typeof bottleAt>) {
  const drawn = smooth((since - POP - .1) / (FREE - POP - .1));
  const fold = smooth((since - DOWN - .16) / (FOLDED - DOWN - .16));
  const open = smooth((since - FREE) / .66);
  const [fromX, fromY] = bottle.axis(mix(-.16, LIP + 1.04, drawn));
  const [, x, y, size, pitch, bank, yaw] = sample(FLIGHT, Math.max(since, FREE));
  const [, beat] = sample(BEATS, Math.max(since, FREE));
  const free = smooth((since - FREE) / .36);
  const sit = Math.sin(Math.PI * clamp((since - DOWN) / .27));
  const lift = .24 * (1 - smooth((since - 8.4) / .5)) * (.22 - beat);
  const at: Point = [mix(fromX, x, free), mix(fromY, y + lift, free)];
  const lamp = smooth((since - FOLDED - .39) / .76) * smooth((END - since - .18) / 1.06);
  return {
    at, size: mix(.61 - .2 * drawn, size, free),
    pitch: mix(bottle.tilt, pitch, free) + .075 * sit, bank, yaw, beat, open, fold, sit, lamp,
    brush: since - BRUSH, shadow: smooth((since - DOWN + .37) / .37),
  };
}
export type Crane = ReturnType<typeof craneAt>;

/** The new tide brings the bottle back while the camera withdraws. */
export const returning = (since: number) => smooth((since - END + LEAVES) / (LEAVES - .3));
