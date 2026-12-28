import type { Point } from '@daoyuan/world-map/atlas';
import { CHEST, CHEST_SHEET, type Run } from '../art/chest';
import { arch, chance, clamp, mix, smooth, TURN } from '../math';

const { waits, pulls, lands, trail, gap } = CHEST;
const coffer = CHEST_SHEET.coffer.runs;
const people = CHEST_SHEET.people.runs;
const quiet = CHEST_SHEET.quiet.runs;

/** Timed like a drawn film, in twenty-fourths of a second. Most drawings are seen for two of them, a fast one for one. */
const BEATS = 24;
/** A drawing by its number on the sheet, and for how many beats it is seen. */
type Shown = readonly [drawing: number, beats: number];

/** Chosen drawings of a run, each with its beats. */
const of = ({ from }: Run, ...shown: readonly Shown[]): Shown[] => shown.map(([which, beats]) => [from + which, beats]);
/** Neighbouring drawings of a run, all for as long, and backwards if the last lies before the first. */
const through = ({ from }: Run, first: number, last: number, beats = 2) => Array.from(
  { length: Math.abs(last - first) + 1 }, (_, step): Shown => [from + first + step * Math.sign(last - first), beats],
);

/** Drawings one after the other, with the beat at which each gives way to the next. */
function strip(...parts: readonly (readonly Shown[])[]) {
  let beats = 0;
  const cuts = parts.flat().map(([drawing, long]) => ({ drawing, until: beats += long }));
  return { beats, at: (beat: number) => (cuts.find(({ until }) => beat < until) ?? cuts[cuts.length - 1]).drawing };
}
type Strip = ReturnType<typeof strip>;
/** The same without an end. */
const round = ({ beats, at }: Strip, beat: number) => at(((beat % beats) + beats) % beats);

/** The boots swing and the coffer chews, as they do all day. */
const SWINGING = strip(through(quiet.rest, 0, 15, 3));
/** Under a pointer the toes prick up and the fingertips drum under the lid. */
const LISTENING = strip(of(quiet.toes, [0, 9], [1, 3], [0, 3], [1, 3], [0, 14]));
/** A breath of wind, and her eyes fall shut for a while. */
const WAITING = strip(of(people.idle, [0, 30], [1, 5], [2, 5], [3, 5], [4, 9], [5, 5], [6, 5], [7, 5], [8, 22], [9, 4], [10, 4], [11, 5]));

/** What the coffer and whoever hangs in it do, one act after the other. */
const { coin, slurp, kick, heave, rise, swell, gasp, lick, bait, lift, lean, bite } = coffer;
const ACTS = {
  /** An arm works its way out with a coin. The tongue takes it back. */
  treasure: strip(
    of(coin, [0, 7], [1, 3]), through(coin, 2, 3), of(coin, [4, 6], [5, 4]), through(coin, 6, 7),
    of(coin, [8, 7], [7, 3], [8, 3], [7, 3], [8, 9], [9, 3], [10, 3], [11, 4], [12, 7]), through(slurp, 0, 2, 1),
    of(coin, [4, 6], [3, 3], [4, 4]), through(coin, 3, 1), of(coin, [0, 4]),
  ),
  tantrum: strip(through(kick, 0, 7), through(kick, 0, 7), of(kick, [8, 3], [9, 3], [10, 3], [11, 4])),
  /** Hold of the boots, one long pull, one that goes wrong, and then the paper. */
  rescue: strip(
    of(heave, [0, 7]), through(heave, 1, 3, 3), of(heave, [4, 5], [5, 3], [6, 3], [7, 2], [8, 5]), through(heave, 9, 11, 3), of(heave, [12, 7]),
    through(heave, 13, 15), of(heave, [16, 4]), through(heave, 17, 19), of(heave, [20, 7]), through(heave, 21, 23), of(heave, [25, 5]),
    through(heave, 26, 28, 3), of(heave, [29, 9], [30, 3], [31, 4], [32, 3], [33, 9], [34, 3], [35, 2], [36, 1], [37, 9]), through(rise, 0, 2, 3),
  ),
  sick: strip(
    of(swell, [0, 7]), through(swell, 1, 4), through(swell, 3, 1), through(swell, 2, 4), through(swell, 5, 8, 3), of(swell, [9, 4], [10, 3], [9, 2]),
    through(swell, 10, 11, 3), of(swell, [10, 3], [11, 5], [12, 1], [13, 1], [14, 2]),
  ),
  /** Out of breath, until its tongue finds the paper on its front and it eats that too. */
  relief: strip(
    of(gasp, [0, 4]), through(gasp, 1, 3), of(gasp, [4, 5]), through(gasp, 5, 7), of(gasp, [8, 3], [9, 2], [10, 3], [11, 4], [12, 6], [11, 4], [12, 5], [11, 4], [12, 5]),
    of(lick, [0, 2], [1, 4], [2, 2], [3, 3]), through(lick, 4, 6), of(lick, [7, 5]), through(lick, 8, 10), of(lick, [11, 4], [12, 2], [13, 3]), through(lick, 14, 18),
    of(lick, [19, 3]), through(lick, 20, 23, 3), of(lick, [24, 11]),
  ),
  /** Nobody ever saw a more harmless chest, and it is not quite shut. */
  lure: strip(of(bait, [0, 1])),
  greed: strip(
    through(lift, 0, 2, 3), of(lift, [3, 2], [4, 3], [5, 2], [6, 3], [7, 2], [8, 4], [9, 3], [10, 10], [11, 3], [12, 4]),
    of(lean, [0, 3], [1, 3], [2, 2], [3, 5]), through(lean, 4, 6), of(lean, [7, 5], [8, 3], [9, 5], [10, 4], [11, 9]),
  ),
  /** Shut in three beats, pressed flat, reared like a heron with a fish, one gulp and down again. */
  bite: strip(
    through(bite, 0, 2, 1), of(bite, [3, 5]), through(bite, 4, 6), of(bite, [7, 3], [8, 3], [9, 2], [10, 2], [11, 3], [12, 2], [13, 3], [14, 4], [15, 2], [16, 3]),
    through(bite, 17, 19), of(bite, [20, 3]), through(bite, 21, 23),
  ),
  /** The boots protest once more, then hang as before. */
  again: strip(through(kick, 0, 7), through(kick, 0, 3), of(kick, [8, 3], [9, 4], [10, 3], [11, 4])),
} as const;

/** The little sister on her own: through the air, on the ground, and off again. */
const { tumble, dizzy, notice, dash } = people;
const FLIES = 22;
const LANDED = strip(
  of(tumble, [8, 4], [9, 3], [10, 3]), of(dizzy, [0, 8], [1, 2], [2, 3], [3, 2], [4, 3], [2, 3], [4, 3], [5, 3], [6, 7], [7, 3], [8, 5], [9, 4], [10, 5], [11, 3], [12, 8], [13, 3], [14, 7], [15, 7]),
  through(notice, 0, 2), of(notice, [3, 8], [4, 3], [5, 5]),
);
const CHASES = strip(of(notice, [6, 3], [7, 6]), through(notice, 8, 10, 3), of(notice, [11, 4]), through(dash, 0, 3, 3));
const RUNNING = strip(through(dash, 4, 11));
const RUNS = 18;

/** The beats at which one thing follows from another. */
const TIME = (() => {
  const tantrum = ACTS.treasure.beats;
  const rescue = tantrum + ACTS.tantrum.beats;
  const sick = rescue + ACTS.rescue.beats;
  const bursts = sick + ACTS.sick.beats;
  const down = bursts + FLIES;
  const slips = down + LANDED.beats;
  const runs = slips + CHASES.beats;
  const greed = runs + RUNS;
  const bites = greed + ACTS.greed.beats;
  const again = bites + ACTS.bite.beats;
  return { tantrum, rescue, sick, bursts, lure: bursts + ACTS.relief.beats, down, slips, runs, greed, bites, again, end: again + ACTS.again.beats };
})();
/** From here on the boots swing as if nothing had happened. */
export const CHEST_ENDS = TIME.end / BEATS;
/** When something comes down on the turf: where, how hard and in which beat. */
const STAMPS = [
  [.7, .8, TIME.bursts + 2], [lands, 1, TIME.down], [.7, .75, TIME.bites + 3], [.7, 1, TIME.bites + ACTS.bite.beats - 9],
] as const;

function cofferAt(beat: number) {
  const acts: readonly (readonly [begins: number, act: Strip])[] = [
    [TIME.again, ACTS.again], [TIME.bites, ACTS.bite], [TIME.greed, ACTS.greed], [TIME.lure, ACTS.lure], [TIME.bursts, ACTS.relief],
    [TIME.sick, ACTS.sick], [TIME.rescue, ACTS.rescue], [TIME.tantrum, ACTS.tantrum], [0, ACTS.treasure],
  ];
  const [begins, act] = acts.find(([begins]) => beat >= begins) ?? acts[acts.length - 1];
  return act.at(beat - begins);
}

/** One of the sisters on her own: which drawing, where her foot is, how high that hangs in the air and how far she has turned over. */
type Figure = Readonly<{ drawing: number; x: number; high: number; turn: number }>;
const standing = (drawing: number, x: number): Figure => ({ drawing, x, high: 0, turn: 0 });

/** Steps as long as the way needs, with the first and the last one a little shorter. */
const walked = (share: number) => mix(share, smooth(share), .35);
const { sigh, stroll, leave, gust, back, halt } = people;
const SIGHS = strip(through(sigh, 0, 3), through(sigh, 4, 7, 4), through(sigh, 8, 10));
const TURNS = strip(through(leave, 0, 11));
const LEAVES = strip(through(leave, 12, 19));
/** The blast only reaches her hair. */
const CALM = strip(through(gust, 0, 2), through(gust, 3, 6), of(gust, [7, 3], [8, 2], [9, 2], [10, 3], [11, 3], [10, 2], [11, 2], [12, 3], [13, 3], [14, 3], [15, 60]), of(back, [0, 1]));
const MINDS = strip(through(back, 1, 9), of(back, [10, 3], [11, 3], [12, 9], [11, 4], [12, 9], [11, 4], [12, 12]));
const GIVES_UP = strip(of(halt, [0, 16], [1, 7]), through(sigh, 1, 3), through(sigh, 4, 7, 5), through(sigh, 8, 10, 3));
const WALK = 36;

/** The elder sister. While she holds the boots she is part of the drawings of the coffer. */
function elderAt(beat: number, idle: number): Figure | undefined {
  const sets = TIME.rescue - WALK;
  const sighs = sets - SIGHS.beats;
  // She finishes the breath of wind that she was in.
  if (beat < sighs) return standing(Math.floor((idle + beat) / WAITING.beats) > Math.floor(idle / WAITING.beats) ? people.idle.from : round(WAITING, idle + beat), waits);
  if (beat < sets) return standing(SIGHS.at(beat - sighs), waits);
  if (beat < TIME.rescue) return standing(stroll.from + Math.floor((beat - sets) / 2) % stroll.count, mix(waits, pulls, walked((beat - sets) / WALK)));
  if (beat < TIME.sick) return undefined;
  const since = beat - TIME.sick;
  if (since < TURNS.beats) return standing(TURNS.at(since), pulls);
  const stops = TIME.bursts - 5;
  if (beat < stops) return standing(round(LEAVES, since - TURNS.beats), mix(pulls, waits, walked((since - TURNS.beats) / (stops - TIME.sick - TURNS.beats))));
  const minds = TIME.runs - 4;
  if (beat < minds) return standing(CALM.at(beat - stops), waits);
  // She sees the fangs before her sister does.
  const alarmed = TIME.bites - 13;
  if (beat < alarmed) return standing(MINDS.at(beat - minds), waits);
  return standing(beat - alarmed < GIVES_UP.beats ? GIVES_UP.at(beat - alarmed) : people.idle.from, waits);
}

/** Which way her head points in each drawing of the somersault, in degrees from the right, once round and a little more. */
const HEADS = [80, 150, 300, 320, 345, 385, 450, 450];

function littleAt(beat: number): Figure | undefined {
  if (beat < TIME.bursts || beat >= TIME.greed) return undefined;
  if (beat < TIME.down) {
    const t = (beat - TIME.bursts) / FLIES;
    const round = 80 + 370 * smooth(mix(t, smooth(t), .4) * 1.04);
    const which = HEADS.reduce((best, head, at) => Math.abs(head - round) < Math.abs(HEADS[best] - round) ? at : best, 0);
    // The middle of her body comes down a little to the left of the spot on which her boot then stays.
    return { drawing: tumble.from + which, x: mix(1.75, lands - .28, t), high: 1.4 * (1 - t) + 2.7 * arch(t), turn: (round - HEADS[which]) * TURN / 360 };
  }
  if (beat < TIME.slips) {
    const since = beat - TIME.down;
    return { ...standing(LANDED.at(since), lands), high: .16 * arch(clamp((since - 3) / 5)) };
  }
  if (beat < TIME.runs) {
    const since = beat - TIME.slips;
    return standing(CHASES.at(since), lands - .75 * smooth((since - CHASES.beats + 9) / 14));
  }
  return standing(round(RUNNING, beat - TIME.runs), mix(lands - .53, 2.6, (beat - TIME.runs) / RUNS));
}

/** A coin: where it is and where its shadow, how wide its face is turned to us, how far it has rolled, and how brightly it shines. */
export type Coin = Readonly<{ at: Point; below: number; face: number; roll: number; shine: number; shown: number }>;
const FLAT = .46;
const lying = ([x, y]: readonly [number, number], shine = 0): Coin => ({ at: [x, y], below: y, face: FLAT, roll: x * 5, shine, shown: 1 });

/** Two hops on the ground, each lower than the one before. */
function hopped(from: Point, to: readonly [number, number], t: number, high: number, spins: number): Coin {
  if (t >= 1) return lying(to);
  const [first, second] = [.62, .86];
  const leg = t < first ? [0, first, high] : t < second ? [first, second, high * .17] : [second, 1, high * .04];
  const share = (t - leg[0]) / (leg[1] - leg[0]);
  const x = mix(from[0], to[0], 1 - (1 - t) ** 1.35);
  const ground = mix(-.1, to[1], smooth(t * 1.6));
  const y = (t < first ? mix(from[1], ground, share) : ground) + leg[2] * arch(share);
  // Flat once it lies: the last half turn always ends that way up.
  const face = Math.cos((1 - t) ** 1.5 * spins * TURN) * (1 - .54 * smooth((t - .8) / .2));
  return { at: [x, y], below: ground, face, roll: to[0] * 5 + (1 - t) * 9, shine: .5 * Math.abs(face), shown: 1 };
}

/** Up on its rim and home to the coffer, faster and faster, and with a hop through the gap. */
function homing([x, y]: readonly [number, number], beat: number): Coin {
  const rim = gap[0] + .75;
  const way = x - rim;
  const long = 9 + 5.4 * Math.sqrt(way);
  const up = smooth(beat / 5);
  const t = (beat - 4) / long;
  if (t < 1) {
    const far = Math.max(0, t) ** 1.7;
    const wobble = .16 * Math.sin(beat * 1.3 + x * 7) * (1 - far);
    return { at: [x - way * far, mix(y, -.12, far) + .1 * up], below: mix(y, -.12, far), face: mix(FLAT, .92 + wobble, up), roll: x * 5 + way * far / .11, shine: up * .6, shown: 1 };
  }
  const hop = (beat - 4 - long) / 7;
  return { at: [mix(rim, gap[0], hop), mix(-.02, gap[1], smooth(hop)) + .5 * arch(clamp(hop))], below: -.12, face: .9, roll: x * 5 + way / .11 + hop * 6, shine: .8, shown: hop < 1 ? 1 : 0 };
}

/** What flies out with her, and where each of it comes to lie. */
const SCATTERED = Array.from({ length: 14 }, (_, index) => {
  const far = (index + .5) / 14;
  return { to: [2.7 + 5.2 * far + .5 * (chance(index, 31) - .5), -.12 - .42 * chance(index, 32)] as const, high: 1.1 + 2.1 * chance(index, 33), late: 5 * chance(index, 34), spins: 3 + Math.round(3 * chance(index, 35)) + .5 };
});

/** Now and then one of the coins on the turf catches the light, the farthest one first. */
const glintAt = (clock: number, index: number) => smooth(1 - Math.abs(clock % 6.4 - .5 - .34 * index) / .3);

/** The coins that lie about. The trail is laid out anew each time, when the coffer comes down hard. */
function coinsAt(beat: number, clock: number): Coin[] {
  const spilled = TIME.bites + ACTS.bite.beats - 9;
  const coins = trail.map((spot, index): Coin => {
    const rolls = beat - TIME.lure - 7 - 2 * index;
    if (rolls < 0) return lying(spot, glintAt(clock, index));
    const falls = beat - spilled - 2 * (trail.length - 1 - index);
    if (falls < 0) return homing(spot, rolls);
    return hopped([gap[0] + .3, gap[1]], spot, falls / (16 + 2.2 * spot[0]), 1.3 + .12 * spot[0], 3.5);
  });
  for (const { to, high, late, spins } of SCATTERED) {
    const flown = beat - TIME.bursts + 3 - late;
    if (flown < 0) continue;
    const rolls = beat - TIME.lure - 4 - 1.3 * to[0];
    coins.push(rolls < 0 ? hopped([gap[0], gap[1]], to, flown / (20 + 2 * to[0]), high, spins) : homing(to, rolls));
  }
  // The one that she has just tested jumps out of her fingers and follows the others.
  const slipped = beat - TIME.slips;
  if (slipped >= 0) {
    const falls = slipped / 9;
    const spot = [lands - .55, -.14] as const;
    coins.push(falls < 1 ? { ...hopped([lands + .05, 1.32], spot, falls * .62, .5, 1.5), shine: .8 } : homing(spot, slipped - 9));
  }
  return coins.filter(({ shown }) => shown > 0);
}

/** How brightly the gold shines out of the coffer: a thread first, then all of it, until the fangs come out. */
function goldAt(beat: number) {
  const thread = .42 * smooth((beat - TIME.lure) / 9) * (1 + .12 * Math.sin(beat * .5));
  const open = smooth((beat - TIME.greed - 3) / 22);
  return Math.max(thread * (1 - open), open) * smooth((TIME.bites - 11 - beat) / 7);
}

/** Everything that is seen at a moment after the press. `idle` says how far the sister was in her round of waiting then. */
export function chestAt(since: number, clock: number, idle: number) {
  const beat = since * BEATS;
  const elder = elderAt(beat, idle * BEATS);
  const little = littleAt(beat);
  return {
    coffer: cofferAt(beat), elder, little, coins: coinsAt(beat, clock), gold: goldAt(beat),
    turf: STAMPS.map(([x, hard, stamped]) => ({ x, hard, age: (beat - stamped) / BEATS })).filter(({ age }) => age > 0 && age < .9),
    /** She runs past before her sister, and hangs on the boots in front of the coffer. */
    beforeElder: beat >= TIME.runs - 20,
  };
}

/** The same without a press: the drawings of the quiet sheet. A pointer counts its own time. */
export const quietAt = (clock: number, pointed: number) => ({
  coffer: pointed > 0 ? round(LISTENING, pointed * BEATS) : round(SWINGING, clock * BEATS),
  elder: quiet.idle.from + round(WAITING, clock * BEATS) - people.idle.from,
  coins: trail.map((spot, index) => lying(spot, Math.max(glintAt(clock, index), pointed > 0 ? .5 + .5 * Math.sin(pointed * 7 - index * 1.1) : 0))),
});

export const CHEST_COURSE = { lasts: () => CHEST_ENDS } as const;
