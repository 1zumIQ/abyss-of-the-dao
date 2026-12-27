import type { Point } from '@daoyuan/world-map/atlas';
import { HUNDRED } from '../art/hundred';
import { chance, clamp, mix, smooth } from '../math';
import { alongCurve, samplesOf } from './living';

/** Seconds from the press. The light goes out before a single tile breaks away. */
export const HUNDRED_TIME = { crown: 4.94, lit: 5.44, out: 7.64, eaves: 8.86, end: 11.65 } as const;

/** The stars and the washes beneath them follow the same strokes, in the original drawing's pixels. */
export function hundredStrokes() {
  const stroke = (from: number, to: number, ...points: Point[]) => ({ from, to, line: samplesOf({ form: 'curve', points }) });
  return {
    foot: stroke(1.1, 1.64, [160, 286], [160, 266], [130, 258], [98, 252], [65, 240]),
    base: stroke(1.33, 1.78, [162, 266], [197, 259], [232, 250], [259, 239]),
    rail: stroke(1.61, 2.25, [48, 222], [69, 234], [104, 234], [160, 227], [222, 234], [253, 233], [272, 222]),
    leftPost: stroke(1.94, 2.32, [82, 231], [84, 157]),
    lamp: stroke(2.08, 2.6, [103, 222], [104, 181], [114, 169], [124, 164], [139, 176], [140, 223]),
    corner: stroke(2.28, 2.67, [160, 226], [162, 145]),
    arch: stroke(2.47, 2.92, [178, 227], [180, 179], [190, 168], [202, 183], [203, 231]),
    rightPost: stroke(2.65, 2.96, [236, 232], [235, 157]),
    west: stroke(2.86, 3.53, [162, 141], [119, 150], [73, 154], [44, 149], [24, 128]),
    east: stroke(3.23, 3.85, [161, 140], [202, 150], [253, 154], [281, 147], [295, 126]),
    leftRidge: stroke(3.57, 4.22, [75, 141], [106, 129], [138, 105], [157, 94]),
    rightRidge: stroke(3.91, 4.49, [250, 142], [213, 128], [180, 102], [160, 93]),
    spire: stroke(4.2, HUNDRED_TIME.crown, [162, 138], [160, 93], [160, 55], [160, 23]),
  };
}

/** While a star writes, the head runs a little ahead of the silver left on the paper. */
export function createHundredStars() {
  const { side, scale } = HUNDRED;
  const lines = hundredStrokes();
  const strokes = Object.values(lines);
  const { crown, out, eaves } = HUNDRED_TIME;
  // Where the six stars hang in the snow, which brush hair catches each and when it lets go.
  const waiting = (x: number, y: number, size: number, stroke: typeof strokes[number], along: number, free: number) => {
    const [u, v] = alongCurve(stroke.line, along);
    return { x, y, size, u, v, meet: mix(stroke.from, stroke.to, along), free, pin: stroke === lines.spire };
  };
  const sky = [
    waiting(75, 263, 1.7, lines.foot, 0, out + .31), waiting(269, 218, 1.32, lines.rail, .91, out + .41),
    waiting(-7, 98, 2.32, lines.west, 1, eaves + .4), waiting(328, 163, 1.87, lines.east, 1, eaves + .65),
    waiting(214, 54, 1.33, lines.rightRidge, .79, out + .88), waiting(131, 7, 2.58, lines.spire, 1, out + .73),
  ];
  return (t: number, gaze: number, zoom: number) => {
    const rows: number[] = [];
    const star = (x: number, y: number, size: number, seed: number) => {
      if (size > .09) rows.push((x - side / 2) / scale, (side - y) / scale, size, chance(seed, 42));
    };
    // The snow falls past them. Only the star at the crown keeps shining while the lamp burns.
    const glint = Math.max(1, 10 / zoom);
    sky.forEach(({ x, y, u, v, meet, free, size, pin }, i) => {
      const arrive = smooth((t - meet + .76) / .76);
      const leave = smooth((t - free) / .98);
      const share = arrive - leave;
      const arc = Math.sin(share * Math.PI) * (x < u ? 1 : -1);
      const caught = smooth((t - meet) / .55) - smooth((t - free + .36) / .36);
      const light = 1 - (pin ? .55 : 1) * caught;
      star(mix(x, u, share) + (arrive < 1 ? 7 : -19) * arc, mix(y, v, share) - 15 * arc ** 2, glint * size * light * (1 + .48 * gaze + .36 * share), i);
    });
    star(side / 2, side, glint * (1.53 + 1.94 * gaze) * (1 - smooth(t / 1.6) + smooth(t - eaves)), 13);
    if (t >= 0 && t < 1.2) star(side / 2, side + 12.5 * scale * (1 - smooth(t / .78)), 3.4 * smooth(t / .18) * smooth((1.2 - t) / .54), 12);
    if (t >= 1 && t < crown + .46) {
      strokes.forEach(({ line, from, to }, i) => {
        if (t < from - .1 || t >= to + .46) return;
        const [x, y] = alongCurve(line, clamp((t - from) / (to - from)));
        star(x, y, 2.36 * smooth((t - from + .1) / .15) * smooth((to + .46 - t) / .5), i + 16);
      });
    }
    // A few sparks come loose with the floor and posts. The two long sweeps of tile give up theirs last.
    if (t > out) {
      strokes.forEach((stroke, i) => {
        const wing = stroke === lines.west || stroke === lines.east;
        const count = wing ? 24 : 6;
        for (let j = 0; j < count; j++) {
          const seed = 100 * i + j;
          const along = (j + chance(seed)) / count;
          const [x, y] = alongCurve(stroke.line, along);
          const release = wing ? eaves - .3 + .75 * along + (stroke === lines.east ? .22 : 0) : out + .13 + (1 - y / side) * .8;
          const age = t - release - .26 * chance(seed, 1);
          if (age < 0 || age > 1.31) continue;
          const wind = age * (25 + 64 * chance(seed, 2));
          const size = (.25 + chance(seed, 3) ** 3 * 1.21) * smooth(age / .19) * smooth((1.31 - age) / .72);
          star(x + wind * ((x - side / 2) / 95 + .36 * Math.sin(age * 3 + seed)), y - wind * (.28 + chance(seed, 4)), size, seed);
        }
      });
    }
    return new Float32Array(rows);
  };
}

const [x, y] = HUNDRED.tip;
export const HUNDRED_COURSE = {
  lasts: () => HUNDRED_TIME.end,
  shot: {
    enters: 1.32, leaves: 1.65,
    // Keep the top storeys of the old tower and a hand's breadth of sky above the new one.
    view: () => ({ bounds: [x - 11, y - 22, x + 11, y + 18] as const, behind: HUNDRED.place }),
  },
} as const;
