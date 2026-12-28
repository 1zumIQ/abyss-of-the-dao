import { BARGAIN, street } from '../art/bargain';
import { under } from '../art/ground';
import { clamp, mix, sample, smooth } from '../math';

const { stall, chase, customer, merchant } = BARGAIN;
const [TURN, NOTICE, TAKE, LEAVE, REALISE, FOLLOW] = [.46, .79, 1.57, 2.53, 2.69, 3.54];
const [DIVE, END] = [8.46, 10.5];

/** One finger, a rebuff, two fingers and a more emphatic refusal. */
const OFFERS = [
  [0, 0, 5], [.35, 0, 5], [.96, 6, 5], [1.16, 6, 5],
  [1.35, 6, 0], [1.62, 6, 10], [1.86, 5, 1], [2.14, 3, 6], [2.32, 3, 5],
  [2.73, 10, 5], [3.18, 10, 5], [3.35, 10, 0], [3.6, 10, 10],
  [3.8, 10, 0], [4.04, 8, 10], [4.29, 4, 1], [4.58, 1, 5], [4.92, 0, 5],
];

/** Finish the interrupted gesture with the hand still out. The head turns are on the same beat.
 * The stallholder keeps looking at us through the whole theft. */
export function atCounter(clock: number, since = -1) {
  if (since < TURN || since > DIVE) {
    const t = Math.max(0, since);
    const [, offer, no] = sample(OFFERS, (clock - (t < TURN ? t : 0)) % OFFERS[OFFERS.length - 1][0]);
    const finish = t < TURN ? smooth(t / .28) : 0;
    return {
      small: true, customer: stall.offer + mix(offer, 10, finish), merchant: stall.refusal + mix(no, 5, finish),
      opacity: t > DIVE ? smooth((t - DIVE - .8) / 1.16) : 1,
    };
  }
  const look = 7 * smooth((since - TURN) / (NOTICE - TURN));
  return {
    small: false, opacity: 1,
    customer: since < TAKE ? chase.turn + look : since < LEAVE ? chase.snatch + Math.round(15 * (since - TAKE) / (LEAVE - TAKE)) : undefined,
    merchant: since < REALISE ? chase.stare + look : since < FOLLOW ? chase.spring + Math.round(15 * (since - REALISE) / (FOLLOW - REALISE)) : undefined,
  };
}

/** Seconds, soles on the tracing, blade pitch and apparent size. The turn happens out of sight behind the first ridge. */
const TURN_BACK = 4.84;
const RIDGE = [
  [3.88, 486, 330, -26, .97],
  [4.19, 468, 291, -5, .92], [4.48, 459, 335, 17, .86], [TURN_BACK, 456, 429, 12, .76],
  [5.14, 502, 354, -21, .77], [5.67, 619, 256, -11, .78], [6.22, 782, 271, 5, .8],
  [6.76, 934, 335, 8, .83], [7.25, 1066, 269, -13, .86], [7.78, 1186, 220, -2, .8],
  [8.03, 1240, 263, 19, .73], [DIVE, 1310, 439, 31, .66],
];
const SWORD = [
  [LEAVE, ...customer, 0, 1], [2.69, 618, 552, -19, 1], [2.82, 598, 547, 10, 1],
  [3.03, 563, 560, 14, 1], [3.3, 533, 504, -22, 1], ...RIDGE,
];
const ABACUS = [
  [LEAVE, merchant[0] - 16, merchant[1] - 11, 0, 1], [2.67, 658, 521, -3, 1], [2.9, 595, 492, -12, 1],
  [3.3, 521, 429, -16, 1], ...RIDGE,
];

export function riderAt(since: number, shop: boolean) {
  const delay = FOLLOW - LEAVE - .39 * smooth((since - FOLLOW) / 2) - .32 * smooth((since - 5.6) / 2.8);
  const t = shop ? since - delay : since;
  if (t < LEAVE || t >= DIVE) return;
  const course = shop ? ABACUS : SWORD;
  const [, x, y, degrees, size] = sample(course, t);
  const pitch = degrees * Math.PI / 180;
  const jump = t - LEAVE;
  const side = t < TURN_BACK ? -1 : 1;
  const start = shop ? chase.leap : chase.scramble;
  const loop = shop ? chase.pursue : chase.escape;
  // A look over the shoulder as the fingers nearly catch the hair ribbons.
  const glance = shop ? 0 : smooth((t - 7.14) / .27) * smooth((7.99 - t) / .25);
  const pose = jump < .72 ? start + Math.round(7 * jump / .72)
    : glance ? chase.glance + Math.round(7 * glance) : loop + Math.floor((jump - .72) * 14) % 8;
  const [, u, v] = sample(course, Math.max(LEAVE, t - .25));
  const bend = (v - y) * Math.cos(pitch) - (u - x) * side * Math.sin(pitch);
  return {
    x, y, pitch, size, side, pose, behind: t > 4.2, bend: clamp(bend, -22, 23), light: smooth(Math.hypot(u - x, v - y) / 54),
  };
}

/** Leave room for both riders where they separate, then pan along the eaves. A narrow screen follows more closely. */
const CAMERA = [
  [0, 672, 543, 0], [2.24, 672, 543, 0], [3.24, 606, 499, .63],
  [4.29, 477, 348, .97], [4.98, 476, 302, 1], [5.74, 573, 255, 1],
  [7.55, 1100, 221, 1], [8.62, 1263, 290, .88], [END, 1263, 290, .88],
];
export const BARGAIN_COURSE = {
  lasts: () => END,
  shot: {
    enters: 1, leaves: 1.54,
    view(t: number, aspect: number) {
      const [, x, y, away] = sample(CAMERA, t);
      const half = mix(144, 255, smooth((aspect - .5) / 1.1)) + 139 * away;
      const high = 185 + 54 * away;
      return { bounds: under([street(x - half, y - high), street(x + half, y + high)]), behind: BARGAIN.place };
    },
  },
} as const;
