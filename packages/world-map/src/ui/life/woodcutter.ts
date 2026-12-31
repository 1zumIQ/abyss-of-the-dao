import type { Point } from '@daoyuan/world-map/atlas';
import { clamp, mix, sample, smooth, TURN } from '../math';

/** The far bank of the ford above the lantern bridge, south-east of the sword heap. */
export const FORD: Point = [-1496, -40.5];
export const WAIT = 1.4;
const DEGREE = TURN / 360;

/** Steps, east and north from the ford. The steps shorten on the steep climb into the heap. */
const PATH = [
  [-22, 34, 10.7], [-20, 31, 9.63], [-16, 26, 6.98], [-12.5, 21, 5.07], [-10.2, 17.4, 3.65],
  [-7.7, 13.5, 2.21], [-5.2, 9.3, .83], [-3.5, 6.4, .13], [-1.63, 3, -.09], [0, 0, 0],
  [1.25, -2.3, -.13], [2.52, -4.6, -.18], [3.9, -7, .08], [5.87, -10.4, .62], [8, -13.9, 1.23],
  [10.4, -17.7, 1.67], [13.65, -22.6, 2.55], [16.1, -26, 3.3], [19.3, -30.3, 4.13],
  [22.6, -33.7, 6.4], [26.2, -36.5, 9.7], [29, -39, 11.55], [31, -41, 12.9], [34, -44, 14],
];
// Count steps rather than seconds, so he can stop with his weight over both feet.
const WALK = [
  [0, -19], [2.5, -14.3], [6.4, -6.53], [8.76, -1.79], [9.44, -.37], [9.81, 0],
  [16.55, 0], [17.33, 1.1], [21, 8.5], [26, 19], [30.5, 29.3], [32.5, 32.5],
];
const road = (step: number): Point => {
  const [, x, y] = sample(PATH, step);
  return [x, y];
};

/** One shoe stays on its stone through the other shoe's swing, even on the steep part. */
function foot(step: number, side: number) {
  const phase = ((step + side) % 2 + 2) % 2;
  const swing = clamp((phase - 1.09) / .91);
  const [x, y] = road(step - phase + .52 + 2 * smooth(swing));
  return { x, y: y + (side - .5) * .18, lift: .46 * Math.sin(Math.PI * swing) };
}

export const STRIKE = 14.04;
/** He has his load on his back again and leaves the sword behind. */
export const LEAVES = 17.5;
const STONE: Point = [-2.93, -.35];
const LENGTH = 3.38;
/** Once the point bites, all the movement is about the same place in the ground. */
const PLANTED = [[STRIKE, 0, 4, .07], [14.14, .54, 1, .36], [14.3, .51, 3, .06], [14.74, .55, -4, 0], [14.98, .55, -3, 0]];
function planted(t: number) {
  const [, buried, angle, light] = sample(PLANTED, t);
  const tilt = angle * DEGREE;
  const length = LENGTH - buried;
  const grip: Point = [STONE[0] + Math.sin(tilt) * length, STONE[1] + Math.cos(tilt) * length];
  return { grip, tilt, size: 1, length, light };
}

const impact = planted(STRIKE);
/** Seconds, grip east and up, lean of the hilt from upright in degrees, size and light on the surviving edge. */
const FLIGHT = [
  [0, -26.3, 34.6, 31, .73, 0], [3.39, -26.3, 34.6, 31, .73, 0],
  [3.85, -26.3, 34.6, 31, .73, .72], [4.03, -26.14, 34.85, 37, .73, .42],
  [4.18, -26.39, 34.64, 24, .73, .32], [4.34, -26.26, 34.67, 32, .73, .14],
  [4.71, -26.26, 34.67, 32, .73, .23], [5.02, -25.76, 35.29, 28, .73, .88],
  [5.19, -25.96, 35.03, 35, .73, .68], [5.4, -25.81, 35.18, 36, .73, .97],
  // It comes loose, pitches down into the cleft and vaults the sunlit lip.
  [5.77, -22.27, 39.55, 48, .77, 1], [6.09, -19.36, 40.22, 82, .79, .77],
  [6.52, -15.02, 35.57, 135, .8, .69], [7.03, -11.11, 22.37, 159, .84, .93],
  [7.34, -9.98, 16.21, 127, .87, .94], [7.51, -9.03, 16.72, 53, .87, .83],
  [7.91, -7.68, 22.67, 1, .91, 1], [8.16, -6.24, 23.18, -31, .92, .93],
  [8.55, -4.29, 17.19, -16, .96, .81], [9.04, -3.18, 6.14, -8, 1, .93],
  // Offer the grip first. One little bow, then wait.
  [9.36, -2.92, 3.64, 5, 1, .79], [9.78, -2.94, 4.05, -2, 1, .52],
  [10.12, -2.94, 3.97, 0, 1, .49], [10.66, -2.57, 3.74, 12, 1, .94],
  [11.34, -2.79, 3.84, 3, 1, .64], [12, -2.76, 3.77, 4, 1, .42],
  [12.92, -2.56, 3.69, 5, 1, .56], [13.31, -2.26, 4.16, 16, 1, .33],
  [13.76, -2.53, 3.89, 9, 1, .18], [STRIKE, ...impact.grip, impact.tilt / DEGREE, impact.size, impact.light],
];

function swordAt(t: number) {
  if (t >= STRIKE) return planted(t);
  const [, x, y, angle, size, light] = sample(FLIGHT, t);
  const grip: Point = [x, y];
  return { grip, tilt: angle * DEGREE, size, length: LENGTH, light };
}

/** How low he sits, lean of the back, tilt of the brim and how high the load rides. */
const POSTURE = [
  [0, 0, 18, 9, 0], [7.48, 0, 18, 9, 0], [8.32, .02, 12, -13, 0],
  [9.08, .05, 6, -29, -.05], [9.44, .31, -3, -13, .09], [9.94, .06, 8, 2, -.08],
  [10.51, .04, 12, 0, -.08], [11.16, .2, 23, 12, -.13], [11.84, .29, 26, 26, -.15],
  [12.33, .09, 16, 3, -.19], [12.94, .1, 22, 1, -.16], [13.37, .02, 15, 4, -.06],
  [13.77, .06, 19, 17, -.12], [14.13, .57, 29, 19, .06], [14.37, .47, 27, 16, -.15],
  [14.77, .36, 35, 22, -.24], [15.24, .12, 17, 5, -.32], [15.72, .52, 30, 22, -.25],
  [16.01, .01, 23, 12, .41], [16.25, .16, 16, 5, .18], [16.57, .04, 18, 9, .1], [LEAVES, 0, 18, 9, 0],
];

export function woodcutterAt(t: number) {
  const [, step] = sample(WALK, t);
  const [x, y] = road(step);
  const size = 1 - .34 * smooth((Math.abs(x) - 5) / 35);
  const shown = smooth((30 - x) / 7) * smooth((x + 40.2) / 2.1);
  const phase = step * Math.PI;
  const walk = 1 - smooth((t - 9.32) / .5) + smooth((t - 16.55) / .83);
  const [, low, back, brim, load] = sample(POSTURE, t);
  const lift = .16 * Math.sin(phase) ** 2;
  const lean = (back + walk * 2.4 * Math.sin(phase + .3)) * DEGREE;
  const nod = (brim + 2.3 * walk * Math.sin(2 * phase - .7)) * DEGREE;
  // His weight stays on the lower shoe until it lifts off the slope.
  const feet = [foot(step, 1), foot(step, 0)];
  const lower = Math.min(...feet.map((shoe) => (shoe.y - y) / size + shoe.lift));
  const hip = 2.32 + lift - low + Math.min(0, lower + .12);
  const forward = .17 * smooth((t - 12.25) / .6) + .24 * smooth((t - 14.23) / .5) - .41 * smooth((t - 14.94) / .48);
  const at = (east: number, up: number): Point => [x + size * (east - forward), y + size * up];
  const body = (across: number, up: number) => at(across * Math.cos(lean) - up * Math.sin(lean), hip + across * Math.sin(lean) + up * Math.cos(lean));
  const weight = load + .082 * walk * Math.cos(2 * phase - .9);
  const sword = swordAt(t);
  const trail = swordAt(Math.max(0, t - .19)).grip;
  // His near hand first swings free, closes on the offered grip, then slips under the load.
  const reach = smooth((t - 12.27) / .65) * smooth((15.34 - t) / .46);
  const hitch = smooth((t - 14.96) / .67) * smooth((16.89 - t) / .61);
  const [u, v] = body(.68 * walk * Math.cos(phase) - .43, -.46);
  const [a, b] = body(.82, -.31 + weight * .8);
  const hand: Point = [mix(mix(u, a, hitch), sword.grip[0], reach), mix(mix(v, b, hitch), sword.grip[1], reach)];
  return {
    t, size, shown, phase, walk, lean, nod, hip, weight, hitch, at, body, hand, feet,
    sword, trail, behindRidge: t < 8.06, released: t > 15.5,
  };
}
