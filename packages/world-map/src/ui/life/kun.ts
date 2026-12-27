import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { FRAMES_A_SECOND, WATERS } from '../art/wonders';
import { clamp, smooth, TURN } from '../math';

/** The two places where the fish crosses the water, east to west across 北冥雪原. */
export const BREACH: Point = [2460, 3900];
export const SOUND: Point = [-2420, 3540];
/** Number of joints and the one on which the pectoral fins turn. */
export const [SPINE, SHOULDER] = [17, 5];
export const GRAVITY = 1490;
/** Above the peaks both the body and its trailing water change to the western reference plane. */
export const WESTWARD = 6;
const DURATION = 18;

export type Water = keyof typeof WATERS;
/** The films of water that have not ended so many seconds after the press, the first one first, and how many of their frames have gone by: below 0 before one begins. */
export const watersAt = (since: number) => (Object.entries(WATERS) as [Water, (typeof WATERS)[Water]][]).flatMap(([water, { begins, frames }]) => {
  const frame = (since - begins) * FRAMES_A_SECOND;
  return frame < frames ? [{ water, frame }] : [];
});
/** So long after the press the Kun waits under the surface, if the first of them has not come by then. */
export const WAITS_AT = 1;

/** Nothing at all stirs the Kun out of the deep until a reader presses it. */
export function surfacingAt(clock: number, pressed = -Infinity): number | undefined {
  const since = clock - pressed;
  return since >= 0 && since < DURATION ? since : undefined;
}

/**
 * The shoulder carries the weight of the fish. Angles in degrees, nose up positive. At takeoff the tail is still driving down.
 * At the top the back turns to the light and the fins spread. The head tucks in well before the flukes turn over for the dive.
 */
type Pose = readonly [
  time: number, east: number, north: number, length: number,
  head: number, back: number, tail: number, roll: number, yaw: number, sweep: number, stroke: number, flukes: number,
];
const LEAP: readonly Pose[] = [
  [0,    2670, 3240, 1440,  10,  -5, -28,  37, -13, 19, -18,  -6],
  [0.78, 2600, 3070, 1510,  34,  11, -30,  29, -16, 11, -30, -16],
  [1.42, 2545, 3310, 1580,  61,  36,  -4,  16, -13, 20, -13,  33],
  [2.08, 2420, 3810, 1680,  69,  58,  26,  -5, -10, 34, -39,  22],
  [2.82, 2250, 4490, 1770,  61,  73,  54, -21,  -6, 56, -56, -18],
  [3.62, 1950, 4970, 1840,  45,  61,  78, -26,   3, 57, -35, -37],
  [4.49, 1480, 5270, 1940,  23,  45,  66, -10,   7, 38, -12, -24],
  [5.46,  780, 5440, 2100,   5,  28,  53,  17,   3, 50,  -6,   4],
  [6.30,  100, 5490, 2160,  -8,   6,  34,  38,  -7, 62,   6,  12],
  [7.16, -625, 5390, 2160, -24,  -8,  18,  53, -15, 54, -18,  21],
  [8.03,-1300, 5050, 2080, -41, -25,  -2,  39, -11, 42, -32,  24],
  [8.86,-1850, 4650, 1970, -56, -42, -22,  18,  -4, 24, -46,  18],
  [9.58,-2180, 4130, 1850, -67, -57, -29,   6,   2, 13, -30,  19],
  [10.2,-2370, 3480, 1750, -72, -64, -39,  13,   6, 10, -15,  26],
  [10.9,-2510, 2690, 1650, -79, -80, -60,  28,   4,  8,  -8,  39],
  [11.5,-2540, 1960, 1580, -85, -89, -82,  43,   0,  9, -18,  33],
  [12.2,-2550, 1240, 1500, -88, -94,-106,  50,  -6, 13, -24, -18],
];

export const SUBMERGED = LEAP[LEAP.length - 1][0];

/** The camera lets the fish cross the frame. It opens out at the crest and stays over the western sea until the column has fallen. */
const SHOTS = [
  [0, 2320, 4020, 2430], [1.58, 2320, 4030, 1980], [2.75, 2230, 4300, 2150], [3.7, 2020, 4600, 2530],
  [4.7, 1580, 4790, 2890], [5.8, 882, 5080, 3100], [6.6, 263, 5170, 3200], [7.7, -542, 5160, 3300],
  [8.75, -1440, 4900, 3320], [9.72, -1970, 4590, 3270], [10.64, -2210, 4230, 2870], [11.86, -2330, 4010, 2560],
  [12.9, -2350, 4080, 2660], [DURATION, -2350, 4040, 2560],
] as const;

/** Cubic interpolation with a level tangent at each reversal, so a stroke holds its full extension for an instant. */
function sample(keys: readonly (readonly number[])[], time: number): number[] {
  const next = keys.findIndex(([at]) => at > time);
  if (next < 0) return [...keys[keys.length - 1]];
  const a = keys[next - 1];
  const b = keys[next];
  const span = b[0] - a[0];
  const t = (time - a[0]) / span;
  const speed = (at: number, axis: number) => {
    const left = keys[at - 1];
    const here = keys[at];
    const right = keys[at + 1];
    if (!left || !right || (right[axis] - here[axis]) * (here[axis] - left[axis]) <= 0) return 0;
    return (right[axis] - left[axis]) / (right[0] - left[0]);
  };
  const share = smooth(t);
  const bend = span * t * (1 - t);
  return a.map((v, axis) => v + share * (b[axis] - v) + bend * ((1 - t) * speed(next - 1, axis) - t * speed(next, axis)));
}

export function passageAt(since: number, aspect: number) {
  const [, east, north, height] = sample(SHOTS, since);
  const wide = smooth((since - 3) / 2) * smooth((11 - since) / 2);
  const spread = smooth((since - 4.4) / 1.8) * smooth((8.52 - since) / 1.72);
  const narrow = clamp((1.61 - aspect) / .57);
  const half = height / 2 * (1 + narrow * (.181 * wide + .046 * spread));
  const focus = east + narrow * (108 + 283 * wide + 196 * spread);
  const middle = north - smooth((1.05 - aspect) / .69) * 830 * wide;
  return {
    bounds: [focus - half, middle - half, focus + half, middle + half] satisfies Extent,
    // The far fin passes in front of the void and its label on this camera path.
    behind: since > 4.24 && since < 8.55 ? 'tianyuan' : null,
    share: smooth(since / 1.64) * smooth((DURATION - since) / 3.15),
  };
}

/** A joint holds the projected position of the spine in body lengths, its pitch and its bearing. Integrate from the shoulder without stretching the links. */
export function leapAt(since: number, spine = new Float32Array(SPINE * 4)) {
  const [, east, north, length, head, back, tail, roll, yaw, sweep, stroke, flukes] = sample(LEAP, since);
  const degree = TURN / 360;
  const step = 1 / (SPINE - 1);
  let x = 0;
  let y = 0;
  for (let i = 0; i < SPINE; i += 1) {
    const s = i * step;
    const pitch = degree * (head + (back - head) * smooth((s - .24) / .41) + (tail - back) * smooth((s - .65) / .35));
    const bearing = degree * (yaw + 11 * Math.sin(1.8 * since - 5 * s) * s * s);
    if (i > 0) {
      const angle = (pitch + spine[i * 4 - 2]) / 2;
      const run = step * Math.cos((bearing + spine[i * 4 - 1]) / 2);
      x += Math.cos(angle) * run;
      y -= Math.sin(angle) * run;
    }
    const offset = i * 4;
    spine[offset] = x;
    spine[offset + 1] = y;
    spine[offset + 2] = pitch;
    spine[offset + 3] = bearing;
  }
  const shoulder = SHOULDER * 4;
  const [anchorX, anchorY] = [spine[shoulder], spine[shoulder + 1]];
  for (let i = 0; i < spine.length; i += 4) {
    spine[i] -= anchorX;
    spine[i + 1] -= anchorY;
  }
  return { at: [east, north] as Point, length, spine, turns: [roll * degree, sweep * degree, stroke * degree, flukes * degree] };
}
