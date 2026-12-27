import type { Point } from '@daoyuan/world-map/atlas';
import { chance, mix, sample, smooth } from '../math';

/** The last stone under the willow, just downstream of the pink tree outside Jiankang. */
export const BANK: Point = [108.02, -866.05];
export const FLOAT: Point = [9.48, -3.1];
export const NEAR_FLOAT: Point = [2.53, FLOAT[1]];

export const SHOAL = [
  'fish', 'fish', 'fish', 'fish', 'fish', 'fish', 'shoe', 'shoe',
  'shoe', 'sword', 'sword', 'star', 'star', 'wyrm', 'adept', 'angler',
] as const;
type Catch = typeof SHOAL[number];
export type Haul = Readonly<{ what: Catch; at: number; bite: number }>;

/** Draw without replacement. Only a successful strike takes a turn. */
export function* catches(seed: number): Generator<Catch, never> {
  for (let round = 0; ; round++) {
    const order = [...SHOAL.keys()].sort((a, b) => chance(seed, round, a) - chance(seed, round, b));
    for (const i of order) yield SHOAL[i];
  }
}

export const QUIET = 2.1;
const INTERVAL = 4.6;
const [CAST_TIME, MEETING, FREE] = [4.5, 9.2, 2.79];
export const castingTime = (what: Catch) => what === 'angler' ? MEETING : CAST_TIME;

/** Time, lift of the handle in radians, bend under load, lean from the waist, tilt of the hat.
 * Lead the pull with the shoulders. The bamboo straightens a beat after the weight comes off. */
const REST = [.21, .18, .25, -.14];
const CAST = [
  [0, ...REST], [.19, .09, .42, .51, -.24], [.55, .84, .68, -.36, .08],
  [.97, 1.13, .22, -.24, .16], [1.27, .99, .34, -.12, -.035], [1.66, 1.04, .25, .08, -.1],
  [2.35, 1.01, .29, .24, -.19], [2.77, .94, .4, .17, -.11], [3.09, 1.18, .09, -.37, .08],
  [3.34, 1.08, .14, -.27, .05], [3.88, .13, .05, .43, -.2], [4.13, .245, .22, .17, -.12],
  [CAST_TIME, ...REST],
];
/** The hook holds the mouth, the heel, the guard, a whisker, a hairpin or the light at the centre of a star. */
const HOOK = [
  [0, ...FLOAT], [.26, 9.91, -3.54], [.47, 9.2, -2.46], [.85, 6.53, 2.18],
  [1.09, 4.05, 3.12], [1.51, 6.21, 2.25], [1.94, 5.05, 2.66], [2.38, 5.84, 2.43],
  [FREE, 5.56, 2.27], [3.18, 3.12, 3.64], [3.49, 5.12, 2.75], [3.95, 9.7, -3.3],
  [4.18, 9.3, -3.01], [CAST_TIME, ...FLOAT],
];
/** The sword tries first to shake free, then to drag him downstream. It gets away on its third dash. */
const FLIGHT = [
  [0, ...FLOAT, -1.54], [.45, 9.36, -2.82, -1.68], [.92, 5.2, 2.64, -2.03],
  [1.17, 4.34, 2.39, -.97], [1.52, 8.37, 1.5, .31], [1.83, 6.32, 2.24, -.34],
  [2.15, 4.14, 3.03, -1.33], [2.48, 9.92, 1.24, .19], [2.71, 8.32, 1.76, -.36],
  [2.91, 9.83, 1.59, .12], [3.24, 16.97, 3.96, .61], [3.53, 24.7, 12.98, 1.04],
];

/** Both men keep their seats in mid-air. First the far hat comes up. The near one jumps only when the second rod bends. */
const NEAR = [
  // Time, seat east and up, pole, bend, lean, gaze, dangling feet.
  [0, 0, 0, ...REST, 0], [.28, 0, 0, .04, .52, .62, -.25, 0],
  [.81, 0, 0, .79, .84, -.36, -.11, 0], [1.36, 0, 0, .93, .54, -.22, .15, 0],
  [1.84, 0, 0, .85, .47, .07, -.1, 0], [2.36, 0, 0, .8, .43, .33, -.32, 0],
  [2.66, 0, 0, .72, .44, .42, .26, 0], [3.07, 2.86, 1.57, .72, .47, -.32, .32, 1],
  [3.54, 2.11, .58, .67, .3, .04, -.13, .72], [4.09, 2.43, .85, .73, .36, .32, .15, .86],
  [4.73, 2.31, .77, .7, .38, -.08, .08, .81], [5.09, 2.34, .79, .66, .39, .39, -.34, .84],
  [5.43, 2.35, .72, .72, .42, .17, .02, .78], [5.79, 2.4, .28, .57, .32, .24, -.13, .84],
  [6.39, 2.51, -5.35, .53, .26, .23, -.16, 1], [6.74, NEAR_FLOAT[0], -7.56, -.14, .11, .27, -.18, 1],
  [7.22, NEAR_FLOAT[0], -7.56, -.3, .11, .27, -.18, 1],
  [7.81, 1.79, -.76, -.09, .23, .05, .09, .7], [8.19, .18, .59, .57, .19, -.23, .25, .18],
  [8.43, 0, 0, .4, .32, .5, -.35, 0], [8.74, 0, 0, .18, .16, .12, .09, 0], [MEETING, 0, 0, ...REST, 0],
];
const FAR = [
  [0, 9.64, -7.58, -.33, .13, .22, -.12, 0], [.47, 9.64, -7.58, -.33, .13, .22, -.12, 0],
  [1.31, 8.86, .2, -.14, .19, .23, -.2, .33], [1.67, 9.49, -.46, .05, .15, .22, -.14, .6],
  [2.07, 9.31, -.26, .08, .18, .23, -.15, .53], [2.34, 9.49, -.62, -.16, .29, .52, -.29, .72],
  [2.74, 9.25, .46, .83, .79, -.34, .21, 1], [3.15, 9.73, .67, .92, .42, -.16, .12, .7],
  [3.67, 9.33, .84, .85, .35, .21, -.03, .79], [4.14, 9.52, .76, .81, .39, -.14, -.2, .84],
  [4.6, 9.49, .77, .84, .33, .38, .21, .81], [5.21, 9.49, .82, .85, .34, .18, .03, .85],
  [5.55, 9.55, .71, .76, .48, .39, -.32, .76], [5.81, 9.61, .46, .65, .32, .08, .05, .86],
  [6.4, 9.58, -4.08, .4, .25, .17, -.16, 1], [6.91, 9.58, -7.56, -.16, .18, .18, -.2, 1],
];

function elder(side: number, clock: number, [, x, y, angle, bend, lean, nod, legs = 0]: number[], peek: number) {
  const breathe = .035 * Math.sin(clock * 2.5 + side);
  const at = (along: number, up: number): Point => [x + along * side, y + up];
  const [cx, cy] = at(.12 + lean, 2.5 + breathe - .19 * lean * lean);
  const face = (a: number, b: number): Point => [
    cx + side * (a * Math.cos(nod) - b * Math.sin(nod)), cy + a * Math.sin(nod) + b * Math.cos(nod),
  ];
  const hat = (a: number, b: number) => face(a, b + peek * (.075 + a * .14));
  // A circular arc keeps the cane's length through a pull. At first the second rod points out of the picture towards us.
  const lift = angle + breathe * .29;
  const length = side === 1 ? 8.34 : mix(5.52, 8.34, smooth((lift - .06) / .62));
  const grip = 1.07 + lean * .78 + .39 * lift;
  const height = 1.35 + .42 * lift + breathe;
  const rod = (u: number) => {
    const theta = lift + bend * (1 - u);
    const reach = length * Math.sin(bend * u) / bend;
    return at(grip + reach * Math.cos(theta), height + reach * Math.sin(theta));
  };
  return { side, x, y, lean, legs, at, face, hat, rod, peek };
}

function catchOn(what: Catch, time: number) {
  if (what === 'angler') return;
  if (what === 'sword') {
    const [, x, y, angle] = sample(FLIGHT, time);
    const [, u, v] = sample(FLIGHT, Math.max(0, time - .15));
    return { what, x, y, angle, trail: [u, v] as Point, show: smooth((3.53 - time) / .43) };
  }
  const [, x, y] = sample(HOOK, Math.min(time, FREE));
  const loose = Math.max(0, time - FREE);
  if (what === 'adept') return { what, x: x + loose * 1.2, y: y + loose * loose * 5.2, show: smooth((4.28 - time) / .52) };
  if (what === 'star') return { what, x: x + loose * loose * 3.8, y: y + loose * loose * 8.4, show: smooth((4.1 - time) / .66) };
  return { what, x: x + loose * 3.1, y: y - loose * (1.6 + loose * 13.2), show: 1 };
}

/** All positions are in map units east and north of the stone. Negative bite time is quiet water. */
export function fishingAt(clock: number, haul?: Haul) {
  const elapsed = haul ? clock - haul.at : 0;
  const waiting = haul ? elapsed - castingTime(haul.what) : clock;
  const active = waiting < 0 ? haul : undefined;
  const what = active?.what;
  const t = active ? elapsed : 0;
  const bite = active?.bite ?? waiting % INTERVAL - QUIET;
  const dip = (at: number, width: number) => smooth(1 - Math.abs(bite - at) / width);
  const tug = (.77 * dip(.29, .26) + dip(.98, .39) + .85 * dip(1.8, .36)) * (1 - smooth(t / .22));
  const near = what === 'angler' ? sample(NEAR, t) : [t, 0, 0, ...sample(CAST, t).slice(1)];
  const caught = what && catchOn(what, t);
  const struggle = caught?.what === 'sword' ? smooth((t - 1.12) / .3) * smooth((3.1 - t) / .24) * (caught.x - 5) / 5 : 0;
  const [, seat, up, angle, bend, lean, nod, legs] = near;
  // Follow the star or the ascending adept. The shoe gets a double take.
  const gaze = what === 'star' || what === 'adept' ? .55 * smooth((t - 2.55) / .8) * smooth((4 - t) / .5)
    : what === 'shoe' ? -.23 * (smooth(1 - Math.abs(t - 1.56) / .31) + smooth(1 - Math.abs(t - 2.21) / .26)) : 0;
  const peek = (start: number) => smooth((t - start) / .38) * smooth((start + 1.19 - t) / .35);
  const man = elder(1, clock, [t, seat, up, angle - .055 * tug - .42 * struggle, bend + .14 * tug + .36 * struggle,
    lean + .16 * tug + .49 * struggle, nod + gaze, legs], what === 'angler' ? peek(3.55) : 0);
  const other = what === 'angler' && t < 7 ? elder(-1, clock, sample(FAR, t), peek(4.01)) : undefined;
  const [, x, y] = sample(HOOK, t);
  const loose = smooth((t - FREE) / .45);
  const hook: Point = caught ? [mix(caught.x, x, loose), mix(caught.y, y, loose)] : [x, y];
  const lead = what === 'angler' ? smooth((t - 8.07) / .64) : smooth(t / .49) * (1 - smooth((t - 3.55) / .42));
  const bob: Point = [
    FLOAT[0] + .13 * Math.sin(clock * 2.2) + .39 * tug,
    FLOAT[1] + .056 * Math.sin(clock * 4.3) - .51 * tug,
  ];
  // Rings from the last dip and the last cast run on after the water goes quiet.
  const ripple = bite < 0 ? bite + INTERVAL : bite;
  return { what, t, bite, tug, man, other, hook, bob, lead, caught, ripple, landed: haul ? waiting + .56 : Infinity };
}
