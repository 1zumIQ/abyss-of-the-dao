import type { Point } from '@daoyuan/world-map/atlas';
import { GOURD, GOURD_SHEET } from '../art/gourd';
import { arch, clamp, mix, smooth, TURN } from '../math';
import { of, round, strip, through } from './exposure';
import { shaken, SHAKES } from './gourd-shake';

const { home, hides } = GOURD;
const run = GOURD_SHEET.play.runs;
const quiet = GOURD_SHEET.quiet.runs;

/** The beast looks at its berry, sniffs at it, and wonders where that has come from. */
const WAITING = strip(
  of(quiet.idle, [0, 26], [1, 3], [2, 3], [3, 9], [4, 3], [3, 4], [4, 3], [3, 9], [2, 3], [1, 3], [0, 9], [9, 3], [0, 18], [10, 4], [11, 4], [0, 12]),
  of(quiet.idle, [5, 3], [6, 3], [7, 17], [8, 3], [7, 20], [6, 3], [5, 3], [0, 10]),
);
const HEEDING = strip(of(quiet.heed, [0, 2], [1, 40], [2, 3], [1, 26], [2, 3]));

/** What the beast does, one act after the other. */
const ACTS = {
  bait: strip(of(run.reach, [0, 1], [1, 1], [2, 1], [3, 2], [4, 3]), of(run.freeze, [0, 1], [1, 4], [2, 1]), of(run.curious, [0, 6])),
  caught: strip(of(run.caught, [0, 2], [1, 1], [2, 1], [3, 1], [4, 60])),
  thud: strip(of(run.thud, [0, 2], [1, 3]), of(run.dizzy, [0, 3], [1, 3], [2, 1])),
  /** A look at the gourd and one at the hat. */
  regard: strip(of(run.regard, [0, 1], [1, 6], [2, 1], [3, 6], [4, 1])),
  idea: strip(of(run.idea, [0, 1], [1, 1], [2, 3])),
  /** One leap over the berry and round behind the gourd. */
  leap: strip(of(run.leap, [0, 2], [1, 1], [2, 2], [3, 3], [4, 2], [5, 1])),
  pin: strip(of(run.pin, [0, 1], [1, 1], [2, 2])),
  swing: strip(of(run.swing, [0, 1], [1, 2], [2, 2], [3, 2], [4, 1])),
  aim: strip(of(run.aim, [0, 1], [1, 2], [2, 2])),
  slap: strip(of(run.aim, [3, 3])),
  fire: strip(through(run.fire, 0, 3)),
  /** It has kept its eyes shut to the last, and now sees what is sticking there. */
  plop: strip(of(run.plop, [1, 2], [0, 6])),
  back: strip(of(run.back, [0, 2], [1, 2], [2, 2], [3, 2], [4, 2])),
  joy: strip(of(run.joy, [0, 1], [1, 1], [2, 5], [3, 3], [4, 3])),
  /** One after the other: it flicks the hat over to its tail and corks the gourd. Then it hangs that round its neck. Then its tail throws the hat over, and it swells with pride. */
  doff: strip(of(run.doff, [0, 3], [1, 4], [2, 3], [3, 2])),
  sling: strip(of(run.sling, [0, 3], [1, 2], [2, 2], [3, 3])),
  don: strip(of(run.don, [0, 5], [1, 2], [2, 6])),
  stroll: strip(through(run.stroll, 0, 5, 1.25)),
  fling: strip(of(run.fling, [0, 2], [1, 2], [2, 1], [3, 2], [4, 2], [5, 1], [6, 1], [7, 2])),
  /** In the grass it lies in wait under the hat, as the tamer did. Then the thing at its own neck begins to shake. */
  lurk: strip(of(run.don, [2, 5], [3, 13]), of(run.sling, [3, 9]), of(run.held, [0, 24])),
  /** The arm comes up with the beast, holds it up and throws. */
  heave: strip(of(run.fling, [0, 2], [1, 17], [2, 1], [3, 2], [4, 2], [5, 1], [6, 1], [7, 2])),
  held: strip(of(run.held, [0, 5], [1, 5], [2, 9])),
  drag: strip(through(run.drag, 0, 3, 1), through(run.drag, 4, 9)),
  /** Back at its berry it soon looks as if nothing had happened. */
  settle: strip(of(run.thud, [0, 2], [1, 2]), of(run.dizzy, [0, 2]), of(run.compose, [0, 1], [1, 1], [2, 1])),
} as const;

/** The gourd stands upright for so many beats after each shake. */
const RESTS = 10;

/** The beats since the press at which one thing follows from another, for the drawings and for everything else in the scene. */
export const TIME = (() => {
  const opens = ACTS.bait.beats;
  const torn = opens + 5;
  const shuts = torn + 13;
  const stands = shuts + 8;
  const first = stands + 5;
  const second = first + SHAKES + RESTS;
  const third = second + SHAKES + RESTS;
  const pops = third + 10;
  const lands = pops + 15;
  const regards = lands + ACTS.thud.beats;
  const schemes = regards + ACTS.regard.beats;
  const hops = schemes + ACTS.idea.beats;
  const pins = hops + ACTS.leap.beats;
  const swings = pins + ACTS.pin.beats;
  const aims = swings + ACTS.swing.beats;
  const fires = aims + ACTS.aim.beats;
  const sticks = fires + 22;
  const kicks = sticks + ACTS.plop.beats;
  const again = kicks + 9;
  const shakes = [again + 8, again + 8 + SHAKES + RESTS, again + 8 + 2 * (SHAKES + RESTS)] as const;
  // The longest silence of all is the one before the stars.
  const stars = shakes[2] + SHAKES + 16;
  const doffs = stars + ACTS.joy.beats;
  const slings = doffs + ACTS.doff.beats;
  const dons = slings + ACTS.sling.beats;
  const strolls = dons + ACTS.don.beats;
  const gone = strolls + 22;
  // Now what it wears shakes in the grass, and whoever has counted before knows what comes.
  const stirs = [gone + 2, gone + 2 + SHAKES + RESTS] as const;
  const flash = stirs[1] + SHAKES + 5;
  const out = flash + 6;
  const throws = out + ACTS.held.beats;
  const seated = throws + 15;
  const end = seated + ACTS.settle.beats;
  return { opens, torn, shuts, stands, first, second, third, pops, lands, regards, schemes, hops, pins, swings, aims, fires, sticks, kicks, again, shakes, stars, doffs, slings, dons, strolls, gone, stirs, flash, out, throws, seated, end };
})();

/** The second pull, in beats since it began: the sleeve comes out, is whole for a while, and is gone. The hat holds on the longest. */
export const TAKES = { sleeve: 2, tears: 8, gone: 17, hat: 11 } as const;
/** How the thrown gourd comes out of the reeds: from which beat to which, from where to where, and how high in between. */
export const ROLLS = [[3, 9, 5.2, 2.35, .75], [9, 13, 2.35, 1.1, .42], [13, 16, 1.1, .6, .12], [16, 21, .6, .35, 0]] as const;

/** Where the beast stands behind the gourd to turn it, where it sits to watch, and where it takes its trophies. */
export const [BEHIND, WATCHES, NEAR]: readonly Point[] = [[.25, .42], [-2.05, .12], [-1.12, .06]];
/** Where it ducks into the grass, close to where the tamer was, and where he then holds it up beside his hat. */
export const [DUCKS, HANGS]: readonly Point[] = [[5.35, .2], [3.72, .2]];
/** So low it crouches there that hat, ears and eyes look out. */
const CROUCHES = -.14;

/** The beast: which drawing of the sheet that is played from, or of the quiet one before a press, where its spot is, how high that hangs in the air and how far it has turned over to the left. */
export type Figure = Readonly<{ drawing: number; x: number; y: number; /** Below 0 it has ducked so far into the grass. */ high: number; turn: number; /** How much of it the light has torn off and wound into the gourd, from 0 to 1. */ torn: number }>;
const standing = (drawing: number, [x, y]: Point, high = 0, turn = 0, torn = 0): Figure => ({ drawing, x, y, high, turn, torn });

/** Rolls through the air, by degrees to the right. Each drawing of the curled ball is seen for an eighth of a turn, and turned for what is left of that. */
function rolling([x, y]: Point, high: number, degrees: number, torn = 0): Figure {
  const eighths = Math.round(degrees / 45);
  return standing(run.tumble.from + ((eighths % 8) + 8) % 8, [x, y], high, (eighths * 45 - degrees) * TURN / 360, torn);
}
const from = (a: Point, b: Point, share: number): Point => [mix(a[0], b[0], share), mix(a[1], b[1], share)];

/** What the shaken gourd does to the beast that watches it. */
function watching(beat: number) {
  const { kicks, shakes, stars } = TIME;
  const shown = (which: number) => run.watch.from + which;
  if (beat < kicks + ACTS.back.beats) return ACTS.back.at(beat - kicks);
  const [one, two, three] = shakes.map((at) => beat - at);
  if (one < 2) return shown(0);
  if (one < 5) return shown(1);
  if (one < SHAKES + 4) return shown(2);
  if (two < 0) return shown(one < SHAKES + 6 ? 0 : 3);
  if (two > 1 && two < 4) return shown(1);
  if (two < 6) return shown(4);
  if (two < SHAKES + 2) return shown(5);
  if (three < 1) return shown(6);
  if (three < 4) return shown(7);
  return shown(three > SHAKES && beat < stars && Math.floor(beat / 3) % 2 ? 9 : 8);
}

/** Where it is and what it does. Before a press, `idle` is the beat of its round of waiting. */
export function beastAt(beat: number, idle = 0): Figure | undefined {
  const { opens, torn, shuts, pops, lands, regards, schemes, hops, pins, swings, aims, fires, sticks, kicks, stars, doffs, slings, dons, strolls, gone, stirs, flash, out, throws, seated } = TIME;
  if (beat < 0) return standing(round(WAITING, idle), home);
  if (beat < opens) return standing(ACTS.bait.at(beat), home);
  if (beat < shuts) return standing(ACTS.caught.at(beat - opens), home, .1 * smooth((beat - opens - 4) / 5), 0, clamp((beat - torn) / (shuts - torn - 1)));
  if (beat < pops) return undefined;
  if (beat < lands) {
    const t = (beat - pops) / (lands - pops);
    // As soon as one could make out its face it is whole.
    return rolling(from([-1.7, .1], home, smooth(t * 1.2)), mix(.75, 0, t ** 2) + 1.2 * arch(clamp(t)), -180 * t - 180, beat < pops + 4 ? 1 - (beat - pops) / 7 : 0);
  }
  if (beat < regards) return standing(ACTS.thud.at(beat - lands), home, .1 * arch(clamp((beat - lands - 2) / 4)));
  if (beat < schemes) return standing(ACTS.regard.at(beat - regards), home);
  if (beat < hops) return standing(ACTS.idea.at(beat - schemes), home);
  if (beat < pins) {
    const air = clamp((beat - hops - 2) / 8);
    return standing(ACTS.leap.at(beat - hops), from(home, BEHIND, air), .95 * arch(air));
  }
  if (beat < swings) return standing(ACTS.pin.at(beat - pins), BEHIND);
  if (beat < aims) return standing(ACTS.swing.at(beat - swings), BEHIND);
  if (beat < fires) return standing(ACTS.aim.at(beat - aims), BEHIND);
  if (beat < fires + 3) return standing(ACTS.slap.at(beat - fires), BEHIND);
  if (beat < sticks) return standing(round(ACTS.fire, beat - fires), BEHIND);
  if (beat < kicks) return standing(ACTS.plop.at(beat - sticks), BEHIND);
  if (beat < stars) {
    // The gourd bumps it off, and it is away before that jumps up.
    const air = clamp((beat - kicks - 1.5) / 5);
    return standing(watching(beat), from(BEHIND, WATCHES, smooth(air)), .5 * arch(air));
  }
  if (beat < doffs) {
    // It jumps for joy, and comes down beside its trophies.
    const air = clamp((beat - stars - 2) / 8);
    return standing(ACTS.joy.at(beat - stars), from(WATCHES, NEAR, smooth(air)), .42 * arch(air));
  }
  if (beat < slings) return standing(ACTS.doff.at(beat - doffs), NEAR);
  if (beat < dons) return standing(ACTS.sling.at(beat - slings), NEAR);
  if (beat < strolls) return standing(ACTS.don.at(beat - dons), NEAR);
  if (beat < gone) return standing(round(ACTS.stroll, beat - strolls), strolledAt(beat), CROUCHES * smooth((beat - gone + 7) / 7));
  if (beat <= flash) {
    // What shakes at its neck shakes it as well.
    const jerks = shaken(beat - stirs[0], -1) + shaken(beat - stirs[1], 1);
    return standing(ACTS.lurk.at(beat - gone), [DUCKS[0] + .16 * jerks, DUCKS[1]], CROUCHES - .06 * Math.abs(jerks), -.24 * jerks);
  }
  if (beat < out) return undefined;
  const [[x, y], high] = [HANGS, .82];
  if (beat < throws) {
    // Up it comes by the scruff of its neck and dangles, and before it flies the arm swings back.
    const [since, back] = [beat - out, smooth((beat - throws + 2.4) / 1.6)];
    return standing(ACTS.held.at(since), [x + .24 * back, y], mix(-1.1, high, smooth(since / 4.2)) + .05 * Math.sin(since * 1.1) * smooth((since - 3) / 2) + .14 * back, .09 * Math.sin((since - 3) * .8) * smooth((since - 3) / 2) * Math.exp(-.12 * (since - 3)));
  }
  if (beat < seated) {
    const t = (beat - throws) / (seated - throws);
    return rolling(from([x + .2, y], home, t), mix(high + .12, 0, t) + 1.15 * arch(t), -360 * smooth(t) ** 1.1);
  }
  // It comes down flat, and hops once more from that.
  return standing(ACTS.settle.at(beat - seated), home, .12 * arch(clamp((beat - seated - 2) / 3)));
}
/** Off it trots, into the reeds. */
function strolledAt(beat: number): Point {
  const t = (beat - TIME.strolls) / (TIME.gone - TIME.strolls);
  return from(NEAR, DUCKS, mix(t, smooth(t), .10));
}

/** While somebody points at it. */
export const heedingAt = (beat: number) => standing(round(HEEDING, beat), home);

/** The sleeve that throws the gourd, and later the same as it is dragged out and torn like the beast before. In the end it throws out the beast. */
export function sleeveAt(beat: number): (Figure & Readonly<{ /** Whether it reaches out before the grass. */ near: boolean }>) | undefined {
  const { fires, out, throws } = TIME;
  const heaved = beat - out;
  if (heaved >= 0 && heaved < ACTS.heave.beats) {
    // The hand is deep in its scruff, and swings back a little with it before it lets go.
    const back = smooth((beat - throws + 2.4) / 1.6);
    return { ...standing(ACTS.heave.at(heaved), [HANGS[0] + .68 + .24 * back, hides[1] - .1], mix(-1.05, .66, smooth(heaved / 4.2)) + .14 * back - .8 * smooth((beat - throws) / 7)), near: false };
  }
  if (beat >= 0 && beat < ACTS.fling.beats) return { ...standing(ACTS.fling.at(beat), [hides[0] - .5, hides[1] - .1], mix(-.75, .25, smooth((beat + .6) / 2.6))), near: false };
  const since = beat - fires;
  if (since < TAKES.sleeve || since >= TAKES.gone) return undefined;
  const drawn = since - TAKES.sleeve;
  return { ...standing(ACTS.drag.at(drawn), [hides[0] + .1 - .7 * smooth(drawn / 6), hides[1] - .1], .1 + .1 * smooth(drawn / 5), 0, clamp((since - TAKES.tears) / (TAKES.gone - TAKES.tears - 1))), near: true };
}
