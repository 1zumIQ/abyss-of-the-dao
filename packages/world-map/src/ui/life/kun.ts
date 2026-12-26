import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { chance, clamp, smooth, TURN } from '../math';

/** The two places where the fish crosses the water, east to west across 北冥雪原. */
export const BREACH: Point = [2460, 3900];
export const SOUND: Point = [-2420, 3540];
/** Number of joints and the one on which the pectoral fins turn. */
export const [SPINE, SHOULDER] = [17, 5];
export const GRAVITY = 1490;
/** Above the peaks both the body and its trailing water change to the western reference plane. */
export const WESTWARD = 6;
/** The western cavity closes and the airborne sheet falls back into the foam. */
export const CLOSING = [12.23, 12.72] as const;
const DURATION = 16;

/** Each of the two swells holds the height of the water and the air carried by the breaking crests. */
export const TIDES = { columns: 12, rows: 8, width: 192, height: 160, rate: 16, across: 3264, depth: 3200, tilt: .51, east: .47, west: 9.05 } as const;
const LAST = TIDES.columns * TIDES.rows - 1;

/** Load one bank at a time. Once the eastern wake subsides there is a whole stretch of flight to prepare the dive. */
function waterFor(since: number) {
  if (since < TIDES.east + LAST / TIDES.rate) return 'east';
  if (since < TIDES.west + LAST / TIDES.rate) return 'west';
}

export type Bank = NonNullable<ReturnType<typeof waterFor>>;

export function tideAt(since: number) {
  const bank = waterFor(since);
  if (!bank) return;
  // Before the wave starts its first frame is already requested, at zero strength.
  const frame = Math.max(0, (since - TIDES[bank]) * TIDES.rate);
  return { bank, at: bank === 'east' ? BREACH : SOUND, frame, strength: smooth(frame / 4) * smooth((LAST - frame) / 5) } as const;
}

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

/** The camera lets the fish cross the frame. It opens out at the crest and waits over the western sea for the wake. */
const SHOTS = [
  [0, 2320, 4020, 2430], [1.58, 2320, 4030, 1980], [2.75, 2230, 4300, 2150], [3.7, 2020, 4600, 2530],
  [4.7, 1580, 4790, 2890], [5.8, 882, 5080, 3100], [6.6, 263, 5170, 3200], [7.7, -542, 5160, 3300],
  [8.75, -1440, 4900, 3320], [9.72, -1970, 4590, 3270], [10.64, -2210, 4220, 2870], [11.86, -2320, 3840, 2470],
  [DURATION, -2320, 3840, 2470],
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

/** Sea contacts in the pose above. Offsets are from the centre of the active bank, in the plane of the water.
 * The flukes part almost a thousand units of water from right to left. The cavity folds back in behind them. */
type Impact = readonly [
  time: number, x: number, depth: number, radius: number, lift: number, outward: number, drift: number, fans: number,
];
const IMPACTS: readonly Impact[] = [
  // Brow, shoulders, then the tips of the pectorals.
  [1.63, -156, 0, 116, 1220, 484, -76, 11],
  [2.075, -57, 0, 236, 1310, 492, -52, 11],
  [2.305, -227, -325, 86, 859, 318, -152, 5],
  [2.433, 129, 349, 110, 991, 442, 39, 5],
  [2.595, -343, -551, 79, 890, 331, -136, 6],
  [2.735, 224, 568, 91, 933, 376, 47, 7],
  [2.823, 32, 0, 183, 779, 386, 17, 7],
  // Tail stroke and the last tip clearing the water.
  [3.45, 423, -346, 132, 887, 448, 99, 6],
  [3.667, 613, -488, 75, 936, 421, 37, 5],
  [3.714, 94, 0, 147, 1276, 583, 46, 10],
  [4.39, -165, 166, 95, 983, 426, -142, 6],
  [5.295, -520, 403, 68, 784, 294, -110, 4],
  // Head and shoulders drive the western sea down and away from the dive.
  [9.605, 42, 0, 135, 1420, 671, -178, 16],
  [10.067, 49, 0, 249, 1230, 536, -117, 13],
  [10.327, -33, 223, 93, 1114, 465, -103, 7],
  [10.477, 310, -284, 123, 995, 435, -34, 7],
  [10.652, -122, 228, 128, 1127, 438, -185, 7],
  [10.757, 402, -338, 93, 963, 368, -60, 5],
  // The two lobes of the tail strike separately. A slower plume follows the collapse.
  [11.105, 419, 65, 99, 994, 315, -197, 6],
  [11.134, 104, 0, 158, 1256, 532, -205, 9],
  [11.292, -204, 0, 112, 1345, 562, -261, 8],
  [11.427, -323, 24, 96, 1290, 381, -253, 5],
  [11.629, -103, 0, 122, 1095, 472, -151, 7],
];

/** Connected streams of water launched by one stroke. Each sweep ends in a tapered finger.
 * Only their combined thickness is visible. The same paths are reused for every crossing. */
export function sprayOfKun(bank: Bank) {
  const water: number[] = [];
  let first = Infinity;
  for (const [event, impact] of IMPACTS.entries()) {
    const [time, x, depth, radius, lift, out, lean, fans] = impact;
    // The offline wave bake and both meshes use the same event sequence and seeds.
    if (waterFor(time) !== bank) continue;
    for (const side of [-1, 1]) {
      if (depth * side < -.83 * radius) continue;
      for (let fan = 0; fan < fans; fan++) {
        const random = (n: number) => chance(event, side, fan, n);
        const arc = Math.PI * (fan + random(0)) / fans;
        const start = time + .164 * random(1);
        const reach = radius * (.74 + .42 * random(2));
        const rise = lift * (.54 + .57 * random(3) ** 1.54) * (side < 0 ? .79 : 1);
        const forward = out * (.53 + .61 * random(4));
        for (let finger = 0; finger < 4; finger++) {
          const n = 211 * finger + 7;
          const angle = arc + (random(n) - .5) * .66;
          const dx = Math.cos(angle); const dz = side * Math.sin(angle);
          const height = rise * (.79 + .36 * random(n + 1));
          const when = start + .093 * random(n + 2);
          const push = forward * (.71 + .57 * random(n + 3));
          const width = 41 + 71 * random(n + 4);
          first = Math.min(first, when);
          water.push(x + reach * dx, depth + reach * dz, when, side * width,
            dx * push + lean, dz * push, height, random(n + 5));
        }
      }
    }
  }
  return { first, data: new Float32Array(water) };
}
