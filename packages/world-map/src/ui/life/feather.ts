import { FEATHER, onBend } from '../art/feather';
import { under } from '../art/ground';
import { clamp, mix, sample, smooth, TURN } from '../math';

export const FEATHER_TIME = { dip: 1.12, under: 2.43, touch: 9.53, curl: 10.14, shut: 11.33, clear: 12.91, end: 14.48 } as const;
const { dip, under: wet, touch, curl, shut, clear, end } = FEATHER_TIME;

/** The camera never leaves the bend. At the foot of the stairs it follows the last drift to the outstretched hand. */
const SHOTS = [
  // Seconds, centre, half height, least half width on a phone.
  [0, 0, 0, 390, 310], [1.45, 0, 0, 350, 280], [3.3, -21, 1, 253, 225],
  [5.05, 14, 6, 237, 226], [6.95, -9, 2, 226, 219], [8.01, -9, 24, 193, 218],
  [8.69, -21, 19, 179, 197], [9.96, -82, -23, 98, 122], [shut, -82, -23, 98, 122],
  [clear, -5, 2, 320, 245], [end, 0, 0, 400, 290],
];
export const FEATHER_COURSE = {
  lasts: () => end,
  shot: {
    // At the hand nothing but the portrait of the sage fills the view.
    times: [0, 1.57, clear, end], always: true, paint: FEATHER.sheet.wide / (FEATHER.sage.width * FEATHER.sage.size / FEATHER.scale),
    view(since: number) {
      const [, x, y, h, w] = sample(SHOTS, since);
      return { bounds: under([onBend(x - w, y - h), onBend(x + w, y + h)]), behind: FEATHER.place };
    },
  },
} as const;

/** The long painting behind the quill. Linger over the prow, the broken blade and the far steps in turn. */
const DESCENT = [
  // Seconds, centre in the long painting, pixels of it across one of the bend, distance yet to descend to the sage.
  [0, 337, 117, 1.29, 510], [2.34, 344, 201, 1.24, 510], [3.31, 321, 383, 1.23, 510],
  [4.98, 456, 803, 1.37, 510], [6.1, 386, 1284, 1.41, 475], [7.09, 358, 1654, 1.39, 245],
  [7.92, 354, 1808, 1.34, 46], [8.63, 352, 1869, 1.32, 0], [9.7, 344, 1889, 1.3, 0],
];
const { sage, hand } = FEATHER;

/** The painter of the hand and the falling quill follow the very same joints. */
export function fingerAt({ joints, angles, radius, start }: typeof hand.fingers[number], time: number) {
  let [x, y] = joints[0];
  const points = [[x, y, radius * 1.28]];
  for (const [i, angle] of angles.entries()) {
    const dx = joints[i][0] - joints[i + 1][0];
    const dy = joints[i][1] - joints[i + 1][1];
    const span = Math.hypot(dx, dy);
    const turn = mix(Math.atan2(dy, dx), angle * Math.PI / 180, smooth((time - start - .04 * i) / .57));
    x -= span * Math.cos(turn);
    y -= span * Math.sin(turn);
    points.push([x, y, radius * (1 - i * .146)]);
  }
  return points;
}

function tipAt(time: number) {
  const [x, y, radius] = fingerAt(hand.fingers[0], time)[3];
  return [sage.left + x * sage.size, sage.top + (y - radius + 1) * sage.size];
}
const [tipX, tipY] = tipAt(0);

/** The bare end of the shaft leads. It comes to rest on the index finger before the little finger starts to curl. */
const FLIGHT = [
  // Seconds, heel of quill, length, angle, visible breadth as it rolls.
  [0, -42, 58, 143, -.94, .84], [1.78, -23, 53, 129, -1.55, .98],
  [2.38, 47, 27, 92, -2.28, .51], [3.14, 26, 42, 79, -1.67, .97],
  [3.88, -72, 31, 92, -.47, .83], [4.55, -85, 41, 81, -1.24, .54],
  [5.24, -15, 62, 69, -2.16, .96], [6.09, 27, 26, 83, -2.69, .84],
  [6.83, -23, 8, 77, -1.69, .37], [7.59, -117, -27, 69, -.56, .98],
  [8.26, -151, -48, 50, -1.11, .63], [8.84, -133, -35, 41, -1.97, .9],
  [touch, tipX, tipY, 35, -1.18, 1], [curl, tipX, tipY, 35, -1.08, .96],
  [10.57, tipX, tipY, 34, -.98, .85], [10.84, tipX, tipY, 31, -1.12, .93],
  [shut, tipX, tipY, 7, -1.87, .55],
];

export function featherAt(clock: number, since: number, turn: number) {
  const a = turn - .51 + .1 * Math.sin(clock * 1.48);
  const [dx, dy] = [Math.cos(a), Math.sin(a) * .64];
  const resting = Math.atan2(dy, dx);
  const span = 197 * Math.hypot(dx, dy);
  const x = 9 * Math.sin(clock * .86);
  const y = 5 * Math.sin(clock * 1.74);
  const plunge = since >= clear ? 0 : smooth((since - .55) / 1.38);
  const [, u, v, length, angle, width] = sample(FLIGHT, Math.max(since, 0));
  // Turn about the middle of the shaft. Pick a winding once, even when the two headings pass through opposition.
  const float = resting + TURN * Math.round((a - resting) / TURN);
  const dive = angle + TURN * Math.round((turn - .51 - FLIGHT[0][4]) / TURN);
  const tilt = mix(float, dive, plunge);
  const half = span * .49;
  const grip = clamp((since - curl) / (shut - curl));
  const quill = [mix(x - half * Math.cos(tilt), u, plunge), mix(y - half * Math.sin(tilt), v, plunge), mix(span, length, plunge), tilt];
  if (grip > 0 && since < clear) {
    const [east, down] = tipAt(grip);
    const slip = smooth((grip - .5) / .3);
    quill[0] = mix(east, -144, slip);
    quill[1] = mix(down, 1, slip);
  }
  const roll = mix(.86 + .11 * Math.cos(a * 2), width, plunge);
  const visible = 1 - smooth((since - shut + .37) / .36) + smooth((since - end + .85) / .8);
  const depth = smooth((since - dip) / (wet - dip)) * (1 - smooth((since - shut - .12) / (clear - shut - .12)));
  return { quill, grip, roll, visible, depth, descent: sample(DESCENT, Math.max(since, 0)).slice(1) };
}
