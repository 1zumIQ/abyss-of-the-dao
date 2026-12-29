import { chance, clamp, mix, smooth, TURN } from '../math';
import { EXPLODES as T } from './explosion';

/**
 * What the spell draws together before it goes off: streams of black light with violet rims. They come over the hills from all sides, wind themselves around the tower and all end in the middle of the seal on the ground. Lengths are 亿里 from there, and
 * times seconds since the press.
 */

/** So far out the spiral on the ground begins. */
export const SPIRAL = 380;
/** Numbers of a stream, in the order of `stream` in `pipelines.ts`. */
const STREAM = 12;

/**
 * The streams: from which side each comes, in turns, how far away it begins, how high it flies at most, how far it goes around on its way, in turns, how soon it falls towards the middle, whether it falls all the way from up there, 1, or first climbs, 0, half its
 * width, how blue it is, how late it sets out and how many seconds it is on its way.
 */
type Course = readonly [from: number, far: number, high: number, turns: number, bends: number, falls: number, wide: number, blue: number, late: number, takes: number];
const BROAD: readonly Course[] = [
  // Over the hills, in great arcs.
  [.55, 340, 70, .56, 1.02, 0, 11, .10, 0, 1.36], [.93, 310, 52, .62, 1.10, 0, 10, .55, .16, 1.30], [.20, 320, 78, .54, 1.00, 0, 10.5, .0, .26, 1.34], [.74, 285, 34, .66, 1.12, 0, 8.5, .35, .34, 1.20], [.40, 300, 52, .60, 1.06, 0, 9.5, .75, .10, 1.26], [.07, 275, 30, .70, 1.15, 0, 8, .15, .42, 1.16],
  // Down around the tower.
  [.62, 150, 172, 1.55, .58, 1, 4.6, .30, 1.35, 1.7], [.12, 142, 146, 1.45, .60, 1, 4.2, .05, 1.55, 1.6], [.87, 134, 112, 1.35, .62, 1, 3.8, .65, 1.15, 1.5],
];
/** Thin ones that go along with these. */
const THIN: readonly Course[] = Array.from({ length: 22 }, (_, index): Course => {
  const luck = (which: number) => chance(index, which, 131);
  const falls = index % 4 === 3 ? 1 : 0;
  return [
    (index + .7 * luck(1)) / 22, falls ? mix(110, 160, luck(2)) : mix(170, 330, luck(2)), falls ? mix(70, 178, luck(3)) : mix(8, 96, luck(3) ** 1.4), falls ? mix(1.2, 1.9, luck(4)) : mix(.5, .9, luck(4)), falls ? .6 : mix(1.05, 1.4, luck(5)), falls,
    mix(1.1, 3.0, luck(6) ** 1.5), luck(7), mix(0, .9, luck(8)) + .9 * falls, mix(1.0, 1.5, luck(9)),
  ];
});
const ALL = [...THIN, ...BROAD];

/** How far all of it has turned about the tower, in radians: slowly at first, and faster and faster as it is drawn in. */
const turnedAt = (since: number) => .16 * (since - T.gathers) + 1.5 * smooth((since - T.contracts) / (T.held - T.contracts)) ** 2;

/** All streams at a moment: the way of each, its form, how far its head has come and its tail has followed, and how brightly it shines. */
export function streamsAt(since: number): Float32Array | undefined {
  if (since < T.gathers || since > T.held + .15) return undefined;
  const turned = turnedAt(since);
  const rows = new Float32Array(ALL.length * STREAM);
  for (const [index, [from, far, high, turns, bends, falls, wide, blue, late, takes]] of ALL.entries()) {
    const luck = chance(index, 137);
    const head = 1.06 * clamp((since - T.gathers - late) / takes) ** 1.35;
    // In the end each is drawn in, and is gone before everything holds its breath.
    const tail = clamp((since - T.contracts - .22 * luck) / (T.held - T.contracts - .22)) ** 1.7;
    rows.set([from * TURN + turned, far, high, turns * TURN, bends, falls, wide, luck, head, tail, smooth(head / .1) * (1 - smooth((tail - .93) / .07)), blue], index * STREAM);
  }
  return rows;
}

/** The spiral on the ground: how far in its arms have come, how much of its rim has been drawn in by now, how far it has turned, and how strongly it shows. */
export function spiralAt(since: number): Readonly<{ comes: number; goes: number; turned: number; shine: number }> | undefined {
  if (since < T.gathers - .1 || since > T.held + .1) return undefined;
  const comes = clamp((since - T.gathers + .1) / (T.arrives + .15 - T.gathers));
  const goes = clamp((since - T.contracts) / (T.held - T.contracts));
  return { comes: SPIRAL * (1 - comes ** 1.5), goes: SPIRAL * (1 - goes ** 1.9), turned: 1.5 * turnedAt(since), shine: smooth((since - T.gathers + .1) / .5) * (1 - .85 * smooth(goes / .8)) };
}

/** The spot in the middle where all of it runs together: how large its star is, in 亿里, how brightly it burns, and how far what lies around it on the ground is drawn in. While everything holds its breath there is nothing but this one spark. */
export function focusAt(since: number): Readonly<{ wide: number; shine: number; drawn: number }> | undefined {
  if (since < T.arrives - .22 || since > T.shaft + .06) return undefined;
  const swells = smooth((since - T.arrives) / (T.contracts - T.arrives));
  const drawn = smooth((since - T.contracts) / (T.held - T.contracts));
  const waits = smooth((since - T.held + .06) / .22);
  return { wide: mix(mix(mix(20, 30, swells), 44, drawn), 13, waits), shine: smooth((since - T.arrives + .22) / .24) * mix(.86, 1, drawn), drawn };
}

/** What flies along with the streams, spark by spark: how long ago the first set out, until when more do, for how many seconds each is on its way, and how strongly they shine. */
export function motesAt(since: number): Readonly<{ age: number; until: number; lives: number; amount: number }> | undefined {
  const age = since - T.gathers - .1;
  if (age <= 0 || since > T.held + .1) return undefined;
  return { age, until: T.held - T.gathers - .75, lives: 1.9, amount: smooth(age / .4) * (1 - smooth((since - T.held + .12) / .2)) };
}
/** And what climbs up along the ray in the middle of the tower. */
export function climbingAt(since: number): Readonly<{ age: number; until: number; lives: number; amount: number; climbs: number }> | undefined {
  const age = since - T.arrives + .2;
  return age <= 0 || since > T.held + .1 ? undefined : { age, until: T.held - T.arrives - .6, lives: 1.5, amount: smooth(age / .4) * (1 - smooth((since - T.held + .12) / .2)), climbs: 205 };
}
