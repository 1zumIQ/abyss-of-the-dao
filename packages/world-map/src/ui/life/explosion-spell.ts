import type { Point } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from '../art/explosion';
import { RISE } from '../art/kun';
import { along, clamp, mix, smooth, type Keys } from '../math';
import { EXPLODES as T, EXPLOSION_COURSE, waveAt } from './explosion';

/** The spell before it goes off and the light in which it does. Lengths are 亿里 on the picture, from the spot of the blast, and times seconds since the press. */

/**
 * The tower of seals, from the ground up: how high each hangs over the meadow, how wide it is from its middle, which way and how fast it turns, which figure is drawn in it (`SEAL` in its shader), and for how many seconds it unfolds. The great one lies
 * on the ground. Over that the tower is as narrow as a waist, and from there it opens again up to the crown, which is wider than all others. Two hoops of script float around it, one around the waist and one under the crown.
 */
const TOWER = [
  { high: 3, wide: 104, turns: .15, style: 0, takes: 1.05 },
  { high: 25, wide: 37, turns: -.62, style: 1, takes: .46 },
  { high: 43, wide: 22, turns: .95, style: 2, takes: .42 },
  { high: 52, wide: 79, turns: .34, style: 5, takes: .62 },
  { high: 63, wide: 41, turns: -.54, style: 1, takes: .46 },
  { high: 88, wide: 63, turns: .38, style: 3, takes: .50 },
  { high: 116, wide: 88, turns: -.27, style: 1, takes: .54 },
  { high: 133, wide: 99, turns: .22, style: 5, takes: .66 },
  { high: 143, wide: 57, turns: .47, style: 2, takes: .50 },
  { high: 178, wide: 118, turns: -.14, style: 4, takes: .90 },
] as const;
/** The seals that the river shows: the one on the ground, one in the middle and the crown. */
export const MIRRORED = [0, 6, 9] as const;

/** A thing that swings into its place and is held there with a jerk: a little too far, and back. */
const locked = (share: number) => (share <= 0 ? 0 : 1 - Math.exp(-6.5 * share) * Math.cos(9.5 * share));
/** For how many seconds something is left of a seal that has been struck. */
const BURNS_OUT = .5;
/** How far the tower has drawn together. */
const drawnAt = (since: number) => smooth((since - T.contracts) / (T.held - T.contracts));

/** What climbs up through the tower, wave after wave and ever faster as it draws together: how bright that makes it at a height. */
function pulseAt(since: number, high: number): number {
  const gone = since - T.seals[T.seals.length - 1] - .4;
  if (gone <= 0 || since > T.held) return 0;
  const waves = .92 * gone + .30 * Math.max(0, since - T.contracts) ** 2 - high / 230;
  if (waves <= 0) return 0;
  const share = waves % 1;
  return Math.exp(-(((share - .28) / .16) ** 2)) * smooth(gone / .5);
}

/**
 * A seal at a moment: how high and how wide it is, how far it has turned, how much of its figure is alight, how strongly it shines, how much of a jerk went through it just now, how bright what climbs through it makes it, by how much it
 * leans, as a share of a way to the right and up, and for how many seconds it has been in pieces.
 */
export type Seal = Readonly<{ y: number; wide: number; turned: number; style: number; lit: number; shine: number; jerk: number; pulse: number; lean: readonly [aside: number, up: number]; broken: number }>;
export function sealsAt(since: number): readonly (Seal | undefined)[] {
  const drawn = drawnAt(since);
  return TOWER.map(({ high, wide, turns, style, takes }, index) => {
    const age = since - T.seals[index];
    // The shaft goes through the crown first. All of them have burnt out by the time it goes off, for more red after that would flash. The one on the ground holds until the fire breaks out of it.
    const broken = index === 0 ? 2 * (since - T.bursts) : since - T.shaft - .016 * (TOWER.length - 1 - index);
    if (age < 0 || broken > BURNS_OUT) return undefined;
    const place = locked(age / takes);
    // Each grows out of the one below it and lifts off from that.
    const below = TOWER[Math.max(0, index - 1)];
    const lifts = index === 0 ? high : mix(below.high, high, Math.min(1.04, place));
    const opens = index === 0 ? mix(.10, 1, 1 - (1 - clamp(age / takes)) ** 3) : mix(.22, 1, place);
    // While everything holds its breath they stand still.
    const goes = Math.min(since, T.held) - T.seals[index];
    const sways = .075 * Math.exp(-age / .55) + .006;
    return {
      y: lifts * RISE * (1 - .15 * drawn), wide: wide * opens * (1 - (index === 0 ? .20 : .30) * drawn), style, broken: Math.max(0, broken),
      turned: turns * goes + Math.sign(turns) * (1.7 * (1 - place) + 2.8 * drawn ** 2),
      lit: clamp(age / (index === 0 ? 1.35 : takes * 1.22)) * 1.06, shine: smooth(age / .12) * (1 + .34 * drawn), jerk: age < takes * .3 ? 0 : Math.exp(-(age - takes * .3) / .17),
      pulse: pulseAt(since, high), lean: index === 0 ? [0, 0] : [sways * Math.sin(age * 9 + index * 1.9), .7 * sways * Math.cos(age * 7.3 + index * 2.7)],
    };
  });
}

/** The light that all of it sheds on the air: how high it reaches on the picture, how wide it is and how strong. It is there with the great seal, grows with the tower, and goes out as that is struck. */
export function bloomAt(since: number): Readonly<{ high: number; wide: number; shine: number }> | undefined {
  if (since < T.seals[0] || since > T.shaft + .5) return undefined;
  const drawn = drawnAt(since);
  const tower = smooth((since - T.seals[1]) / (T.seals[T.seals.length - 1] + .6 - T.seals[1]));
  return { high: mix(4, TOWER[TOWER.length - 1].high * RISE, tower) * (1 - .15 * drawn), wide: mix(92, 118, tower) * (1 - .24 * drawn), shine: smooth((since - T.seals[0]) / 1.1) * (.72 + .28 * tower + .22 * drawn + .10 * pulseAt(since, 90)) * (1 - smooth((since - T.shaft) / .5)) };
}

/** The circle under her feet, on the ground around them: it bursts into light as soon as she stands, holds her there, and breaks as the sword comes down. It is made like the seal that lies on the meadow, for it is the other end of the same spell. */
export function circleAt(since: number): Seal | undefined {
  const age = since - T.raised + .1;
  const broken = since - T.swings - .24;
  if (age < 0 || broken > BURNS_OUT) return undefined;
  const place = locked(age / .42);
  const drawn = drawnAt(since);
  return {
    y: 0, wide: 1.5 * mix(.4, 1, place) * (1 - .10 * drawn), style: 0, turned: .42 * age + 1.4 * (1 - place) + 1.6 * drawn ** 2, lit: clamp((age - .06) / .5) * 1.04, lean: [0, 0], pulse: 0,
    shine: smooth(age / .08) * (1 + .25 * drawn), jerk: age < .12 ? 0 : Math.exp(-(age - .12) / .15) + .8 * (since < T.threads ? 0 : Math.exp(-(since - T.threads) / .15)), broken: Math.max(0, broken),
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

/** The ray through the middle of all seals. It climbs with the tower and is ahead of it: each seal opens where it has just got to. How high it stands, and how the thread's shader is to draw it. It is there until the shaft comes down along it. */
export function rayAt(since: number) {
  const gone = since - T.arrives + .5;
  if (gone <= 0 || since > T.shaft + .12) return undefined;
  const top = TOWER[TOWER.length - 1].high;
  const climbs: Keys = [[T.arrives - .5, 0], ...T.seals.slice(1).map((moment, index): readonly [number, number] => [moment + .06, TOWER[index + 1].high]), [T.seals[T.seals.length - 1] + .7, top + 26]];
  return { from: along(climbs, since) * RISE * (1 - .15 * drawnAt(since)), head: 2, tail: 0, shine: (.70 + .42 * drawnAt(since)) * smooth(gone / .1), shaken: 0, thick: 1 + 1.1 * drawnAt(since) };
}

/** The shaft of light: how high over the ground its lower end is, how wide it is, how strongly it shines, and how it runs out. */
export function shaftAt(since: number) {
  const age = since - T.shaft;
  if (age < 0 || age > 1.5) return undefined;
  const wide: Keys = [[0, 2.2], [.1, 3.4], [.3, 5.2], [.55, 9.5], [.75, 7], [1.1, 1.6], [1.5, .2]];
  return { from: 330 * (1 - clamp(age / .1)), wide: along(wide, age), shine: 1 - smooth((age - .75) / .7) };
}

/** Where it cuts the land in two: a line from beyond one edge of the picture to beyond the other, unless that is very wide. */
export const CUT: readonly Point[] = [[-430, 2], [-260, 1], [-120, -.6], [0, 0], [120, .6], [260, -.6], [430, 1]];
/** How many times as long the line has to be to reach beyond a picture that is wider than that. Shortly before it is gone the picture shows most of the land. */
function reachesIn(aspect: number): number {
  const [west, , east] = EXPLOSION_COURSE.shot.view(T.line + .8, aspect).bounds;
  return Math.max(1, 1.05 * Math.max((west - EXPLOSION.impact[0]) / CUT[0][0], (east - EXPLOSION.impact[0]) / CUT[CUT.length - 1][0]));
}
/** How far to both sides the line has run, as a share of it, how strongly it shines and how many times as long it is. */
export function cutAt(since: number, aspect: number) {
  const age = since - T.line;
  if (age < 0 || age > 1.1) return undefined;
  return { ran: 1 - (1 - clamp(age / .24)) ** 2.6, shine: smooth(age / .05) * (1 - smooth((age - .40) / .4)), long: reachesIn(aspect) };
}

/** The red air around it, which is there with the line and shrinks into the blast. */
export const auraAt = (since: number) => smooth((since - T.line + .06) / .14) * (1 - smooth((since - T.bursts + .10) / .15));

/** The front of the wave as one sees it: how far out it is along the ground, and how much dust it still lifts. */
export function surgeAt(since: number) {
  const gone = waveAt(since);
  if (gone < 60 || gone > 640) return undefined;
  return { gone, strong: smooth((gone - 60) / 34) * (1 - smooth((gone - 320) / 310)), high: 13 - 6 * smooth((gone - 90) / 320) };
}

/** What the river gives back: how far along the ground the first light has run over it, how strongly, how much of the fire shows in it, and the seals: how high each hangs over it, how wide it is and how brightly it shines. */
export function mirrorAt(since: number) {
  const age = since - T.shaft - .12;
  const seals = sealsAt(since);
  const fire: Keys = [[T.shaft, 0], [T.shaft + .3, .5], [T.bursts + .3, 1], [T.bursts + 2.35, .82], [T.bursts + 4.85, .5], [T.bursts + 7.35, .2], [T.bursts + 10.35, 0]];
  return {
    ran: Math.max(0, age) * 620, streak: smooth(age / .05) * (1 - smooth((age - .5) / .6)), fire: along(fire, since),
    rings: MIRRORED.flatMap((index) => { const seal = seals[index]; return seal ? [seal.y, seal.wide, seal.shine * (.35 + .65 * Math.min(1, seal.lit)) * Math.max(0, 1 - seal.broken * 2), 0] : [0, 1, 0, 0]; }),
  };
}
