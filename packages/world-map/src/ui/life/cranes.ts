import type { Point } from '@daoyuan/world-map/atlas';
import { BOARDS } from '../art/cranes';
import { clamp, mix, sample, smooth, TURN } from '../math';
import { alongCurve, lengthOf, samplesOf } from './living';

const road = samplesOf({ form: 'curve', points: BOARDS });
const length = lengthOf(road);
const ROUND = 18;
const RELEASE = .1;
const RAD = TURN / 360;

/** The same measured stride, whether the basket is empty or full. */
function crossing(t: number) {
  const distance = t * 52;
  const board = (ahead: number) => alongCurve(road, clamp((distance + ahead) / length));
  const [x, y] = board(0);
  const slope = (board(10)[1] - board(-10)[1]) / 20;
  const step = distance / 46 * TURN;
  const lift = 2.8 * Math.sin(step) ** 2;
  const rim: Point = [x - 18 + 1.2 * Math.sin(step), y - 42 - lift + .9 * Math.sin(2 * step - .8)];
  return { x, y, slope, step, lift, rim, shown: smooth((x - 254) / 40) * smooth((1102 - x) / 44) };
}

/** Seconds, breast, heading (90 faces us), climb, bank and distance into the vapour. */
const FLIGHT = [
  [0, 186, 273, -15, 8, 17, .77],
  [1.25, 369, 211, 18, 2, 17, .51],
  [2.04, 447, 271, 19, -8, 4, .24],
  [2.8, 505, 241, -16, 6, -24, .55],
  [3.52, 603, 252, 15, -3, -38, .85],
  [3.95, 657, 271, 65, -7, -42, .81],
  [4.46, 639, 326, 150, -14, -28, .37],
  [5.47, 509, 349, 202, 4, 6, .09],
  [6.13, 435, 236, 272, 12, 31, .24],
  [6.74, 494, 211, 350, 6, 21, .28],
  [7.66, 638, 278, 382, -13, 13, 0],
  [8.42, 763, 345, 369, 5, -9, .05],
  [9.26, 886, 238, 316, 19, -38, .38],
  [9.71, 865, 195, 243, 9, -27, .63],
  [10.25, 766, 178, 164, -9, -8, .49],
  [11.12, 653, 283, 118, -17, -35, .14],
  [11.87, 725, 413, 35, -11, -32, .08],
  [12.69, 854, 459, 5, 3, 9, .16],
  [13.68, 956, 320, -38, 13, 31, .61],
  [14.55, 1000, 223, -96, 4, 6, 1],
];

function bird(t: number, thief: boolean, since: number) {
  const alarm = smooth(since / .23) * (1 - smooth((since - .28) / .49));
  const rise = smooth((since - (thief ? .06 : .21)) / (thief ? .45 : .6));
  const stoop = smooth((since - .32) / .42) * (1 - smooth((since - 1.23) / .57));
  const leave = smooth((since - 1.16) / 1.92);
  // The second bird takes a wider turn and cuts across the first one's wake.
  const chase = t - .97 - .12 * Math.sin(1.6 * t);
  const at = Math.max(0, (thief ? t : chase) - .2 * rise);
  const [, x, y, heading, climb, roll, depth] = sample(FLIGHT, at);
  const far = mix(depth, 1, leave);
  const size = (thief ? 1 : .93) * (1 - far * .34);
  const yaw = heading * RAD;
  const pitch = (climb + (thief ? 27 * alarm - 10 * stoop : -14 * stoop) + 12 * leave) * RAD;
  const bank = (roll + (thief ? -21 * alarm : 14 * Math.cos(t * 2.1))) * RAD;
  const beat = TURN * (t * (thief ? 1.17 : 1.29) + .13 * Math.sin(t * 2.8) + (thief ? .37 : .11) * smooth(since / .72));
  const glide = smooth((Math.abs(roll) - 9) / 22) * (1 - alarm);
  const dip = smooth((at - 10.2) / 1.58) * smooth((12.81 - at) / 1.03);
  // The thief climbs first. The other stoops after the fruit and passes underneath on the return turn.
  const level = y + (thief ? 0 : 39 * Math.sin(t * 1.85) + 132 * dip);
  const height = mix(level, 101, rise * (thief ? .75 : .22) + .25 * leave)
    + size * (1 - glide) * 4 * Math.cos(beat - .45);

  // Project the two shoulders separately. In a bank the nearer wing can cross the breast and hide the legs.
  const [cy, sy, cp, sp, cb, sb] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(bank), Math.sin(bank)];
  const on = (forward: number, across = 0, up = 0): Point => {
    const side = across * cb - up * sb;
    const high = up * cb + across * sb;
    const along = forward * cp - high * sp;
    return [x + size * (along * cy - side * sy), height + size * (.43 * (along * sy + side * cy) - .9 * (high * cp + forward * sp))];
  };
  const recoil = thief ? alarm : 0;
  const gape = thief ? smooth((since - .065) / .071) * (1 - smooth((since - .38) / .23)) : 0;
  const reach = 49 - 12 * recoil;
  const raise = 6 + 10 * recoil - (thief ? 9 : 13) * stoop + 1.5 * Math.sin(beat - .6);
  const head = on(reach, 0, raise);
  const bill = on(reach + 20, 0, raise - 6);
  const shown = smooth((at - .78) / .52) * smooth((14.3 - t) / .91) * (1 - leave);
  // Disappear in turn behind the hanging cliff, then cross the same falls in front.
  const behind = smooth((at - 2.62) / .52) * smooth((4.43 - at) / .5) * (1 - rise);
  return { on, head, bill, reach, raise, size, cy, beat, glide, recoil, gape, shown, far, behind };
}

export type Crane = ReturnType<typeof bird>;

/** The stem swings below the beak. Once loose, it travels to where the basket will be, without following it. */
function medicine(t: number, since: number, lead: Crane, walker: ReturnType<typeof crossing>) {
  const fall = since - RELEASE;
  const loose = fall > 0;
  const from = t - Math.max(0, fall);
  const beak = loose ? bird(from, true, RELEASE) : lead;
  const swing = -.36 * beak.cy + .22 * Math.sin(from * 7);
  const x = beak.bill[0] + 14 * beak.size * Math.sin(swing);
  const y = beak.bill[1] + 14 * beak.size * Math.cos(swing);
  const duration = .69 + .74 * smooth(((loose ? crossing(from).y : walker.y) - y) / 350);
  const landed = fall - duration;
  const u = clamp(fall / duration);
  const [east, down] = loose && landed < 0 ? crossing(from + duration).rim : walker.rim;
  const drift = .54 * (east - x) + 68 * beak.cy;
  const at: Point = [
    mix(x, east, smooth(u)) + u * (1 - u) * mix(drift, -88 * duration, u),
    mix(y, down - 3, u * (.16 + .84 * u)) + 4 * smooth(landed / .08) - 3 * smooth((landed - .08) / .19),
  ];
  return {
    at, landed, angle: mix(swing, .56, u) + 1.15 * Math.sin(TURN * u) + .18 * Math.sin(u * TURN * 2),
    loose, size: mix(beak.size, .79, u), shown: loose ? walker.shown : lead.shown,
  };
}

/** A tap belongs to this crossing only. A new pair comes out of the mist after the traveller is through the gate. */
export function cranesAt(age: number, sinceTap = Infinity) {
  const t = age % ROUND;
  const since = sinceTap >= 0 && sinceTap <= t ? sinceTap : -1;
  const walker = crossing(t);
  const lead = bird(t, true, since);
  const chase = bird(t, false, since);
  return { t, since, walker, lead, chase, herb: medicine(t, since, lead, walker) };
}
