import type { Point } from '@daoyuan/world-map/atlas';
import { sample, smooth, TURN } from '../math';

/** The sunlit lip west of the old pine, on the floating peak below the great falls of 蜀山. */
export const LEDGE: Point = [-690.98, -378.25];
const ROUND = 28;
/** Back on the ledge from his flight across the valley. */
export const LANDED = 27.16;
const DEGREE = TURN / 360;
/** When and where the sword falters on the second attempt. */
const SLIP = [5.44, -.31, 3.37] as const;

/** From the ledge, in 亿里. Pitch is nose up in degrees. The light goes out when the sword gives up. */
type Flight = readonly [second: number, east: number, up: number, pitch: number, light: number];
const SWORD: readonly Flight[] = [
  // The sword sets out alone, then comes back hilt first.
  [0, 0, .14, 0, .08], [.95, 0, .14, 0, .2], [1.45, -.4, .6, 9, .75],
  [1.78, -6, 3.6, 24, 1], [2.32, -14, 6, 4, .78], [2.8, -14.4, 5.5, -11, .36],
  [3.16, -12.6, 4.1, 3, .7], [3.73, -1.2, 1.2, 14, .8], [4.06, .32, .34, -4, .35], [4.4, 0, .14, 0, .15],
  // A little lift, a clatter on the rock, and a bounce.
  [5.04, 0, .14, 0, .9], [...SLIP, 0, .6], [5.55, -.34, 3.74, -9, .32], [5.7, -.2, 2.57, -27, 0],
  [5.93, .12, .15, -8, 0], [6.07, .19, .48, 7, 0], [6.25, .19, .14, 0, 0], [7.37, .19, .14, 0, 0],
  // This time the soles and the blade stay together. One look down, then head first into the cloud.
  [8.23, 0, .14, 0, .4], [8.93, -.55, 1.98, 11, .8], [9.44, -1.4, 2.75, -9, .46],
  [9.94, -2.8, 3.2, 6, .66], [10.65, -5.6, 3.68, 0, .8], [11.44, -9.5, 3.8, 1, .78],
  [11.96, -11.1, 3.36, -13, .3], [12.25, -12.6, 1.13, -54, .1],
  [12.62, -14.1, -6.6, -89, 0], [13, -14.8, -15, -112, 0],
  // Out of the vapour, low over the edge. A long breath before trying again.
  [13.62, -6.8, -14, 18, .12], [14.36, -4.9, -5, 24, .36], [15.15, -2.8, 1.42, 5, .58],
  [15.93, .2, .14, 0, .1], [16.5, 0, .14, 0, 0], [17.7, 0, .14, 0, .64],
  // Along the white river, behind the western pines and back across the mouth of the valley.
  [18.62, -3.4, 3.54, 14, .85], [19.73, -17, 7.25, 6, .95], [21.1, -41, 8.4, -2, 1],
  [22.3, -61, 3, -13, .75], [22.76, -64, 1, 0, .5], [23.52, -54, -.1, 4, .9],
  [24.92, -24, 3.65, 8, 1], [25.96, -6.1, 4.6, 0, .85], [26.58, -.85, 2.6, -6, .6],
  [LANDED, 0, .14, 0, .27], [ROUND, 0, .14, 0, .08],
];

/** His feet part from the blade only twice. The jump begins with the last push of the sword. */
const STRANDED = [[0, 0, .14], [1.41, 0, .14], [1.63, 0, -.06], [3.78, 0, -.06], [4.4, 0, .14]];
const JUMP = [
  [5.04, 0, .14], SLIP, [5.85, -.76, 6.14],
  [6.21, -.68, 6.53], [6.57, -.42, 5.45], [6.98, .19, .14],
];

/** How deep he sits, how far he leans and looks forward, and the reach of each arm in degrees from hanging straight down. */
type Stance = readonly [second: number, crouch: number, lean: number, gaze: number, front: number, back: number];
const STANCES: readonly Stance[] = [
  [0, .02, 5, 12, 25, 3], [.66, 0, -6, -28, 42, 8], [1.2, .35, 19, 24, 72, 30],
  [1.59, 0, -8, -26, 130, 61], [1.97, .28, 38, -14, 110, 99], [2.64, .16, 25, -10, 66, 65],
  [3.16, 0, -6, -15, 118, 28], [3.78, .26, -22, 15, 76, 87], [4.4, .16, 5, 27, 31, 20],
  [5, .78, 30, 21, 8, 74], [5.39, .01, -8, -12, 123, 95], [5.85, .18, 6, 30, 96, 65],
  [6.2, .42, 31, 56, 42, 86], [6.5, .22, -8, 43, 151, 135], [6.93, .05, -12, 23, 169, 151],
  [7.13, 1, 51, 54, 18, 16], [7.56, .85, 41, 31, 22, 18], [8.18, .32, 9, 16, 67, 39],
  [8.96, .12, -16, 14, 115, 54], [9.41, .5, 27, 46, 36, 127], [9.93, .19, -11, 6, 112, 71],
  [10.66, .04, 4, -6, 89, 89], [11.37, .02, 3, -15, 59, 65], [11.95, .25, 26, 51, 18, 87],
  [12.3, .12, 46, 28, 132, 115], [12.74, .01, 43, 15, 156, 48], [13.5, .6, 32, 15, 19, 11],
  [14.8, .72, 35, 2, 48, 23], [15.37, .15, 12, 14, 78, 62], [16.04, .8, 43, 54, 23, 7],
  [16.66, .51, 23, 26, 15, 4], [17.39, 0, 0, -12, 72, 14], [17.76, .4, 21, 4, 91, 42],
  [18.7, .14, 23, 8, 100, 68], [20.2, .07, 19, -1, 92, 57], [22.51, .26, 29, 17, 73, 85],
  [24.6, .08, 21, 2, 98, 60], [26, .01, 12, -7, 81, 53], [26.8, .28, 2, 14, 73, 80],
  [27.26, .51, 29, 34, 34, 60], [ROUND, .02, 5, 12, 25, 3],
];

/** One round starts when the ledge comes into view, whatever the time on the rest of the map. */
export function practiceAt(age: number) {
  const time = age % ROUND;
  const [, x, y, pitch, light] = sample(SWORD, time);
  const [, crouch, lean, gaze, front, back] = sample(STANCES, time);
  const sword: Point = [x, y];
  const jumping = time > SLIP[0] && time < JUMP[JUMP.length - 1][0];
  const apart = time < STRANDED[STRANDED.length - 1][0] ? STRANDED : jumping ? JUMP : undefined;
  let feet = sword;
  if (apart) {
    const [, foot, lift] = sample(apart, time);
    feet = [foot, lift];
  }
  const returning = smooth((time - 22.41) / .62) * smooth((27.02 - time) / .7);
  const far = smooth((time - 19.7) / 2.7) * smooth((24.5 - time) / 1.7);
  const [, behind, below] = sample(SWORD, Math.max(0, time - .48));
  const facing = 2 * returning - 1;
  const wake: Point = [behind - x, below - y];
  const glance = smooth((time - .14) / .3) * smooth((1.11 - time) / .37);
  const scramble = smooth((time - 5.5) / .45) * smooth((7 - time) / .5);
  return {
    time, glance, scramble, impact: time - 12.5, sword, light, feet, pitch: pitch * DEGREE, balance: apart ? 0 : pitch * DEGREE,
    crouch, lean: lean * DEGREE, gaze: gaze * DEGREE, front: front * DEGREE, back: back * DEGREE,
    facing, turn: 1 - facing * facing, far, wake, wind: apart ? 0 : smooth((x - behind) * facing / 7),
  };
}
