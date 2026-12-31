import type { Point } from '@daoyuan/world-map/atlas';
import { GINSENG, PROPS_SHEET, ROOT_SHEET } from '../art/ginseng';
import { HOLDS } from '../art/ginseng-holds';
import { along, arch, chance, clamp, mix, smooth, TURN, type Keys } from '../math';
import { BEATS, of, strip, through, type Strip } from './exposure';
import { BREEZE, BURSTS, CANOPY, dropOf, ON_POT, roomUnder, slabAt, type Drop, type Lift, type Slab, type Story, type Turn } from './ginseng';

const { runs } = ROOT_SHEET;
const {
  spring, blink, wonder, saved, berry, toss, sway, hop, wave, bow, spin, caught, peek, climb, ouch, glance, helmet, knock, proud, brace, relief, slip,
  wait, fetch, charm, don, dare, launched, dusted, shadow,
} = runs;
type Drawings = readonly (readonly [drawing: number, beats: number])[];
const beatsOf = (...parts: readonly Drawings[]) => parts.flat().reduce((sum, [, beats]) => sum + beats, 0);

/** It rummages behind its back, holds out what it has found, and winds up. Then it lets go and looks after it. */
const RUMMAGES = of(berry, [0, 2], [1, 2], [2, 5]);
const OFFERS = [...of(berry, [3, 2], [4, 4], [5, 2], [6, 3], [7, 2], [8, 13]), ...of(toss, [0, 4], [1, 1])];
const THROWS = of(toss, [2, 2], [3, 2], [4, 2], [5, 3], [6, 9], [7, 2], [8, 2], [9, 4]);
const CLIMBS = of(climb, [0, 3], [1, 2], [2, 3], [3, 2], [4, 2]);
/** It brings out the paper, wets its edge twice with its tongue and raises it. Then it slaps that onto the pot, and pats it. */
const WETS = of(charm, [0, 9], [1, 3], [2, 5], [1, 3], [2, 6], [3, 4]);

/** With the pot by its rim it straightens up. Its own arms are out of sight behind that, so any drawing will do in which they only hang there, or are behind its back. */
const HEAVES = [...of(peek, [12, 1]), ...of(berry, [2, 2])];

/** What the root does after the lift, by turns: one act after the other, the first of them while nothing of it can be seen yet. */
const INTROS: readonly (readonly Drawings[])[] = [
  [
    of(spring, [0, 15], [1, 1], [2, 2], [3, 2], [4, 1], [5, 3], [6, 2], [7, 2], [8, 2], [9, 3]), of(blink, [0, 4], [1, 1], [2, 6], [3, 2], [4, 2], [5, 2]),
    of(wonder, [0, 2], [1, 2], [2, 8], [3, 2], [4, 5]), of(saved, [0, 2], [1, 2], [2, 4], [3, 1], [4, 4], [5, 2], [6, 2], [7, 5]),
  ],
  [
    of(peek, [0, 20], [1, 2], [2, 4], [3, 1], [4, 1], [5, 4], [6, 2], [7, 14], [11, 2], [12, 4]), CLIMBS,
    of(ouch, [0, 3], [1, 1], [2, 6], [3, 2], [4, 4], [5, 2], [6, 4]),
  ],
  [
    of(peek, [10, 20], [3, 1], [2, 6], [3, 1], [4, 1], [5, 6], [6, 1], [12, 6]), CLIMBS,
    of(helmet, [0, 3], [1, 2], [2, 4], [3, 1], [4, 2], [5, 8]), of(knock, [0, 3], [1, 2], [2, 3], [1, 2], [2, 4]), of(proud, [0, 3], [1, 2], [2, 6], [1, 2], [0, 2]),
  ],
  [
    of(climb, [0, 17], [1, 3], [2, 3], [3, 2], [4, 2]), of(wait, [0, 2], [1, 2], [2, 10]), of(fetch, [0, 2], [1, 2], [2, 5], [3, 3], [4, 4]),
    [...WETS, ...of(charm, [4, 4], [5, 9])], [...HEAVES, ...of(don, [2, 3], [3, 1], [4, 4])],
  ],
];
/** The beats at which, the fourth time, it turns to its pot, has that before its feet and brings out the paper, and takes the pot up again. */
const [FETCHES, PAPERS, DONS] = [2, 3, 4].map((acts) => beatsOf(...INTROS[3].slice(0, acts)));
/** From then on it is ready for the stone. */
const READY = DONS + beatsOf(HEAVES) + 3;
/** The beats at which it shows a berry, throws it, and has nothing left to do but to be glad. From the third time on it has other things on its mind. */
const GIVES = INTROS.map((acts, turn) => {
  const from = beatsOf(...acts);
  if (turn > 1) return { shows: Infinity, throws: Infinity, glad: from };
  const shows = from + beatsOf(RUMMAGES);
  const throws = shows + beatsOf(OFFERS);
  return { shows, throws, glad: throws + beatsOf(THROWS) };
});
const COMES_OUT = INTROS.map((acts, turn): Strip => strip(...acts, ...(turn > 1 ? [] : [RUMMAGES, OFFERS, THROWS])));
/** How high its soles are over the ground by then, and at which beats it steps out of its burrow. It does so in the air, for the edge of that hides only who stands in it. */
const RISES: readonly Keys[] = [
  [[0, -3.75], [13, -3.6]],
  [[0, -3.3], [6, -3.3], [10, -2.86], [18, -2.86], [23, -2.6], [32, -2.6], [36, -2.2], [54, -2.2], [58, -1.4], [62, .3], [67, 0]],
  [[0, -3.25], [14, -3.25], [18, -2.3], [42, -2.3], [47, -1.3], [51, .3], [56, 0]],
  [[0, -3.05], [12, -2.95], [17, -2.2], [21, -.9], [24, .3], [29, 0]],
];
const STEPS_OUT = [[15.6, 20.5], [61, 67], [50, 56], [23.5, 29]] as const;
/** Where it stands then, before the near edge of the burrow and well under the stone, and how far it has to go to the left for its pot. */
const [OUTSIDE, TO_POT] = [[0, -1], -1.75] as const;

/** What it does over and over for as long as it is held up. Between two beats of it the root may leave the ground, so high. */
type Act = Readonly<{ show: Strip; leap?: readonly [from: number, to: number, high: number] }>;
const swaying: Act = { show: strip(through(sway, 0, 7, 3)) };
const hopping: Act = { show: strip(of(hop, [0, 3], [1, 1], [2, 2], [3, 2], [4, 3], [5, 2], [6, 1], [7, 3])), leap: [5, 14, .85] };
const waving: Act = { show: strip(of(wave, [0, 3], [1, 2]), ...[0, 1, 2].map(() => of(wave, [2, 2], [3, 2], [4, 3], [5, 2])), of(wave, [6, 2], [1, 2], [0, 3])) };
const bowing: Act = { show: strip(of(bow, [0, 4], [1, 2], [2, 6], [3, 2], [4, 2], [5, 14], [6, 3], [7, 8])) };
const spinning: Act = { show: strip(of(hop, [0, 3]), through(spin, 0, 6), of(sway, [1, 3])), leap: [4, 16, .35] };
const checking: Act = { show: strip(of(glance, [0, 5], [1, 2], [2, 11], [3, 2], [4, 8])) };
const boasting: Act = { show: strip(of(proud, [0, 4], [1, 3], [2, 6], [1, 3], [0, 4], [3, 2], [4, 12], [3, 2])) };
const knocking: Act = { show: strip(of(knock, [0, 5], [1, 2], [2, 3], [1, 2], [2, 7])) };
const daring: Act = { show: strip(...[0, 1, 2, 3].map(() => of(dare, [0, 4], [1, 2], [2, 3], [1, 2])), of(dare, [3, 2], [4, 16], [3, 2])) };
const ROUNDS: readonly (readonly (readonly Act[])[])[] = [
  [[swaying, hopping, hopping, swaying, waving], [swaying, bowing, swaying, spinning, hopping]],
  [[swaying, checking, swaying, waving], [checking, swaying, bowing, swaying]],
  [[boasting, swaying, knocking, boasting], [boasting, bowing, swaying, knocking]],
  [[daring, boasting, daring], [daring, swaying, boasting]],
];

/** One drawing of the root, the spot of the ground on which it stands, and how high its soles are over that: below 0 while it is in its burrow. */
type Stance = Readonly<{ drawing: number; at: Point; high: number }>;
/** So many numbers there are of each drawing. */
const EACH = HOLDS.length / (2 * ROOT_SHEET.grid[0] * ROOT_SHEET.grid[1]);
/** What other drawings hold on to in one of the root, in map units from the spot between its soles. */
function holdsOf(drawing: number) {
  const [x, y, lean, u, v, a, b] = Array.from({ length: EACH }, (_, at) => HOLDS[drawing * EACH + at] / 100);
  return { crown: [x, y] as Point, lean, palm: [u, v] as Point, hand: [a, b] as Point };
}

/** The beats at which the rounds of a lift have begun so far. Each follows from all before it, and who holds the stone for an hour has seen hundreds. */
const begun = new WeakMap<Lift, number[]>();
/** After what is played only once comes one round of small acts after the other, each time another. */
function gladAt(lift: Lift, beat: number): Omit<Stance, 'at'> {
  const choices = ROUNDS[lift.turn];
  const actsOf = (round: number) => choices[round ? Math.floor(chance(Math.round(lift.at * 10), round) * choices.length) : 0];
  const starts = begun.get(lift) ?? [0];
  begun.set(lift, starts);
  let round = starts.length - 1;
  while (starts[round] > beat) round -= 1;
  for (let left = beat - starts[round]; ; round += 1) {
    for (const { show, leap } of actsOf(round)) {
      if (left < show.beats) return { drawing: show.at(left), high: leap ? leap[2] * arch(clamp((left - leap[0]) / (leap[1] - leap[0]))) : 0 };
      left -= show.beats;
    }
    // All acts last whole beats.
    starts[round + 1] = Math.round(beat - left);
  }
}

function upAt(lift: Lift, up: number): Stance {
  const { turn } = lift;
  const beat = up * BEATS;
  const { glad } = GIVES[turn];
  if (beat >= glad) return { ...gladAt(lift, beat - glad), at: OUTSIDE };
  const [leaves, stands] = STEPS_OUT[turn];
  const out = smooth((beat - leaves) / (stands - leaves));
  const walks = turn === 3 ? beat - FETCHES : 0;
  let high = along(RISES[turn], beat) + .22 * arch(clamp(walks / 4)) + .22 * arch(clamp((walks - 9) / 6));
  // Out like a cork: up past the edge, and down on both feet.
  if (turn === 0 && beat > 13) high = beat < 18 ? mix(1.15, -3.6, ((18 - beat) / 5) ** 2) : 1.15 * (1 - clamp((beat - 18) / 3.3) ** 2);
  return { drawing: COMES_OUT[turn].at(beat), at: [OUTSIDE[0] + TO_POT * (smooth(walks / 4) - smooth((walks - 9) / 6)), OUTSIDE[1] * out], high };
}

/** For a moment it goes on beaming. Then it looks up and cannot believe it, and it ducks just too late. */
const [UNAWARE, CAUGHT] = [1.2, strip(of(caught, [0, 6], [1, 2], [2, 9]))] as const;
/** The beat at which it makes for its burrow, and how long it takes to be in there. */
const [DUCKS, DEEP] = [6.8, 3] as const;
/** What it does with the stone on its bump: it is squashed, pushes back with all it has, cannot believe that this works, and it does not. */
const CARRIED = strip(
  of(caught, [2, 3]), of(brace, [1, 2], [2, 1], [3, 1], [2, 1], [3, 1], [2, 2], [3, 2], [2, 2], [3, 2]), of(relief, [0, 3], [1, 10]), of(brace, [2, 1], [3, 1], [2, 1], [3, 1], [2, 1], [3, 1], [1, 9]),
);
const RINGS = strip(of(brace, [2, 1], [3, 1], [2, 1], [3, 1], [2, 1], [3, 1], [2, 2], [3, 2], [1, 4]), of(relief, [0, 7], [1, 2], [2, 8], [3, 1], [4, 12]));
const SLIPS = strip(of(slip, [0, 3], [1, 2], [2, 7], [3, 2], [4, 9], [5, 30]));
const FLOWN = strip(
  of(launched, [0, 3], [1, 2], [2, 9], [3, 2], [4, 22]), of(dusted, [0, 3], [1, 3], [0, 3], [1, 3], [2, 2]), of(dare, [0, 5], [1, 2], [2, 3], [1, 4]), of(shadow, [0, 6], [1, 2], [2, 6], [3, 1], [4, 30]),
);
/** It is not ready yet: it looks up, throws up its arms and pulls the pot down over its eyes. */
const SNATCHES = strip(of(caught, [0, 2]), of(don, [2, 2], [3, 1], [4, 9]));
/** What the stone presses on lies so far below the tip of the stalk. */
const GIVES_WAY = .36;

/** The root after the hand has let go. Whatever the stone comes down on has to duck, or is pressed into the ground. */
function downAt(lift: Lift, t: number, drop: Drop, slab: Slab | undefined): Stance | undefined {
  const { hits = Infinity, slips = Infinity, gives = Infinity, knocks = Infinity, lands } = drop;
  if (t >= lands) return undefined;
  const before = upAt(lift, lift.let! - lift.at);
  const under = (drawing: number, high: number, at: Point): Stance | undefined => {
    const room = roomUnder(slab, -at[1]);
    // In its burrow it is gone before the stone closes that.
    const low = Math.min(high, room - holdsOf(drawing).crown[1] + GIVES_WAY) - (at[1] > -.5 ? 3 * smooth((2.1 - room) / .9) : 0);
    return low < -4.4 ? undefined : { drawing, at, high: low };
  };
  /** Such a share of the way back into its burrow. */
  const ducked = ([x, y]: Point, share: number): Point => [x * (1 - share), y * (1 - share)];
  const beat = t * BEATS;
  if (lift.gently) {
    if (before.high < -1.2) return under(peek.from + 8, before.high, before.at);
    // It has time to see what is coming, and hops back into its burrow.
    const back = smooth((t - .16) / .3);
    return under(beat < 4 ? wonder.from + 1 : beat < 11 ? wonder.from + 2 : peek.from + 10, before.high * (1 - smooth(t / .2)) + .5 * arch(clamp((t - .16) / .3)) - 1.6 * smooth((t - .5) / .4), ducked(before.at, back));
  }
  if (hits < Infinity) {
    // Whoever was still on the way out stands there by the time the stone has come down.
    const hurries = smooth(t / .2);
    const at: Point = [mix(before.at[0], OUTSIDE[0], hurries), mix(before.at[1], OUTSIDE[1], hurries)];
    const high = before.high * (1 - hurries) + .25 * Math.abs(before.at[0] - OUTSIDE[0]) * arch(clamp(t / .2));
    const crushed = Math.min(gives, knocks);
    if (t >= crushed) return under(caught.from + (t - crushed < .05 ? 1 : 2), -1.5 * smooth((t - crushed) / .13), ducked(OUTSIDE, smooth((t - crushed) / .11)));
    const age = t - hits;
    if (lift.turn === 1) return under(age < 0 ? beat < UNAWARE ? before.drawing : CAUGHT.at(Math.min(8, beat - UNAWARE)) : CARRIED.at(age * BEATS), high, at);
    if (lift.turn === 3) {
      const isReady = (lift.let! - lift.at) * BEATS >= READY;
      return under(age >= 0 ? FLOWN.at(age * BEATS) : isReady ? dare.from : beat < UNAWARE ? before.drawing : SNATCHES.at(beat - UNAWARE), high, at);
    }
    if (age < 0) return { drawing: brace.from + (beat < 6 ? 0 : 1), at, high };
    if (t < slips) return { drawing: RINGS.at(age * BEATS), at, high: -.4 * Math.exp(-9 * age) * Math.cos(34 * age) };
    return under(SLIPS.at((t - slips) * BEATS), 0, at);
  }
  if (before.high < -1.2) return under(lift.turn ? peek.from + 8 : spring.from, before.high, before.at);
  const share = smooth((beat - DUCKS) / DEEP);
  return under(beat < UNAWARE ? before.drawing : CAUGHT.at(beat - UNAWARE), Math.max(0, before.high) * (1 - smooth(t / .1)) - 1.7 * share, ducked(before.at, share));
}

function rootAt(lift: Lift | undefined, since: number): Stance | undefined {
  if (!lift) return undefined;
  if (lift.let === undefined || since < lift.let) return upAt(lift, since - lift.at);
  return downAt(lift, since - lift.let, dropOf(lift), slabAt(lift, since));
}

/** How the leaves stand in every drawing of the root while nothing moves it: how far apart from its head, and how far they curl outwards, in radians. */
const MOODS: readonly Point[] = (() => {
  const moods: Partial<Readonly<Record<keyof typeof runs, Point | readonly Point[]>>> = {
    spring: [.5, .1], blink: [1.05, .8], wonder: [.46, .25], saved: [[.5, .3], [.6, .4], [.9, .7], [.9, .3], [1, -.15], [.95, 0], [.9, .1], [.85, .2]], berry: [.72, .35], toss: [.8, .4],
    hop: [.8, .15], bow: [.7, .5], spin: [1, .1], caught: [[.24, -.1], [1.3, .35], [1.5, .3]], peek: [[1.3, .22], [1.3, .25], [1.35, .3], [1.45, .3], [1.45, .3], [1.45, .3], [1.25, .3], [.9, .4], [1.75, .4], [1.6, .35], [1.35, .35], [1.15, .4], [1, .4]],
    climb: [1.05, .35], ouch: [[1.15, .35], [1.25, .3], [1.5, .2], [1.35, .3], [1.15, .4], [1, .4], [.85, .3]], glance: [.6, .35], relief: [.8, .2], slip: [.7, .5], wait: [.6, .3], fetch: [.8, .5], charm: [.65, .3],
    dare: [.7, .35], launched: [.6, .2], shadow: [.7, .5],
  };
  return Object.entries(runs).flatMap(([name, { count }]) => Array.from({ length: count }, (_, i): Point => {
    const mood = moods[name as keyof typeof runs] ?? [.8, .35];
    return typeof mood[0] === 'number' ? mood as Point : (mood as readonly Point[])[i];
  }));
})();

/**
 * A leaf from the spot where it grows: which way it sets out, to the right of straight up, how far it curls until its tip, how broad it is seen, and how long it is beside
 * those on its head. `out` tells how much of one under the stone has come out from there.
 */
type Leaf = Readonly<{ base: Point; angle: number; bend: number; wide: number; long: number; out?: number }>;
/** The length of a leaf in map units. */
export const LEAF = 2.3;
const [STEPS, MEMORY] = [120, 1.1];

/**
 * The leaves on its head go their own way: they spring back to how they stand, and lag behind when the head moves. This is worked out anew for every moment from
 * a second before, in steps that do not depend on the frames.
 */
function hairAt(stance: (time: number) => Stance | undefined, time: number) {
  const first = Math.floor((time - MEMORY) * STEPS);
  const last = Math.ceil(time * STEPS);
  let [spread, opens, tilt, tips]: readonly number[] = [NaN, 0, 0, 0];
  let before: Point | undefined;
  for (let step = first; step <= last; step += 1) {
    const now = stance(step / STEPS);
    if (!now) continue;
    const { crown: [x, y], lean } = holdsOf(now.drawing);
    const at: Point = [x + now.at[0], y + now.at[1] + now.high];
    const mood = MOODS[now.drawing][0];
    if (Number.isNaN(spread)) [spread, tilt] = [mood, lean];
    before ??= at;
    // A drawing stays for several steps, so its leap to the next is spread over as many.
    const [u, v] = [(at[0] - before[0]) * 9, (at[1] - before[1]) * 9];
    before = [mix(before[0], at[0], .09), mix(before[1], at[1], .09)];
    opens += ((mood + clamp(.14 * v, -.5, .6) - spread) * 300 - 11 * opens) / STEPS;
    // They clap together, but never through each other.
    spread = Math.max(.2, spread + opens / STEPS);
    tips += ((lean - clamp(.12 * u, -.7, .7) - tilt) * 260 - 12 * tips) / STEPS;
    tilt += tips / STEPS;
  }
  return { spread, tilt };
}

function bumpOn({ drawing, at, high }: Stance) {
  const { crown: [x, y], lean } = holdsOf(drawing);
  const [aside, down] = [.47, -.52];
  return { at: [at[0] + x + aside * Math.cos(lean) + down * Math.sin(lean), at[1] + high + y - aside * Math.sin(lean) + down * Math.cos(lean)] as Point, lean: lean + .52 };
}

const breezeAt = (clock: number, x: number) => BREEZE.waves.reduce<number>((sum, [high, fast, from, aside]) => sum + high * Math.sin((clock - x * BREEZE.late) * fast + from + aside * x), BREEZE.rest);
/** After every few seconds of rest an ear twitches: twice, and against the wind. */
function twitch(clock: number, key: number) {
  const every = 4.6;
  const time = Math.floor(clock / every);
  const age = clock - (time + .15 + .45 * chance(time, 71) + .05 * key) * every;
  if (chance(time, 72) < .22 && key) return 0;
  return arch(clamp(age / .13)) + .75 * arch(clamp((age - .18) / .14));
}

/** Where the leaves come out from under the edge of the stone, and how they stand there. */
const EDGE: Point = [1.86, -.62];
const PEEPS = [{ angle: .42, bend: .62, under: 0 }, { angle: 1.4, bend: .36, under: .34 }] as const;
/** Pressed flat they look larger than up on its head, so that they are found from afar. */
const FLAT = 1.22;
/** How each of them gets out, in seconds after the silence: a tip that feels its way, stops, draws back a little, pushes, and is free. The second one knows how. */
const SQUEEZES: readonly Readonly<{ out: Keys; free: number }>[] = [
  { out: [[0, 0], [.36, .24], [.56, .27], [.68, .2], [.92, .55], [1, 1]], free: .95 }, { out: [[1.16, 0], [1.33, .34], [1.46, .38], [1.54, 1]], free: 1.48 },
];
/** Both of them tremble twice, and start when the berry falls into the water. */
const TREMBLES = [2, 2.46];
const PLOPS = 3.6;

/** The leaves under the edge of the stone, `quiet` seconds after the silence. Without a drop before they have been out for long. `alert`, from 0 to 1, they hold still and prick up. */
function peepingAt(clock: number, alert: number, quiet = 99): readonly Leaf[] {
  return PEEPS.flatMap(({ angle, bend, under }, i) => {
    const { out, free } = SQUEEZES[i];
    const share = along(out, quiet);
    if (share <= .01) return [];
    const loose = quiet - free;
    // Before it is free it lies flat on the ground, pressed from above.
    const flat = 1.72 + .1 * i;
    const spring = loose < 0 ? 1 : Math.exp(-5.5 * loose) * Math.cos(17 * loose);
    const fears = TREMBLES.reduce((sum, at) => sum + (quiet > at && quiet < at + .5 ? Math.sin((quiet - at) * 62 + i) * Math.exp(-4.6 * (quiet - at)) : 0), 0);
    const starts = quiet - PLOPS - .12 * i;
    const start = starts > 0 && starts < 1 ? Math.exp(-6 * starts) * Math.sin(starts * 20) : 0;
    const idle = quiet > 4.4 ? smooth((quiet - 4.4) / .8) : 0;
    // It starts, and then it holds quite still.
    const listens = alert * (.26 + .1 * i + .11 * (1 - alert) * Math.sin(clock * 41 + 2 * i));
    const now = mix(angle, flat, spring) + .21 * fears + .4 * start - idle * (1 - alert) * (.52 * twitch(clock, i) + .07 * breezeAt(clock, 2)) - listens;
    const way: Point = [Math.sin(now), Math.cos(now)];
    const back = (1 - share) * LEAF * FLAT;
    return [{
      base: [EDGE[0] - under - way[0] * back, EDGE[1] - .3 * i - way[1] * back], angle: now, bend: mix(bend, -.12, Math.max(0, spring)), wide: mix(1, .55, clamp(spring)), long: FLAT, out: share,
    }];
  });
}

/** The pot by the middle of its mouth, how far it has gone round to the left, 0 with its mouth down and half a turn with it up, and how much of it is under water. */
export type Pot = Readonly<{ at: Point; turn: number; sunk?: number }>;
/** On its head its mouth is a little above the tip of the stalk, so that both eyes show under the near edge. */
const POT_SITS = .3;
/** It lies there on its round bottom, between the stone and the ring. */
const POT_LIES: Pot = { at: [-4.4, .72], turn: Math.PI + .24 };
const SLIDES: Readonly<Record<'x' | 'y' | 'turn', Keys>> = {
  x: [[0, 0], [.34, -.3], [.6, -1.75], [.84, -3.5], [1.1, -4.25], [1.5, -4.4]],
  y: [[0, 2.5], [.34, 2.38], [.56, 2.05], [.8, 1], [.9, 1.2], [1.04, .85], [1.3, .72]],
  turn: [[0, .02], [.34, .2], [.6, .85], [.84, 1.9], [1.1, 2.9]],
};
/** From one place to another, so high over the straight way. */
const carried = (from: Pot, to: Pot, share: number, high: number): Pot => ({
  at: [mix(from.at[0], to.at[0], share), mix(from.at[1], to.at[1], share) + high * arch(share)], turn: mix(from.turn, to.turn, share),
});
/** So many seconds after it has come to lie there it still rocks on its round bottom, less and less. */
function rocking({ at: [x, y], turn }: Pot, age: number): Pot {
  const rock = age < 0 ? 0 : .42 * Math.exp(-1.15 * age) * Math.sin(age * (6.4 + .9 * age));
  return { at: [x - 1.1 * rock, y + .18 * rock ** 2], turn: turn + rock };
}
/** Where in the pool it comes down once the stone has struck it off a head, how long it flies until there, and how long it stays afloat. */
const [POT_FALLS, FLIES, FLOATS] = [[14.4, 6.6], .82, 1.5] as const;
/** A spoon in the air, a small boat for a moment, and gone. */
function sailing({ at: [x, y], turn }: Pot, age: number): Pot | undefined {
  const [east, north] = POT_FALLS;
  const flown = clamp(age / FLIES);
  const swims = age - FLIES;
  if (swims < 0) return { at: [mix(x, east, flown), mix(y, north, flown) + 6.4 * arch(flown)], turn: mix(turn, Math.PI + TURN, flown) };
  const sunk = .22 + .1 * Math.exp(-3 * swims) * Math.cos(swims * 9) + .9 * clamp((swims - FLOATS) / 1.3) ** 1.6;
  const rocks = .3 * Math.exp(-1.4 * swims) * Math.sin(swims * 7.5) - .5 * smooth((swims - FLOATS) / 1.2);
  return sunk > 1 ? undefined : { at: [east + .5 * swims, north - 1.1 * (sunk - .22)], turn: Math.PI + rocks, sunk };
}
const onHead = ({ drawing, at, high }: Stance, off = 0, tips = 0): Pot => {
  const { crown: [x, y], lean } = holdsOf(drawing);
  return { at: [at[0] + x + Math.sin(lean) * (POT_SITS + off), at[1] + y + high + Math.cos(lean) * (POT_SITS + off)], turn: -lean + tips };
};

/** The blow with which the charm goes onto it, in beats since then. */
const shakenBy = (beat: number) => beat < 0 ? 0 : Math.exp(-.7 * beat) * Math.cos(1.6 * beat);
/** How high the pot is in the drawing from which the hands at its rim are. */
const HEAVED = 2.1;
/** The fourth time it lies beside the stone, is set down on its mouth before the root's feet, and goes from there onto its head. */
function fetchedAt(root: Stance, beat: number): Pot {
  const [x, y] = root.at;
  const stands: Pot = { at: [x + .04, y + .46 - .06 * Math.max(0, shakenBy(beat - PAPERS - beatsOf(WETS)))], turn: .06 };
  // Up with it, slowly at first, and for a moment it is over the head before it is pulled down onto that.
  const heaved = (beat - DONS) / beatsOf(HEAVES);
  if (heaved >= 1) return beat < READY ? { at: [x, y + 3.6], turn: .1 } : onHead(root, 0, .1);
  if (heaved >= 0) return { at: [x + .04 * (1 - heaved), y + .46 + 2.44 * heaved ** 1.15], turn: .06 + .04 * heaved };
  return carried(POT_LIES, stands, smooth((beat - FETCHES - 5) / 9.5), .5);
}
/**
 * In the drawings in which it has the charm or the pot in its hands these lie before that: which cell of them it is, and where. While it heaves the pot up they are at
 * the rim of that, wherever it is.
 */
function handsOf(root: Stance | undefined, pot: Pot | undefined): Readonly<{ cell: number; at: Point }> | undefined {
  if (!root) return undefined;
  if (pot && HEAVES.some(([drawing]) => drawing === root.drawing)) {
    const [cell, middle] = [PROPS_SHEET.hands.of.charm[1] + 1, HEAVED - holdsOf(don.from + 1).palm[1]];
    return { cell, at: [pot.at[0], pot.at[1] - middle] };
  }
  let before = 0;
  for (const [name, [first, last]] of Object.entries(PROPS_SHEET.hands.of)) {
    const cell = root.drawing - runs[name as keyof typeof PROPS_SHEET.hands.of].from - first;
    if (cell >= 0 && cell <= last - first) return { cell: before + cell, at: [root.at[0], root.at[1] + root.high + holdsOf(root.drawing).palm[1]] };
    before += last - first + 1;
  }
}

function potAt(lift: Lift | undefined, since: number, turn: Turn, root: Stance | undefined): Pot | undefined {
  // It lies beside the stone from the third drop until it is needed again.
  if (!lift) return turn === 3 ? POT_LIES : undefined;
  if (lift.turn < 2) return undefined;
  const dropped = lift.let === undefined ? -1 : since - lift.let;
  const { slips = Infinity, lands, hits = Infinity, knocks = Infinity } = lift.let === undefined ? { lands: Infinity } : dropOf(lift);
  if (lift.turn === 2) {
    if (dropped >= slips) {
      const gone = dropped - slips;
      return rocking({ at: [along(SLIDES.x, gone), along(SLIDES.y, gone)], turn: mix(along(SLIDES.turn, gone), POT_LIES.turn, smooth((gone - 1.1) / .3)) }, gone - 1.1);
    }
    if (dropped >= lands) return turn === 3 ? POT_LIES : undefined;
    if (!root) return undefined;
    const beat = (since - lift.at) * BEATS;
    const pushed = smooth((beat - 58) / 6);
    const rattles = beat < 14 ? .02 * Math.sin(beat * 5) * smooth((beat - 5) / 6) : 0;
    const struck = root.drawing === knock.from + 1 ? .035 * Math.sin(since * 150) : 0;
    const rings = dropped > hits ? .12 * Math.exp(-5 * (dropped - hits)) * Math.sin((dropped - hits) * 74) : 0;
    return onHead(root, mix(-.34, 0, pushed), .13 * pushed + rattles + struck + rings);
  }
  if (knocks < dropped) {
    const last = rootAt(lift, lift.let! + knocks);
    return last && sailing(onHead(last, 0, .1), dropped - knocks);
  }
  const beat = (Math.min(since, lift.let ?? Infinity) - lift.at) * BEATS;
  if (dropped >= 0 && hits === Infinity) {
    // Nobody needs it this time, so it goes back to where it lay.
    return beat < FETCHES + 5 ? POT_LIES : rocking(carried(fetchedAt(upAt(lift, lift.let! - lift.at), beat), POT_LIES, smooth(dropped / .6), .9), dropped - .55);
  }
  if (!root) return undefined;
  if (dropped < 0) return fetchedAt(root, beat);
  return beat < READY ? carried(fetchedAt(root, beat), onHead(root, 0, .1), smooth((dropped / hits - .15) / .65), 1.8) : onHead(root, 0, .1);
}

/** The charm: its upper edge, how far it leans, how far it bends round the pot, how much of it the fire has taken, and whether the root is still before it. */
type Charm = Readonly<{ at: Point; lean: number; bow: number; burnt: number; behind?: boolean }>;
function charmAt(lift: Lift | undefined, since: number, pot: Pot | undefined, root: Stance | undefined): Charm | undefined {
  if (lift?.turn !== 3 || !pot || !root) return undefined;
  const beat = (Math.min(since, lift.let ?? Infinity) - lift.at) * BEATS - PAPERS;
  const dropped = lift.let === undefined ? -1 : since - lift.let;
  const { hits = Infinity } = dropped < 0 ? {} : dropOf(lift);
  const burnt = clamp((dropped - hits - BURSTS) / .7);
  // With the stone on its way down it goes straight onto the pot, wherever it is. If that is set down gently it goes behind its back again.
  const hurries = dropped < 0 ? 0 : smooth((dropped / hits - .2) / .6);
  const away = dropped < 0 || hits < Infinity ? 0 : clamp(dropped / .22);
  if (burnt >= 1 || away >= 1 || (beat < 0 && !hurries)) return undefined;
  // The hand that slaps it on is there in one drawing, and so is the paper.
  const falls = beat >= beatsOf(WETS) ? 1 : hurries;
  const stuck: Point = [pot.at[0] - Math.sin(pot.turn) * 1.02 + .08, pot.at[1] + Math.cos(pot.turn) * 1.02];
  if (falls >= 1 && !away) return { at: stuck, lean: -pot.turn, bow: .11, burnt };
  // It comes out from behind its back, and then it goes wherever the rootlets are that have it by its upper edge.
  const [x, y] = holdsOf(root.drawing).hand;
  const hidden: Point = [root.at[0] + .8, root.at[1] + root.high + 1.5];
  const comes = smooth(beat / 2);
  const held: Point = [mix(hidden[0], root.at[0] + x, comes), mix(hidden[1], root.at[1] + root.high + y, comes)];
  const back = smooth(away);
  const goes = falls * (1 - back);
  return {
    at: [mix(mix(held[0], hidden[0] - .3, back), stuck[0], goes) + (beat < 2 ? arch(falls) : 0), mix(mix(held[1], hidden[1], back), stuck[1], goes)],
    lean: mix(.14, -pot.turn, goes ** 3), bow: .11 * goes, burnt, behind: away ? away > .45 : beat < 1.5 && falls < .3,
  };
}

/**
 * A berry: where it is, where its shadow lies, how far it has rolled, how deep it has sunk in the pool, from 0 to 1, how large it is, and whether the root is still before it. While the
 * root offers it and winds up, it is `painted` with the hands that close round it.
 */
type Berry = Readonly<{ at: Point; ground: number; roll: number; deep: number; size?: number; behind?: boolean; painted?: boolean }>;
const paintedIn = (root: Stance | undefined) => root !== undefined && root.drawing >= berry.from + 3 && root.drawing <= toss.from + 1;
/** Where it comes down outside the ring, where it stops, and the way from there to the water. */
const [FALLS_AT, STOPS_AT]: readonly [Point, Point] = [[7.4, -1.85], [8.35, -1.95]];
const TO_POOL = { x: [[0, 0], [1.2, .5], [2.6, .9], [3.7, 1.3], [4.5, 2.35], [5.6, 2.95], [7.5, 3.4]], y: [[0, 0], [1.2, .06], [2.6, .2], [3.7, .45], [4.5, 1.1], [5.6, 1.4], [7.5, 1.6]] } as const satisfies Record<string, Keys>;
/** Seconds after the thud at which it is in the water. */
const SPLASHES = 4.55;

function berryAt(lift: Lift, since: number, root: Stance | undefined): Berry | undefined {
  const { shows, throws } = GIVES[lift.turn];
  const gone = lift.let === undefined ? Infinity : lift.let;
  const thrown = lift.at + throws / BEATS;
  const shown = lift.at + shows / BEATS;
  // It comes out from behind its back a little before it is held out.
  const comes = (since - shown) * BEATS;
  if (comes < -2 || gone < shown) return undefined;
  const drop = lift.let === undefined ? undefined : dropOf(lift);
  const thud = drop && !lift.gently ? lift.let! + drop.lands : Infinity;
  const early = gone < thrown;
  const leaves = early ? Math.min(thud, gone + .25) : thrown;
  if (since < leaves) {
    const stance = rootAt(lift, Math.min(since, gone));
    if (!stance) return undefined;
    const { palm: [x, y] } = holdsOf(stance.drawing);
    const falls = early && since > gone ? 40 * (since - gone) ** 2 : 0;
    const [east, ground] = stance.at;
    const held = smooth((comes + 2) / 5);
    return { at: [east + mix(-1.12, x, held), ground + Math.max(.3, mix(1.2, y, held) + stance.high - falls)], ground, roll: 0, deep: 0, size: 1.16, behind: comes < 0, painted: paintedIn(root) };
  }
  // Over the pebbles, two hops, and it rolls out.
  const { palm } = holdsOf(toss.from + 2);
  const from: Point = early ? [0, OUTSIDE[1] + .3] : [palm[0], OUTSIDE[1] + palm[1]];
  const flies = early ? .5 : .62;
  const age = since - leaves;
  const [far, rolls] = [FALLS_AT[0] + .5, FALLS_AT[0] + .72];
  const hops = [[0, flies, early ? 1.6 : 1.5, from[0], FALLS_AT[0]], [flies, flies + .27, .5, FALLS_AT[0], far], [flies + .27, flies + .42, .14, far, rolls]] as const;
  const leg = hops.find(([, until]) => age < until);
  if (leg) {
    const [begins, until, high, x, end] = leg;
    const t = (age - begins) / (until - begins);
    const ground = mix(OUTSIDE[1], FALLS_AT[1], smooth(age / flies));
    return { at: [mix(x, end, t), (leg === hops[0] ? mix(from[1], FALLS_AT[1], t) : ground) + high * arch(t) + .24], ground, roll: age * 9, deep: 0 };
  }
  const out = 1 - Math.exp(-3.4 * (age - flies - .42));
  const x = mix(rolls, STOPS_AT[0], out);
  const y = mix(FALLS_AT[1], STOPS_AT[1], out);
  // The blow of the stone sets it going once more, and that is downhill.
  const on = since - Math.max(thud, leaves + (early ? .92 : 0));
  if (on <= 0) return { at: [x, y + .24], ground: y, roll: 5.7 + (x - rolls) * 4, deep: 0 };
  const jump = .42 * arch(clamp(on / .24)) + .1 * arch(clamp((on - .24) / .13));
  const [dx, dy] = [along(TO_POOL.x, on), along(TO_POOL.y, on)];
  const deep = clamp((on - SPLASHES) / 1.9);
  if (deep >= 1) return undefined;
  const bobs = deep > 0 ? .1 * Math.sin((on - SPLASHES) * 7) * Math.exp(-1.6 * (on - SPLASHES)) : 0;
  return { at: [x + dx, y + dy + .24 * (1 - deep) + jump + bobs - .5 * deep ** 2], ground: y + dy, roll: 5.7 + (x - rolls + dx) * 4, deep };
}

/** A bird far off that has been startled out of the wood: where it is, how far its wings are up, from -1 to 1, how large it is and which way it flies. */
export type Bird = Readonly<{ at: Point; wings: number; size: number; way: number }>;
const FLOCK = 40;
/** The trees before the cliff from which they start up, on both sides of the crown over the shore: west, east, lowest and highest. */
const WOOD = [[-30, -15.5, 12.4, 16.6], [17.5, 29, 15.4, 18.6]] as const;
/** All of them burst out of the leaves at once, each its own way, and then away over the wood, smaller and smaller. */
function birdsAt(since: number): readonly Bird[] {
  if (since < 0 || since > 3.4) return [];
  return Array.from({ length: FLOCK }, (_, i): Bird | undefined => {
    const [west, east, low, high] = WOOD[i % 5 < 3 ? 0 : 1];
    const age = since - .32 * chance(i, 51) ** 1.6;
    const lives = 1.9 + 1.1 * chance(i, 52);
    if (age < 0 || age > lives) return undefined;
    // None of them may pass before the near crown, for they are far behind that.
    const lean = (i % 5 < 3 ? -.95 : -.2) + 1.15 * chance(i, 53);
    const pace = 5.5 + 5 * chance(i, 54);
    const flies = age * (1.25 - .16 * age);
    const beat = age * (6.2 + 2.4 * chance(i, 55)) + chance(i, 56);
    const at: Point = [
      mix(west, east, chance(i, 57)) + Math.sin(lean) * pace * flies + .35 * Math.sin(age * 3.1 + i), mix(low, high, chance(i, 58)) + Math.cos(lean) * pace * flies + .1 * Math.sin(beat * TURN),
    ];
    const size = (.30 + .13 * chance(i, 59)) * smooth(age / .12) * (1 - .55 * age / lives) * smooth((lives - age) / .35);
    return { at, wings: Math.sin(beat * TURN), size, way: lean < 0 ? -1 : 1 };
  }).filter((bird) => bird !== undefined);
}

/** A leaf that has been knocked out of the crown: where it is, which way it lies, and how broad it is seen. */
export type Shed = Readonly<{ at: Point; turn: number; wide: number; size: number }>;
function shedAt(since: number): readonly Shed[] {
  if (since < 0 || since > 2.2) return [];
  return Array.from({ length: 20 }, (_, i): Shed | undefined => {
    const age = since - .14 * chance(i, 61);
    const lives = .9 + .9 * chance(i, 69);
    if (age < 0 || age > lives) return undefined;
    const [x, y] = [CANOPY[0] + 7 * (chance(i, 62) - .42), CANOPY[1] - .4 + 2.2 * (chance(i, 63) - .5)];
    const rocks = age * (4 + 2 * chance(i, 64)) + TURN * chance(i, 65);
    const out = 1 - Math.exp(-3.5 * age);
    const falls = age * (3 + 1.8 * chance(i, 66)) + 1.6 * (1 - Math.exp(-2 * age));
    const at: Point = [x + (x - CANOPY[0]) * .6 * out + .5 * Math.sin(rocks) + .8 * age, y + 1.7 * arch(clamp(age / .5)) - falls];
    return { at, turn: rocks * .7 + 1.1 * Math.sin(rocks), wide: .35 + .65 * Math.abs(Math.cos(rocks * 1.3)), size: (.13 + .09 * chance(i, 68)) * smooth((lives - age) / .3) };
  }).filter((leaf) => leaf !== undefined);
}

/** A small stone that lies loose in the ring: where it is, where its shadow lies, and how far it has turned. The thud makes it jump, and once more a little. */
type Loose = Readonly<{ at: Point; ground: number; turn: number }>;
function looseAt(thud: Mark | undefined): readonly Loose[] {
  return GINSENG.loose.map(([x, y, jumps], i): Loose => {
    const high = jumps * Math.min(1, thud?.hard ?? 0);
    const long = .46 * Math.sqrt(high);
    const age = (thud?.age ?? -1) - .015 * i;
    const up = age < 0 || !high ? 0 : high * arch(clamp(age / long)) + .22 * high * arch(clamp((age - long) / (.5 * long)));
    const gone = clamp(age / (1.5 * long || 1));
    return { at: [x + .16 * (i % 2 ? 1 : -1) * arch(gone), y + up], ground: y, turn: (i % 2 ? -1.3 : 1.1) * arch(gone) };
  });
}

/** A flake of the burning charm: it glows, goes out and drifts off with the breeze. */
type Spark = Readonly<{ at: Point; size: number; heat: number }>;
function sparksAt(since: number, [x, y]: Point): readonly Spark[] {
  return Array.from({ length: 14 }, (_, i): Spark | undefined => {
    const age = since - .12 - .6 * chance(i, 81);
    const lives = .7 + .8 * chance(i, 82);
    if (age < 0 || age > lives) return undefined;
    const rises = 2.6 * (1 - Math.exp(-1.6 * age)) * (.6 + .8 * chance(i, 83));
    return {
      at: [x + 1.1 * (chance(i, 84) - .5) + .5 * age ** 1.5 + .22 * Math.sin(age * (5 + 3 * chance(i, 85)) + i), y - .5 * chance(i, 86) + rises],
      size: (.11 + .09 * chance(i, 87)) * (1 - .4 * age / lives), heat: 1 - age / lives,
    };
  }).filter((spark) => spark !== undefined);
}
/** A drop of water in the air, drawn out along its way: from one end to the other, and how broad it is. */
type Drip = Readonly<{ from: Point; to: Point; wide: number }>;
/** What springs up where the berry or the pot falls into the pool, and falls back. */
function dripsAt({ at: [x, y], hard, age }: Mark): readonly Drip[] {
  return Array.from({ length: Math.round(28 * hard) }, (_, i): Drip | undefined => {
    const [side, own] = [2 * chance(i, 93) - 1, chance(i, 94)];
    const t = age - .06 * chance(i, 95);
    const [aside, up] = [side * (.8 + 2.6 * own) * hard, (3.4 + 4.6 * chance(i, 96)) * hard];
    const rise = up * t - 13 * t * t;
    if (t <= 0 || rise < 0) return undefined;
    const at: Point = [x + side * .9 * hard ** 1.4 + aside * t, y + .1 + rise];
    const [u, v] = [aside * .016, (up - 26 * t) * .016 + .05 * Math.sign(up - 26 * t)];
    return { from: [at[0] - u, at[1] - v], to: [at[0] + u, at[1] + v], wide: (.03 + .035 * own) * hard };
  }).filter((drip) => drip !== undefined);
}

/** The crown gives way under the stone, throws it off and rocks to rest. */
const bouncedAt = (age: number): Point => age < 0 || age > 3 ? [0, 0] : [.55 * Math.exp(-2.4 * age) * Math.sin(age * 9), -1.5 * Math.exp(-3.4 * age) * Math.cos(age * 12.5) * smooth(age / .05)];

/** Something that has happened to the ground, by the seconds since then: where, and how hard. */
type Mark = Readonly<{ at: Point; hard: number; age: number }>;
export type Scene = Readonly<{
  slab?: Slab; root?: Stance; leaves: readonly Leaf[]; /** The bump on its head: where that has its foot, and how far it leans to the right. */ bump?: Readonly<{ at: Point; lean: number }>; pot?: Pot; charm?: Charm; /** Its hands once more, where they lie before what they hold. */ hands?: Readonly<{ cell: number; at: Point }>; berries: readonly Berry[];
  /** Where the stone has struck, where crumbs of soil fly up or, from above the ground, come down, where the pool was touched, where water still sprays up from it, and where the charm has gone off. */
  dust: readonly Mark[]; crumbs: readonly Mark[]; rings: readonly Mark[]; spray: readonly Mark[]; flash?: Mark; loose: readonly Loose[];
  birds: readonly Bird[]; shed: readonly Shed[]; sparks: readonly Spark[]; drips: readonly Drip[];
  /** How far a thud shakes the reeds, and the stone the crown on which it comes down, in map units. The ring trembles with the last one. */
  shiver: number; crown: Point; thud?: Mark;
}>;
const recent = (marks: readonly Mark[], until: number) => marks.filter(({ age }) => age >= 0 && age < until);

/** Everything that is seen so many seconds into the course, or at rest. `alert` is how far the spirit has noticed a hand. */
export function sceneAt({ turn, lifts }: Story, since: number, clock: number, alert = 0): Scene {
  const lift = lifts.at(-1);
  const slab = slabAt(lift, since);
  const root = rootAt(lift, since);
  const drop = lift?.let === undefined ? undefined : dropOf(lift);
  const dropped = lift?.let === undefined ? -1 : since - lift.let;
  const pot = potAt(lift, since, turn, root);
  /** How far the head is in the pot, and how far the ground has closed over it. */
  let [capped, buried] = [0, 0];
  let leaves: readonly Leaf[] = [];
  if (!lift) leaves = peepingAt(clock, alert);
  else if (drop && dropped >= drop.lands) leaves = peepingAt(clock, alert, dropped - drop.quiet);
  else if (root) {
    const { spread, tilt } = hairAt((time) => rootAt(lift, Math.max(lift.at, time)), since);
    const { crown } = holdsOf(root.drawing);
    const [x, y] = [crown[0] + root.at[0], crown[1] + root.at[1]];
    const stone = roomUnder(slab, -root.at[1]) + root.at[1];
    // With no room for them between the stone and its head they are pressed flat, out to both sides and clear of its face.
    const pressed = smooth((LEAF + .3 + y + root.high - stone) / 1.8);
    const curl = MOODS[root.drawing][1];
    // Under the pot they stick out to the sides from below its rim, and slip out as that comes or goes.
    capped = pot ? smooth((1.2 - Math.abs(pot.at[0] - x)) / .7) * smooth((pot.at[1] - y - root.high + .75) / .5) : 0;
    leaves = [-1, 1].map((side): Leaf => {
      const free: Leaf = {
        base: [x + side * .05, y + root.high - .04], angle: mix(tilt + side * spread, side * 1.42, pressed),
        bend: side * mix(curl + .4 * (spread - MOODS[root.drawing][0]), .5, pressed), wide: mix(1, .62, pressed), long: 1,
      };
      if (!pot || !capped) return free;
      return {
        base: [mix(free.base[0], pot.at[0] + side * .98, capped), mix(free.base[1], pot.at[1] - .16, capped)],
        angle: mix(free.angle, side * (1.02 + .35 * (spread - .8)) + .5 * tilt, capped), bend: mix(free.bend, side * .42, capped), wide: mix(free.wide, .9, capped), long: 1,
      };
    });
    buried = smooth((-.75 - crown[1] - root.high) / .7);
    if (buried) leaves = buried < 1 ? leaves.map((leaf): Leaf => ({ ...leaf, long: leaf.long * (1 - buried) })) : [];
    // They have just been pressed flat under its edge, and whip up.
    const up = since - lift.at;
    if (up < .34 && lift.let === undefined) {
      const frees = smooth((up - .07) / .22);
      const flat = peepingAt(clock, alert);
      leaves = leaves.map((leaf, i): Leaf => ({
        base: [mix(flat[i].base[0], leaf.base[0], frees), mix(flat[i].base[1], leaf.base[1], frees)], angle: mix(flat[i].angle, leaf.angle, frees), bend: mix(flat[i].bend, leaf.bend, frees), wide: 1, long: mix(flat[i].long, 1, frees),
      }));
    }
  }

  const berries = lifts.flatMap((one) => berryAt(one, since, one === lift ? root : undefined) ?? []);
  const thuds = lifts.flatMap((one) => one.let === undefined ? [] : dropOf(one).thuds.map(([at, hard]): Mark => ({ at: [0, 0], hard, age: since - one.let! - at })));
  const pops = lifts.filter((one) => one.turn === 0 && (one.let ?? Infinity) > one.at + .6).map((one): Mark => ({ at: [0, 0], hard: .55, age: since - one.at - 14 / BEATS }));
  const splashes = lifts.flatMap((one): Mark[] => {
    if (one.let === undefined || one.gently) return [];
    const { knocks, lands } = dropOf(one);
    const shown = one.let > one.at + GIVES[one.turn].shows / BEATS;
    return [
      ...(shown ? [{ at: [STOPS_AT[0] + 2.4, STOPS_AT[1] + 1.1] as const, hard: .8, age: since - one.let - lands - SPLASHES }] : []),
      ...(knocks === undefined ? [] : [{ at: POT_FALLS, hard: 1.5, age: since - one.let - knocks - FLIES }]),
    ];
  });
  /** Soil that was still stuck to the stone when something stopped it in the air. */
  const falls = lifts.flatMap((one): Mark[] => {
    const hits = one.let === undefined || one.turn === 0 ? undefined : dropOf(one).hits;
    return hits === undefined ? [] : [{ at: [0, one.turn === 1 ? 2.4 : ON_POT], hard: .9, age: since - one.let! - hits }];
  });
  const back = drop?.hits !== undefined && lift?.turn === 3 ? dropped - drop.hits : -1;
  const rings = recent(splashes, 3.4);
  return {
    slab, root, leaves, ...(lift?.turn && root && capped < .2 && !buried && { bump: bumpOn(root) }), pot, charm: charmAt(lift, since, pot, root), hands: lift?.turn === 3 ? handsOf(root, pot) : undefined, berries,
    dust: recent(thuds, 2), crumbs: recent([...lifts.map((one): Mark => ({ at: [0, 7], hard: 1, age: since - one.at - .09 })), ...pops, ...falls], 1.4), rings, loose: looseAt(recent(thuds, .9).at(-1)), spray: recent(splashes, .8), drips: recent(splashes, 1).flatMap(dripsAt), sparks: back < 0 || !pot ? [] : sparksAt(back, [pot.at[0], pot.at[1] + .9]),
    ...(back >= 0 && back < .8 && { flash: { at: [OUTSIDE[0], OUTSIDE[1] + ON_POT + .1], hard: 1, age: back - BURSTS } }),
    // The charm goes through the reeds like a gust.
    shiver: [...thuds, ...(back < BURSTS ? [] : [{ hard: .9, age: back - BURSTS }])].reduce((sum, { hard, age }) => sum + (age < 0 || age > 2 ? 0 : .55 * hard * Math.exp(-3.2 * age) * Math.sin(age * 23)), 0),
    thud: recent(thuds, .7).at(-1),
    crown: drop?.back === undefined ? [0, 0] : bouncedAt(dropped - drop.back),
    birds: birdsAt(back - BURSTS - .06), shed: shedAt(drop?.back === undefined ? -1 : dropped - drop.back),
  };
}
