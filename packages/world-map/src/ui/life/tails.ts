import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { overlap } from '../art/ground';
import { mix, sample, smooth } from '../math';

/** Behind the flowering ridge at the head of the bamboo grove. East and north from here, in 亿里. */
export const GROVE: Point = [2993, 1156];
export const MIST: Extent = [2920, 1130, 3132, 1220];
/** Width in 亿里 by which the mist can be read. */
export const MIST_READS = 24;

/** From the root to the white tip. The two handles bend the stroke across its chord. */
export type Tail = readonly [...Point, ...Point, first: number, last: number, width: number, light: number, grain: number, loose: number];

/** The low pair follow the two banks of vapour. The higher brushes reach into the cleft, in painting order. */
const fan = [
  // Tip, first and last bend, width, how late it opens and how much light reaches it.
  [-51, 34, -21, 4, 5.4, .81, .81],
  [42, 35, -4, 4, 5.7, .67, .85],
  [-14, 50, 2, 14, 5.6, .43, .81],
  [22, 47, 12, -15, 5.6, .26, .88],
  [-58, 23, -20, 7, 5.2, 1.27, .92],
  [61, 12, -5, 1, 5.7, 1.11, 1],
  [-32, 45, -14, 19, 6.3, .15, .96],
  [50, 25, 9, -11, 5.6, .94, .98],
  [6, 56, -10, 21, 6.4, 0, 1],
];

/** Lift at the root travels out to the tips. On the return it is the outer brushes that fold first. */
export function unfurl(since: number): Tail[] {
  const time = since % 17 - .8;
  const tails: Tail[] = [];
  for (const [i, [east, north, first, last, width, delay, light]] of fan.entries()) {
    const age = time - delay;
    const left = 9.4 - time - delay * .78;
    if (age <= 0 || left <= 0) continue;
    const open = (lag: number) => smooth((age - lag) / 2.75) * smooth((left + lag) / 3.1);
    const a = open(0);
    const b = open(.38);
    const c = open(.83);
    const swing = time * (1.3 + .06 * i) - delay * 2.1 + i * 1.7;
    const roll = Math.sin(swing - 1.1);
    const lift = Math.sin(swing - 2.15);
    const show = smooth(age / 2.1) * smooth(left / 2.55);
    tails.push([
      east * .055, -4,
      east * mix(.61, 1, c) + lift * 3.6, north * mix(.53, 1, c) - 8 * (1 - c) - 2.4 * roll,
      first * a + Math.sin(swing) * 3, last * b + roll * 4.6, width, light * show, i, 1 - show,
    ]);
  }
  return tails;
}

/** Lower and upper banks of the pink mist, from the waterfall to the pines above the eastern pool. */
const banks = [
  [-66, 17, 22], [-54, 14, 32], [-38, 13, 37], [-23, 17, 41], [-8, 10, 46], [9, 1, 50],
  [22, -1, 39], [38, -3, 29], [57, -1, 13], [76, -3, 17], [92, -6, 10], [113, -16, 10], [129, -7, 3],
];

function inMist(x: number, y: number) {
  if (x < banks[0][0] || x > banks[banks.length - 1][0]) return false;
  const [, low, high] = sample(banks, x);
  return y >= low && y <= high;
}

/** A drag keeps the same spot under the finger. The root follows that spot, but the fur trails the hand on the screen. */
export function createTenthTail(discover: () => void) {
  let hand: { at: Point; held: boolean } | undefined;
  let last: { at: Point; root: Point; bend: Point; tip: Point; clock: number } | undefined;
  /** Whether it has shown for more than a twitch of the hand. */
  let waved = false;
  return {
    leave() { hand = undefined; },
    /** The reader has left the grove, and the tail with it. */
    forget() { [hand, last, waved] = [undefined, undefined, false]; },
    move(at: Point, ground: Point, scale: number, held: boolean, clock: number) {
      const before = hand?.at;
      if (!before || hand?.held !== held) {
        hand = { at, held };
        return;
      }
      const dx = (before[0] - at[0]) / scale;
      const dy = (at[1] - before[1]) / scale;
      if (!dx && !dy) return;
      hand = { at, held };
      const [east, north] = ground;
      if (!overlap(MIST, [east + Math.min(0, dx), north + Math.min(0, dy), east + Math.max(0, dx), north + Math.max(0, dy)])) return;
      const step = Math.hypot(dx, dy);
      const [x, y] = [east - GROVE[0], north - GROVE[1]];
      // A free pointer may cross between samples. A finger has carried the ground with it.
      let back = 0;
      while (!inMist(x + back * dx, y + back * dy)) {
        back += 3 / step;
        if (held || back >= 1) return;
      }
      // The two bends remember different lengths of the stroke, independent of the pointer's sampling rate.
      const previous = last?.at === before && clock - last.clock < .32 ? last : undefined;
      const follow = ([u, v]: Point = [0, 0], reach: number): Point => {
        const keep = Math.exp(-step / reach);
        const pull = reach * (1 - keep) / step;
        return [u * keep + dx * pull, v * keep + dy * pull];
      };
      last = {
        at, root: [x + back * dx, y + back * dy],
        bend: follow(previous?.bend, 9), tip: follow(previous?.tip, 43), clock,
      };
    },
    at(clock: number): Tail | undefined {
      if (!last) return;
      const { root: [x, y], bend: [a, b], tip: [u, v] } = last;
      const age = clock - last.clock;
      const loose = smooth(age / .87);
      if (loose === 1) {
        if (waved) discover();
        waved = false;
        return;
      }
      const length = Math.hypot(u, v);
      const strength = smooth((length - .9) / 8);
      if (!strength) return;
      waved ||= strength > .6;
      const flick = .22 * Math.sin(clock * 4.1) + .12;
      return [
        x, y, x + u + 2 * loose, y + v + .1 * length + 4 * loose,
        (b * u - a * v) / length + length * flick, -.27 * length + loose * 2,
        Math.min(5.4, length * .176), 1.38 * strength * (1 - loose), fan.length, loose,
      ];
    },
  };
}
