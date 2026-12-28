import type { Point } from '@daoyuan/world-map/atlas';
import type { Legend } from '../art/legend';
import { besideRift, KNOTS, LINK, SENSES } from '../art/link';
import { chance, clamp, mix, smooth } from '../math';
import type { Course } from './course';
import type { Press } from './interaction';
import { stayAfter, type Stay } from './stay';

/** Seconds from the press. One level thread runs through all of it: the title stands on it, it is the horizon of the dive, the cord of the knots, the hem of the pass and the line from which the world is woven. */
export const LINK_TIME = {
  /** The light has washed the last of the painting away. From here on nobody sees where the camera goes. */
  bare: .62,
  /** The thread is drawn tight, which takes the title with it, and then the silk opens along it. */
  pulled: .64, dives: .7, opens: .8, open: 1.2,
  /** The far ends of the sashes come past, and the cloth behind them fills the picture. */
  leaves: 2.38,
  /** The first ring is tied. */
  ties: 2.8,
  /** The thread parts into the two hems of the pass, all five knots are drawn tight and the seal comes down. */
  parts: 4.4, seals: 4.92,
  /** The pass folds into the horizon. From there the weft goes in, sea and sky first. The land takes its ink, and at the last the names come up. */
  folds: 5.8, weaves: 6.02, inks: 6.28, woven: 6.62, names: 6.62,
  end: 7,
} as const;

/** How the reader is shown the way out: from the seal on the page, in CSS pixels from the north-west corner of the stage, and when. */
type Beckoning = Readonly<{ from: Point; since: number }>;
/** How long a spark flies from there towards the rift, in seconds. */
export const BECKONS = 1.5;

/** The login of one open map. It owns the reader's stay, which begins as it was where the map goes on from another. */
export function createLogin(begun: Stay = 'free') {
  let stay = begun;
  let legend: Legend | undefined;
  let beckoning: Beckoning | undefined;
  return {
    course: {
      lasts: () => LINK_TIME.end, covers: LINK_TIME.bare,
      // Names and marks go under with the painting, and come up once the land has taken its ink.
      dusk: (since: number) => Number(since >= LINK_TIME.bare && since < LINK_TIME.names),
      end(_: number, completed: boolean) { stay = stayAfter(stay, completed ? 'arrived' : 'failed'); },
    } as const satisfies Course,
    /** Even the hairline takes a tap. While it is the only way out, the wall around it does as well. */
    part(spot: Point, scale: number, room: number): number {
      if (stay === 'held') return 0;
      const [along, across] = besideRift(spot);
      return LINK.reach * 2 * scale > LINK.meantFrom && Math.abs(along) < LINK.reach + 6 && Math.abs(across) < Math.max(LINK.within, room + 4 / scale) ? 0 : -1;
    },
    press({ since }: Pick<Press, 'since'>): boolean {
      if (since !== undefined) return false;
      stay = stayAfter(stay, 'touched');
      beckoning = undefined;
      return true;
    },
    get stay() { return stay; },
    /** The rift is out of reach for good, so nobody can be held to it. */
    strand() { stay = stayAfter(stay, 'stranded'); },
    get legend() { return legend; },
    /** Takes what the login says in the reader's language. */
    inscribe(next: Legend) {
      legend?.sheet?.close();
      legend = next;
    },
    get beckoning() { return beckoning; },
    beckon(from: Point, now: number) { beckoning = { from, since: now }; },
  };
}
export type Login = ReturnType<typeof createLogin>;

/** What has gone by of a stretch, from 0 to 1. */
const part = (since: number, from: number, to: number) => clamp((since - from) / (to - from));
/** How far something has come that sets out gently and then keeps its pace, in shares of what it would have come at that pace. */
const setsOut = (t: number) => { const u = clamp(t); return u ** 3 - u ** 4 / 2 + Math.max(0, t - 1); };

/** The dive: slow at first, then faster and faster, and brought up short before the cloth. In heights of the shed, which is where the reader is between floor and roof. */
const [SLOW, FAST] = [5, 40];
const [SPEEDS_UP, BRAKES] = [{ from: .85, takes: 1.4 }, { from: 2.2, takes: .72 }] as const;
const travelled = (since: number) => {
  const slow = SLOW * Math.max(0, since - LINK_TIME.dives);
  const fast = (FAST - SLOW) * SPEEDS_UP.takes * setsOut((since - SPEEDS_UP.from) / SPEEDS_UP.takes);
  return slow + fast - FAST * BRAKES.takes * setsOut((since - BRAKES.from) / BRAKES.takes);
};
/** When the reader has come to the cloth, and how far it still is until then. It hangs `rest` before them in the end. */
export const STOPS = BRAKES.from + BRAKES.takes;
export const clothAway = (since: number, rest: number) => rest + travelled(STOPS) - travelled(Math.min(since, STOPS));

/** The light behind the title: how far it has come from the rift, and how high and how long it stands along the thread. It covers the title from the first frame on. */
export function lightAt(since: number) {
  const comes = smooth(since / LINK_TIME.bare);
  return [2.6 * comes, .3 + 1.5 * comes, .95 + 3 * comes] as const;
}
/** How far the title has been pulled into the thread, how far that still trembles, how much closer the silk has come and how wide it has opened. */
export function pullAt(since: number) {
  const plucked = since - LINK_TIME.dives;
  return {
    pulled: smooth(part(since, LINK_TIME.pulled, LINK_TIME.opens)),
    trembles: plucked > 0 ? .012 * Math.sin(plucked * 60) * Math.exp(-plucked * 14) : 0,
    zoom: Math.exp(7.6 * Math.max(0, since - LINK_TIME.bare) ** 1.15), open: 15 * Math.max(0, since - LINK_TIME.opens) ** 2,
  };
}
/** What the dive goes by: how far it has come and how fast it is, how light it still is, and how far the far ends of the sashes have come. */
export const flightAt = (since: number) => ({
  gone: travelled(since), pace: (travelled(since + .01) - travelled(since - .01)) / .02 / FAST,
  day: 1 - smooth(part(since, .95, 1.75)), left: part(since, LINK_TIME.leaves, STOPS),
});
/** The thread, half as broad as it is: a hair while it is the far horizon, and then a cord. */
export const THREAD = .0045;
export const threadAt = (since: number) => mix(.0017, THREAD, smooth(part(since, BRAKES.from, LINK_TIME.ties)));
/** How much of the thread has gone under the cloth in the middle of the roundel, where the words stand. */
export const roomAt = (since: number) => smooth(part(since, LINK_TIME.ties, LINK_TIME.ties + .1)) * (1 - smooth(part(since, LINK_TIME.parts - .1, LINK_TIME.parts)));
/** The roundel settles as it grows. */
export const settlesAt = (since: number) => 1 + .05 * (1 - smooth(part(since, LINK_TIME.ties, LINK_TIME.parts)));
/** How near the seal has come to the pass, from 0 until it has struck. */
export const sealAt = (since: number) => (since < LINK_TIME.folds ? part(since, LINK_TIME.seals - .1, LINK_TIME.seals) : 0);
/** The world as it is woven: how far the weft has gone in, how far the land has taken its ink, how fresh the threads still are, and what is left of the light they come from. */
export function weavingAt(since: number) {
  const gone = part(since, LINK_TIME.weaves, LINK_TIME.woven);
  return { weft: smooth(gone) * .4 + gone * .6, ink: part(since, LINK_TIME.inks, LINK_TIME.end), lit: 1 - smooth(part(since, LINK_TIME.woven - .12, LINK_TIME.woven + .24)), glow: 1 - smooth(part(since, LINK_TIME.weaves, LINK_TIME.weaves + .3)) };
}

/** When each ring is begun, and how long its thread takes to go round. The next one sets out while the last is still on its way. */
const [EVERY, GOES_ROUND] = [.28, .44];
/** A ring of the roundel: how much of it lies there, from its beginning and from its end, and how freshly it was closed. */
export type Ring = Readonly<{ tied: number; loosed: number; lit: number }>;
export function ringsAt(since: number): readonly Ring[] {
  return SENSES.map((_, sense) => {
    const age = since - LINK_TIME.ties - sense * EVERY;
    // The threads run out of the roundel into the knots, the innermost first.
    const loosed = part(since, LINK_TIME.parts - .1 + (4 - sense) * .02, LINK_TIME.parts + .2);
    return { tied: 1 - (1 - part(age, 0, GOES_ROUND)) ** 2.2, loosed: loosed * loosed, lit: Math.max(0, 1 - Math.abs(age - GOES_ROUND) / .16) };
  });
}
/** Which sense is spoken of in the middle, and how much of its word shows. */
export function spokenAt(since: number): Readonly<{ sense: number; shown: number }> | undefined {
  const sense = Math.min(SENSES.length - 1, Math.floor((since - LINK_TIME.ties - .07) / EVERY));
  if (sense < 0) return undefined;
  const age = since - LINK_TIME.ties - .07 - sense * EVERY;
  return { sense, shown: smooth(age / .07) * (sense === SENSES.length - 1 ? 1 - smooth(part(since, LINK_TIME.parts - .1, LINK_TIME.parts)) : 1 - smooth((age - EVERY + .05) / .05)) };
}

/** The knots on the hem: how far each is tied, how tight, and the light that all of them catch at once as the seal strikes. */
export const knotsAt = (since: number) => KNOTS.map((_, seat) => ({
  at: (seat - 2) * .132, lit: since < LINK_TIME.seals ? 0 : 1 - smooth(part(since, LINK_TIME.seals, LINK_TIME.seals + .42)),
  tied: smooth(part(since, LINK_TIME.parts + .02 * Math.abs(seat - 2), LINK_TIME.parts + .3)),
  radius: mix(.05, .0385, smooth(part(since, LINK_TIME.seals - .05, LINK_TIME.seals + .08))) * (1 - smooth(part(since, LINK_TIME.folds, LINK_TIME.folds + .14))),
}));

/** How far the two hems of the pass stand from the thread, in shares of the shorter side, how they tremble once the seal has struck, and how far they have turned to light. */
export function hemAt(since: number) {
  const opens = smooth(part(since, LINK_TIME.parts, LINK_TIME.parts + .36));
  const folds = part(since, LINK_TIME.folds, LINK_TIME.weaves - .02);
  const struck = since - LINK_TIME.seals;
  const trembles = struck > 0 ? .006 * Math.sin(struck * 46) * Math.exp(-struck * 7) : 0;
  return { high: .225 * opens * (1 - smooth(folds)), trembles, glow: smooth(part(since, LINK_TIME.folds + .06, LINK_TIME.weaves)) };
}

/** The silk that streams along with the reader: five broad sashes, one of each colour, and a few narrow ones unless they are to be `plain`. */
export function sashes(plain = false) {
  const rows = [
    // Where it runs, how broad it is, its dye; how it is turned, how far and how often it turns over, its near end; how often, when and how far it sways, and when it turns.
    [-.95, -.5, .78, 0, .3, 1.2, 1.5, 5, 1.7, .4, .34, .2], [1.02, .56, .72, 1, 2.7, 1.25, 1.35, 9, 1.5, 2.1, .32, 1.9],
    [.66, -.74, .74, 2, 1.2, 1.15, 1.6, 13.5, 1.8, 4.4, .3, 3.3], [-1.06, .62, .62, 3, .9, 1.3, 1.4, 19, 1.6, 5.6, .34, 4.6], [-.08, .92, .66, 4, 2.1, 1.1, 1.55, 25, 1.7, 1.2, .3, .8],
  ];
  for (let index = 0; index < (plain ? 0 : 9); index += 1) {
    const turn = 6.28 * (index + .8 * chance(index, 4)) / 9;
    const out = .8 + .9 * chance(index, 5);
    rows.push([out * Math.cos(turn) * 1.3, out * Math.sin(turn) * .9, .035 + .04 * chance(index, 6), 5 + index % 2, chance(index, 9) * 6.28, 1.2, 1.4, 6 + 40 * chance(index, 12), 1.2 + .9 * chance(index, 7), 6.28 * chance(index, 8), .3 + .2 * chance(index, 10), 6.28 * chance(index, 11)]);
  }
  // What lies farther from the way of the reader is behind what is nearer to it, wherever both are seen: so this order holds all the time.
  return Float32Array.from(rows.sort(([ax, ay], [bx, by]) => Math.hypot(bx, by) - Math.hypot(ax, ay)).flat());
}
