import type { Point } from '@daoyuan/world-map/atlas';
import { chance, mix } from '../math';

/**
 * Where a strand is held, which way it leaves that, in radians from the right upwards, how low it can hang before it lies on something, and how firmly it lies along that way, from 0 to 1, as on somebody who lies on her back herself.
 * `rests` are the spots on which it comes to lie instead, evenly from where it is held to its tip, and `weighs` is how many times its weight pulls at it.
 */
export type Held = Readonly<{ at: Point; way: number; floor: number; firm?: number; rests?: readonly Point[]; weighs?: number }>;
/** What hangs on her: how long it is, in 亿里, in how many joints, how stiff it leaves the spot where it is held, how much the wind takes it along, how soon it comes to rest, how much heavier its end is, and how much of every step she takes it goes along at once. */
export type Strand = Readonly<{ long: number; joints: number; stiff: number; light: number; calms: number; heavy: number; goes: number }>;

/** Steps in a second. They are the same at any frame rate, so the same second always looks the same. */
const STEPS = 120;
/** For so many seconds they have hung before she is touched, so that they have come to rest. */
const HUNG = 1.6;
const GRAVITY = 17;

/** Where on a smooth line through some spots one is after such a share of them. */
function onLine(spots: readonly Point[], share: number): Point {
  const last = spots.length - 1;
  const from = Math.min(Math.floor(share * last), last - 1);
  const u = share * last - from;
  const [a, b, c, d] = [-1, 0, 1, 2].map((step) => spots[Math.max(0, Math.min(last, from + step))]);
  const between = (axis: 0 | 1) => .5 * (2 * b[axis] + (c[axis] - a[axis]) * u + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * u * u + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * u ** 3);
  return [between(0), between(1)];
}

/**
 * Strands that follow whoever wears them: each is a row of joints that keep their distance, fall by their weight and are carried by the wind. A frame asks for a moment. The way there is gone in steps of one length, from the last one asked for or, if
 * that lies later, from before the beginning.
 */
export function createStrands(strands: readonly Strand[], heldAt: (strand: number, time: number) => Held, windAt: (time: number) => Point) {
  const states = strands.map(({ joints }) => ({ now: new Float32Array(joints * 2), before: new Float32Array(joints * 2) }));
  let step = -1;
  const part = ({ long, joints }: Strand) => long / (joints - 1);

  function begin() {
    step = 0;
    for (const [index, strand] of strands.entries()) {
      const { at: [x, y], floor } = heldAt(index, 0);
      const { now, before } = states[index];
      for (let joint = 0; joint < strand.joints; joint++) {
        // At rest they hang, a little behind her.
        const down = joint * part(strand);
        now[joint * 2] = before[joint * 2] = x - .22 * down * strand.light;
        now[joint * 2 + 1] = before[joint * 2 + 1] = Math.max(floor, y - down * .97);
      }
    }
  }
  function advance() {
    step += 1;
    const time = step / STEPS - HUNG;
    const [blows, lifts] = windAt(time);
    for (const [index, strand] of strands.entries()) {
      const { joints, stiff, light, calms, heavy, goes } = strand;
      const { now, before } = states[index];
      const { at: [x, y], way, floor, firm = 0, rests, weighs = 1 } = heldAt(index, time);
      const long = part(strand);
      const went: Point = [(x - now[0]) * goes, (y - now[1]) * goes];
      for (let joint = 1; joint < joints; joint++) {
        const share = joint / (joints - 1);
        const [own, at] = [1 + heavy * share, joint * 2];
        // The wind comes in gusts, and these run along it.
        const gust = 1 + .55 * Math.sin(time * 7.3 - share * 4.1 + index) + .35 * Math.sin(time * 17.1 - share * 8.3 + 2 * index);
        const force: Point = [blows * light * gust / own, -GRAVITY * weighs + (lifts + .35 * Math.abs(blows) * Math.sin(time * 9.7 - share * 6 + index)) * light / own];
        for (const axis of [0, 1] as const) {
          const spot = now[at + axis] + went[axis];
          now[at + axis] = spot + (spot - went[axis] - before[at + axis]) * (1 - calms / STEPS) + force[axis] / STEPS ** 2;
          before[at + axis] = spot;
        }
        if (now[at + 1] < floor) {
          now[at + 1] = floor;
          before[at] = mix(before[at], now[at], .6);
        }
      }
      [now[0], now[1], before[0], before[1]] = [x, y, x, y];
      for (let round = 0; round < 6; round++) {
        // The first link leaves her at an angle of its own.
        const wanted: Point = [x + Math.cos(way) * long, y + Math.sin(way) * long];
        for (const axis of [0, 1] as const) now[2 + axis] = mix(now[2 + axis], wanted[axis], stiff);
        for (let joint = 1; joint < joints; joint++) {
          const [a, b] = [joint * 2 - 2, joint * 2];
          const [dx, dy] = [now[b] - now[a], now[b + 1] - now[a + 1]];
          const off = (Math.hypot(dx, dy) - long) / Math.max(Math.hypot(dx, dy), 1e-4);
          const held = joint === 1 ? 0 : .5;
          now[a] += dx * off * held;
          now[a + 1] += dy * off * held;
          now[b] -= dx * off * (1 - held);
          now[b + 1] -= dy * off * (1 - held);
        }
      }
      if (firm > 0) {
        for (let joint = 1; joint < joints; joint++) {
          for (const [axis, wanted] of (rests ? onLine(rests, joint / (joints - 1)) : [x + Math.cos(way) * long * joint, y + Math.sin(way) * long * joint]).entries()) {
            const at = joint * 2 + axis;
            before[at] = now[at] = mix(now[at], wanted, firm);
          }
        }
      }
    }
  }
  return {
    /** The joints of every strand at a moment, in pairs. They are good until the next call. */
    at(time: number): readonly Float32Array[] {
      const wanted = Math.max(0, Math.floor((time + HUNG) * STEPS));
      if (step < 0 || wanted < step) begin();
      while (step < wanted) advance();
      return states.map(({ now }) => now);
    },
  };
}

/** How a breeze moves a strand that otherwise hangs still: each joint more than the one before, and a little later. */
export function swayed(joints: Float32Array, clock: number, index: number, light: number, much: number): Float32Array {
  const moved = joints.slice();
  const count = joints.length / 2;
  for (let joint = 1; joint < count; joint++) {
    const share = joint / (count - 1);
    const far = much * light * share * share;
    moved[joint * 2] -= far * (.05 + .055 * Math.sin(clock * 1.55 - share * 2.4 + index * .8) + .02 * Math.sin(clock * 3.9 - share * 4 + index));
    moved[joint * 2 + 1] += far * (.012 + .014 * Math.sin(clock * 2.1 - share * 3 + index * 1.3));
  }
  return moved;
}

/** Her hair in three locks, the two ends of her sash, three pouches on their cords, and the tassel of the sword. */
export const WORN = {
  hair: [0, 1, 2].map((lock): Strand => ({ long: 1.22 - .13 * lock, joints: 11, stiff: .34, light: 1.15 + .25 * lock, calms: 8 + lock, heavy: 0, goes: .62 - .06 * lock })),
  sash: [0, 1].map((end): Strand => ({ long: .98 - .22 * end, joints: 9, stiff: .15, light: 1.2 + .3 * end, calms: 4, heavy: 0, goes: .45 })),
  pouches: [0, 1, 2].map((pouch): Strand => ({ long: .27 + .05 * chance(pouch, 5), joints: 3, stiff: 0, light: .12, calms: 1.6 + .5 * pouch, heavy: 1.5, goes: .3 })),
  tassel: [{ long: .52, joints: 7, stiff: 0, light: .8, calms: 4.6, heavy: .8, goes: .4 }],
} as const satisfies Readonly<Record<string, readonly Strand[]>>;
/** Joints of the longest of them. */
export const MOST_JOINTS = Math.max(...Object.values(WORN).flat().map(({ joints }) => joints));
