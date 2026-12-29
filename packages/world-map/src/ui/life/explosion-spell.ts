import type { Point } from '@daoyuan/world-map/atlas';
import { RISE } from '../art/kun';
import { along, clamp, mix, smooth, type Keys } from '../math';
import { EXPLODES as T, waveAt } from './explosion';

/** The spell before it goes off and the light in which it does. Lengths are 亿里 on the picture, from the spot of the blast, and times seconds since the press. */

/** How high each of the three rings hangs, how wide it is from its middle, how many runes it has, and which way and how fast it turns. The lowest lies on the meadow, and the widest hangs over all. */
const RINGS = [
  { high: 1.5, wide: 50, runes: 24, turns: .30, style: 0 }, { high: 60, wide: 58, runes: 28, turns: -.40, style: 1 }, { high: 124, wide: 94, runes: 44, turns: .24, style: 2 },
] as const;

/** A thing that swings into its place and is held there with a jerk: a little too far, and back. */
const locked = (share: number) => (share <= 0 ? 0 : 1 - Math.exp(-6.5 * share) * Math.cos(9.5 * share));

/** A ring at a moment: how high and how wide it is, how far it has turned, how many of its runes are alight, how strongly it shines, how much of a jerk went through it just now and for how many seconds it has been in pieces. */
export type Ring = Readonly<{ y: number; wide: number; turned: number; runes: number; style: number; lit: number; shine: number; jerk: number; broken: number }>;
export function ringsAt(since: number): readonly Ring[] {
  const drawn = smooth((since - T.contracts) / (T.held - T.contracts));
  // The shaft goes through the highest one first.
  return RINGS.flatMap(({ high, wide, runes, turns, style }, index) => {
    const age = since - T.rings[index];
    const broken = since - T.shaft - .035 * (2 - index);
    if (age < 0 || broken > .75) return [];
    const place = locked(age / T.locks);
    // While everything holds its breath they stand still.
    const goes = Math.min(since, T.held) - T.rings[index];
    return [{
      y: high * RISE * (1 - .10 * drawn), wide: wide * mix(1.5, 1, place) * (1 - .45 * drawn), runes, style, broken: Math.max(0, broken),
      turned: turns * goes + Math.sign(turns) * (1.9 * (1 - place) + 2.6 * drawn ** 2),
      lit: clamp((age - .3) / 1.35) * 1.02, shine: smooth(age / .16) * (.72 + .5 * drawn), jerk: age < T.locks * .3 ? 0 : Math.exp(-(age - T.locks * .3) / .16),
    }];
  });
}

/** The circle under her feet, on the ground around them: it bursts into light as soon as she stands, holds her there, and breaks as the sword comes down. It is made like the ring that lies on the meadow, for it is the other end of the same spell. */
export function circleAt(since: number): Ring | undefined {
  const age = since - T.raised + .1;
  const broken = since - T.swings - .24;
  if (age < 0 || broken > .75) return undefined;
  const place = locked(age / .42);
  const drawn = smooth((since - T.contracts) / (T.held - T.contracts));
  return {
    y: 0, wide: 1.5 * mix(.4, 1, place) * (1 - .10 * drawn), runes: 18, style: 0, turned: .42 * age + 1.4 * (1 - place) + 1.6 * drawn ** 2, lit: clamp((age - .06) / .5) * 1.02,
    shine: smooth(age / .08) * (.95 + .25 * drawn), jerk: age < .12 ? 0 : Math.exp(-(age - .12) / .15) + .8 * (since < T.threads ? 0 : Math.exp(-(since - T.threads) / .15)), broken: Math.max(0, broken),
  };
}

/** The red thread: how much of its way it has gone, how much of that it has left behind again, and how strongly it shines. */
export function threadAt(since: number) {
  const gone = since - T.threads;
  if (gone <= 0 || since > T.shaft + .3) return undefined;
  const whole = T.crosses - T.threads;
  // It sets out slowly and gets ever faster, so that the camera, which draws back, has its head in sight all the way to the far bank.
  const share = clamp(gone / whole);
  return { head: gone < whole ? .04 * share + .96 * share ** 3 : 1.01, blaze: smooth(gone / .06) * (1 - smooth((gone - whole) / .16)), tail: smooth((since - T.swings - .06) / .3), shine: (.75 + .25 * smooth((since - T.contracts) / .8)) * smooth(gone / .1), shaken: gone < whole ? .10 : Math.exp(-(gone - whole) / .6) };
}

/** A ray as thin as a hair through the middle of all three rings, once the last of them has locked: where it hangs, and how the thread's shader is to draw it. It is there until the shaft comes down along it. */
export function rayAt(since: number) {
  const gone = since - T.rings[2] - T.locks - .06;
  const top = ringsAt(Math.min(since, T.shaft)).at(2);
  if (gone <= 0 || since > T.shaft + .12 || !top) return undefined;
  return { from: top.y, head: smooth(gone / .5 * .5) * 2, tail: 0, shine: (.62 + .38 * smooth((since - T.contracts) / .8)) * smooth(gone / .08), shaken: 0, thick: 1 + .7 * smooth((since - T.contracts) / .7) };
}

/** The shaft of light: how high over the ground its lower end is, how wide it is, how strongly it shines, and how it runs out. */
export function shaftAt(since: number) {
  const age = since - T.shaft;
  if (age < 0 || age > 1.5) return undefined;
  const wide: Keys = [[0, 2.2], [.1, 3.4], [.3, 5.2], [.55, 9.5], [.75, 7], [1.1, 1.6], [1.5, .2]];
  return { from: 330 * (1 - clamp(age / .1)), wide: along(wide, age), shine: 1 - smooth((age - .75) / .7) };
}

/** Where it cuts the land in two: a line from beyond one edge of the picture to beyond the other. */
export const CUT: readonly Point[] = [[-430, 2], [-260, 1], [-120, -.6], [0, 0], [120, .6], [260, -.6], [430, 1]];
/** How far to both sides the line has run, as a share of it, and how strongly it shines. */
export function cutAt(since: number) {
  const age = since - T.line;
  if (age < 0 || age > 1.1) return undefined;
  return { ran: 1 - (1 - clamp(age / .24)) ** 2.6, shine: smooth(age / .05) * (1 - smooth((age - .40) / .4)) };
}

/** The red air around it, which is there with the line and shrinks into the blast. */
export const auraAt = (since: number) => smooth((since - T.line + .06) / .14) * (1 - smooth((since - T.bursts + .10) / .15));

/** The front of the wave as one sees it: how far out it is along the ground, and how much dust it still lifts. */
export function surgeAt(since: number) {
  const gone = waveAt(since);
  if (gone < 60 || gone > 640) return undefined;
  return { gone, strong: smooth((gone - 60) / 34) * (1 - smooth((gone - 320) / 310)), high: 13 - 6 * smooth((gone - 90) / 320) };
}

/** What the river gives back: how far along the ground the first light has run over it, how strongly, and how much of the fire and of the rings shows in it. */
export function mirrorAt(since: number) {
  const age = since - T.shaft - .12;
  const fire: Keys = [[T.shaft, 0], [T.shaft + .3, .5], [T.bursts + .3, 1], [10, .82], [12.5, .5], [15, .2], [18, 0]];
  return { ran: Math.max(0, age) * 620, streak: smooth(age / .05) * (1 - smooth((age - .5) / .6)), fire: along(fire, since) };
}
