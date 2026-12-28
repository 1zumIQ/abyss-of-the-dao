import type { Point } from '@daoyuan/world-map/atlas';
import { clamp, mix, sample, smooth, TURN } from '../math';
import { alongCurve, lengthOf, samplesOf } from './living';

/** The bend hidden by the blue roof east of the two bridges at 桃花宗. */
export const BEND: Point = [963, -665];
export const REST = 1.8;
export const ROUND = 28;

/** The two visible stretches of one path, in 亿里 east and north of the bend. */
function path(points: readonly Point[]) {
  const way = samplesOf({ form: 'curve', points });
  const length = lengthOf(way);
  return (distance: number) => alongCurve(way, clamp(distance / length));
}
export const lowerPath = path([
  [-28.4, -11.3], [-23.6, -10.6], [-19.6, -9.6], [-17, -9.5], [-14, -8.25], [-11, -6.94],
  [-8.8, -6.7], [-6.5, -7.38], [-4.88, -5.94], [-2.31, -4.25], [-.5, -2.62], [1.88, .88],
]);
const upper = path([
  [1.25, .88], [3.06, 2.31], [4.25, 3.38], [5.25, 4.5], [7.38, 5.62], [10.88, 7.44],
  [13.38, 8.38], [16.38, 9.75], [19.44, 11.44], [20.69, 13.31], [22, 15.69],
]);

// Seconds, distance in vermilion, distance in jade. She almost lets him catch up, then skips out of reach.
const CHASE = [
  [0, 0, 0], [.88, 6.3, 0], [1.86, 13.5, 6.8], [2.62, 16.85, 12.4],
  [3.08, 18.4, 14.18], [3.83, 24, 18.82], [4.62, 29.69, 24.18], [5.43, 34.6, 29.04], [6.28, 34.6, 34.6],
];
const ENTER_MIST = CHASE[CHASE.length - 1][1];
// After the turn they share a pace, shortening their steps under the branches.
const WALK = [
  [6.9, 0], [8.82, 5.2], [11.64, 12.04], [12.92, 13.96], [13.85, 14.23],
  [14.49, 14.4], [16.83, 19.23], [20.48, 26],
];
const [LAST_STEP, BEYOND_TREE] = WALK[WALK.length - 1];
export { LAST_STEP };
const gesture = (t: number, start: number, end: number, rise: number) => smooth((t - start) / rise) * smooth((end - t) / rise);

/** The same backward glance and lifted cuff, much slower the second time. */
export function peachesAt(t: number) {
  const mist = gesture(t, 2.4, 10.36, 2.9);
  const old = t >= WALK[0][0];
  const glance = old ? gesture(t, 12.31, 15.29, .93) : gesture(t, 1.68, 3.27, .44);
  const lift = old ? gesture(t, 12.75, 15.56, 1.15) : gesture(t, 1.92, 3.56, .68);
  const [, red, jade = red] = sample(old ? WALK : CHASE, t);
  const [east, north] = upper(red);
  const size = 1.07 - .47 * smooth((red - 10) / 15);
  const hands: Point | undefined = old ? [east + .11 * size, north + (1.59 + .34 * lift + .06 * Math.sin(5 * t)) * size] : undefined;

  function traveller(leading: boolean) {
    const distance = leading ? red : jade;
    const side = leading ? 1 : -1;
    const [x, y] = old ? [east + side * size * (1.24 - .1 * glance), north + side * .31 * size] : lowerPath(distance);
    const slope = old ? .46 : (lowerPath(distance + .7)[1] - lowerPath(distance - .7)[1]) / 1.4;
    const steps = old ? distance * (.79 + .009 * distance) + (leading ? .25 : 0) : distance / 2.12;
    const phase = steps * TURN / 2;
    const spring = old ? 0 : gesture(t, leading ? 3.12 : 3.72, leading ? 3.86 : 4.46, .36);
    const scale = (leading ? .96 : 1.04) * (old ? size : 1.07 - .05 * smooth(distance / 30));
    const shown = old ? smooth(distance / 2.8) * smooth((BEYOND_TREE - distance) / 3.8) : smooth(distance / 4.4) * smooth((ENTER_MIST - distance) / 5.2);
    const rise = (old ? .105 : .21) * Math.sin(phase - (old ? .25 : 1.04)) ** 2 + .42 * spring;
    const swing = Math.cos(phase);
    const lean = old ? .44 - side * glance * .24 + .06 * swing : .46 - (leading ? .43 : .1) * glance + .14 * spring;
    const shoulder = (old ? 2.71 : 2.98) + rise;
    const at = (right: number, up: number): Point => [x + right * scale, y + up * scale];
    function hand(arm: number): Point {
      if (hands && arm !== side) return hands;
      const sweep = leading && arm === 1 ? lift : 0;
      const beckon = arm === -side ? glance : 0;
      const forward = old ? arm * .39 + .27 * swing : arm * (.8 + .59 * swing) + .12;
      const down = old ? 1.34 : .83 - .49 * swing * arm - spring * .85;
      // The hand reaching back is uphill of the hand reaching for it.
      const right = mix(forward, arm * 1.72, beckon);
      const up = mix(-down, leading ? -.62 : .54, beckon);
      return at(lean + mix(right, 1.38, sweep), shoulder + mix(up, .79, sweep));
    }
    return { leading, old, scale, shown, distance, phase, rise, slope, spring, glance, hands, t, lean, shoulder, at, hand };
  }
  return { mist, red: traveller(true), jade: traveller(false) };
}

export type Traveller = ReturnType<typeof peachesAt>['red'];

/** A sole stays on its stone until the heel lifts. Both leave the ground in the chase, never on the walk. */
export function footAt({ old, phase, scale, distance, spring }: Traveller, side: number) {
  const round = (phase / TURN + (side === 1 ? .5 : 0)) % 1;
  const planted = old ? .565 : .34;
  const swing = clamp((round - planted) / (1 - planted));
  const along = round < planted ? 1 - 2 * round / planted : mix(-1, 1, smooth(swing));
  const way = old ? upper : lowerPath;
  const stride = old ? 1 / (.79 + .018 * distance) : 2.12;
  const [x, y] = way(distance);
  const [toe, ground] = way(distance + along * (planted * stride + .25 * spring));
  const lift = Math.sin(swing * Math.PI) * (old ? .22 : .86 - .28 * along);
  return { reach: (toe - x) / scale, height: .14 + lift + (ground - y) / scale + spring * .51, lift };
}

/** For one petal, the whole crossing takes just the time between leaving her cuff and landing on her open palm. */
const [THROWN, CAUGHT, AWAY] = [2.62, 13.9, 14.62];
const TURNING = [
  [THROWN, ...peachesAt(THROWN).red.hand(1)], [3.27, -9.01, -1.29], [3.91, -9.37, .14],
  [4.89, -5.66, 2.33], [5.69, -4.48, 4.92], [6.57, -1.84, 6.79], [7.36, 1.57, 6.55],
  [8.16, 4.08, 9.29], [8.99, 5.25, 12.34], [10.03, 8.62, 14.21], [11.26, 12.14, 14.38],
  [12.36, 14.55, 15.17], [13.33, 16.16, 13.6], [CAUGHT, ...peachesAt(CAUGHT).red.hand(1)],
];

export function lastPetal({ t, hand }: Traveller) {
  if (t < THROWN || t > AWAY + 2.4) return;
  const loose = Math.max(0, t - AWAY);
  const [x, y] = t < CAUGHT ? sample(TURNING, t).slice(1) : hand(1);
  const turn = 1.9 + 3.6 * (Math.min(t - CAUGHT, 0) + loose);
  return {
    x: x + loose * 1.42, y: y + .24 + loose * (3.3 - 1.6 * loose), turn,
    shown: smooth((t - THROWN) / .18) * smooth(2.4 - loose),
  };
}
