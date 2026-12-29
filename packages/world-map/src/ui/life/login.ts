import { chance, clamp, mix, smooth, TURN } from '../math';

/** Seconds since the title stands. Before that the reader is still on the way to it through the rift. */
export const LOGIN_TIME = {
  /** The reader sets out through the gap between the two words. In the end white grows out of the middle again. */
  dives: .7, clears: 2.42,
  /** The first disc grows out of a dot. When the first sense is spoken of, how long each of the five has, and after how much of that it is answered. */
  senses: 2.76, checks: 3.02, every: .262, answers: .15,
  /** The language, then the login behind its two borders. All agree, and it folds into the horizon. */
  language: 4.36, opens: 4.74, agrees: 5.1, folds: 5.66,
  /** Where the world begins to be woven. */
  ends: 5.8,
} as const;
const { dives, clears, senses, checks, every, answers, language, opens, agrees, folds, ends } = LOGIN_TIME;

/** What has gone by of a stretch, from 0 to 1. */
const part = (since: number, from: number, to: number) => clamp((since - from) / (to - from));
const landing = (share: number) => 1 - (1 - clamp(share)) ** 3;

/**
 * How far the reader has flown by then. They come to rest before the title, set out from it at once and go on gathering speed, but never so much that the eye loses what passes from one frame to the next.
 */
const [SLOWS, SETS_OUT, GATHERS, CURVE] = [34, 8, 26, 1.9] as const;
export function travelled(since: number): number {
  if (since < 0) return -SLOWS * since ** 2;
  const flying = Math.max(0, since - dives + .04);
  return SETS_OUT * flying + GATHERS * flying ** CURVE;
}

/** Lengths are shares of the shorter side of the canvas. A spot so far off the way, seen from so far away, shows `FOCAL` times the one through the other from the middle. */
export const FOCAL = .8;
/** The distance from the middle for which the times below hold: near the edges of the picture. */
const EDGE = .95;

/** The numbers of the hues: cyan, blue, yellow, red, violet, and a pale silver between them. */
const [CYAN, BLUE, YELLOW, RED, VIOLET, SILVER] = [0, 1, 2, 3, 4, 5];
/** Broad bars come from so many directions, one after the other in each, and never two of them within so many seconds. `DEALT` is the hand of chance that leaves the fewest spots flickering, of two hundred. */
const [DIRECTIONS, APART, DEALT] = [26, .6, 18];

/**
 * The bars, each parallel to the way of the reader. They are short enough for one to see most of them come and go: that is what tells how fast it is. A bar never leaves its direction from the middle, so the picture
 * flickers no more than the bars of a single direction do. What lies farther off the way is hidden by what is nearer to it wherever both are seen, so one order holds all the time.
 */
export function createBars(dealt = DEALT): Float32Array {
  const rows: number[][] = [];
  /** One that is seen at the edge from one second on, for so long. */
  const bar = (turn: number, off: number, half: number, from: number, lasts: number, hue: number, seed: number) => {
    const away = off * FOCAL / EDGE;
    rows.push([turn, off, half, seed, travelled(from) + away, travelled(from + lasts) + away, hue, .62 * (chance(seed, 7) - .5)]);
  };
  // Silver is so close to the white that it may come as often as it likes.
  const broad = [CYAN, BLUE, YELLOW, SILVER, VIOLET, CYAN, RED, BLUE, SILVER, YELLOW, CYAN, VIOLET, SILVER, BLUE, RED];
  for (let direction = 0; direction < DIRECTIONS; direction += 1) {
    let from = 1.02 + APART * chance(1, direction, dealt);
    for (let next = 0; from < 2.66; next += 1) {
      const own = (which: number) => chance(2, direction, next, which, dealt);
      const lasts = mix(.34, .2, part(from, 1, 2.4)) * mix(.8, 1.3, own(0));
      // It stays within its own part of the circle, so that a spot is only ever crossed by the bars of one direction.
      const half = mix(.056, .112, own(3));
      const free = TURN / DIRECTIONS / 2 - half;
      bar(TURN * direction / DIRECTIONS + free * (2 * own(1) - 1), mix(1.05, 2.7, own(2)), half, from, lasts, broad[(direction + 5 * next) % broad.length], 100 * direction + next);
      from += APART + .12 * own(4);
    }
  }
  for (let index = 0; index < 72; index += 1) {
    const own = (which: number) => chance(3, index, which, dealt);
    bar(TURN * own(0), mix(.9, 3.4, own(1)), mix(.006, .02, own(2)), .98 + 1.64 * own(3), mix(.07, .24, own(4)), index % 6, 5000 + index);
  }
  // Fine streaks crowd the distance. Most of them never come near.
  for (let index = 0; index < 520; index += 1) {
    const own = (which: number) => chance(4, index, which);
    bar(TURN * own(1), mix(1.2, 13, own(2) ** 1.7), mix(.001, .0036, own(3) ** 2), .9 + 2.5 * own(0), .03 + .26 * own(4) ** 2, Math.floor(own(5) * 6), 6000 + index);
  }
  return Float32Array.from(rows.sort(([, a], [, b]) => b - a).flat());
}

/** How far off the title still is, a second before it stands, in shares of how far off it is then. */
const COMES = 4.4;
/**
 * How the title stands: how much smaller it is while the reader comes to it out of the rift, how much larger it has become as the reader flies through the gap between its words, and how broad its strokes still are. Before they move they shrink to `thin` pale
 * lines, for broad dark ones that sweep over the picture would flash. `clear` is how far it has come out of the white. `aside` is how far the way of the reader still lies where that gap was, before it comes to the middle.
 */
export function titleAt(since: number) {
  const scale = since < 0 ? 1 / (1 + COMES * since ** 2) : Math.exp(12 * Math.max(0, since - dives + .05) ** 1.25);
  const thin = smooth(part(since, dives - .18, dives - .03));
  return { scale, thin, clear: smooth((since + 1) / .45), breadth: mix(1, .15, thin) / Math.max(1, scale), shown: scale < 40, aside: 1 - smooth(part(since, dives + .02, dives + .42)) };
}

/** How far from the middle the white has come back over the bars. */
export const clearedAt = (since: number) => 1.5 * part(since, clears, senses - .02) ** 1.6;

/** Where the big disc is, where the five found ones stand in their column, and how large both are. `wide` and `high` are half of what the canvas shows. */
function placesOf(wide: number, high: number) {
  const upright = high > wide;
  return upright
    ? { x: -.13, y: 0, full: .56, small: .056, column: wide - .09, step: .17 }
    : { x: Math.max(-.34, .36 - wide), y: -.015, full: .69, small: .061, column: wide - .16, step: .163 };
}
/** How much of a disc its dark heart takes: of the big one, and of one that has been found. */
export const [HEART, FOUND] = [.335, .56] as const;
/** How far every ring turns from one sense to the next. */
const NOTCH = TURN / 15;

/**
 * The big disc. It opens as hoops out of a dot and fills. With each sense its rings go one notch on and stand, and the disc of that sense comes out from under its dark heart (`foundAt`). In the end its empty rings
 * close.
 */
export function stageAt(since: number, wide: number, high: number) {
  const done = checks + 5 * every;
  if (since < senses || since > done + .17) return undefined;
  const { x, y, full } = placesOf(wide, high);
  const opened = landing(part(since, senses, senses + .27));
  const closes = part(since, done - .01, done + .17);
  const sense = clamp(Math.floor((since - checks) / every), 0, 4);
  const age = since - checks - sense * every;
  return {
    x: x * opened, y: y * opened, radius: full * (.02 + .98 * opened) * (1 - .8 * landing(closes)), open: 1.12 * opened, heart: HEART,
    turned: NOTCH * (sense + landing(age / .13)), hollow: Math.max(1 - smooth(part(since, senses + .12, senses + .26)), smooth(closes * 3)) * (1 - smooth((closes - .6) / .4) * .6),
    sense, answered: age >= answers, speaks: since >= checks - .05 && since < done,
  };
}

/** A sense that has been found, as a small disc: how far it has come to its seat in the column, how far it has been confirmed, how strongly it answers, and how far it is nothing but hoops while it goes along the row where others go as well. */
export type Found = Readonly<{ sense: number; x: number; y: number; radius: number; seated: number; green: number; struck: number; hollow: number }>;
/** The row in the panel into which they line up: from where to where it reaches, and how high it lies. The answer to all of them stands at its end, as wide as `ANSWER` twice. */
export const [REACH, ROW, ANSWER] = [.458, -.134, .064] as const;
/** The radius of a disc in that row. */
const COIN = .046;
/**
 * They come out from under the heart of the big disc when the next sense is spoken of. Neither that nor its word is ever covered by them, or both would flicker: only four words a second change.
 */
export function foundAt(since: number, wide: number, high: number): Found[] {
  const { x, y, full, small, column, step } = placesOf(wide, high);
  const green = smooth(part(since, checks + 5 * every + .24, checks + 5 * every + .34));
  const struck = since > agrees ? Math.exp((agrees - since) * 9) * smooth((since - agrees) / .03) : 0;
  const reach = Math.min(REACH, wide * .86);
  const gap = (2 * reach - 10 * COIN - 2 * ANSWER) / 5;
  const large = small * 1.5;
  return Array.from({ length: 5 }, (_, sense) => sense).flatMap((sense): Found[] => {
    const leaves = checks + every * (sense + 1) - .03;
    if (since < leaves || since >= ends) return [];
    const goes = part(since, leaves, leaves + .27);
    // They fan out, each on a bow of its own: on one way for all of them the picture would flicker.
    const [flies, fan] = [landing(goes), (2 - sense) * .46];
    const bow = (from: number, over: number, to: number) => mix(mix(from, over, flies), mix(over, to, flies), flies);
    const [out, beyond] = [HEART * full - large * 1.04, full * .98];
    // Down the side of the panel first, then along its row. The lowest one sets out first and goes farthest, so that none crosses the name or another one.
    const lined = part(since, opens + .03 * (4 - sense), opens + .22 + .03 * (4 - sense));
    const along = smooth((lined - .2) / .8);
    return [{
      sense, radius: mix(mix(large, small, smooth((goes - .35) / .65)), COIN, smooth(lined)) * (1 + .13 * struck),
      x: mix(bow(x + out * Math.cos(fan), x + beyond * Math.cos(fan), column), COIN - reach + (4 - sense) * (gap + 2 * COIN), along),
      y: mix(bow(y + out * Math.sin(fan), y + beyond * Math.sin(fan), (2 - sense) * step), ROW, smooth(lined / .6)),
      seated: smooth((goes - .8) / .2) * (1 - smooth(lined / .12)), green, struck, hollow: smooth(lined / .15) * (1 - smooth((lined - .86) / .14)),
    }];
  });
}

/** The two bars that tell the language, and the login which they become: the dark one widens and parts into two borders, and the light one rises and is its tab. */
export function panelAt(since: number) {
  return {
    tells: landing(part(since, language, language + .16)), widens: smooth(part(since, opens - .1, opens + .04)), rises: landing(part(since, opens, opens + .22)),
    /** How far the two borders stand apart, and whether all has been agreed upon. */
    parted: landing(part(since, opens, opens + .22)), agreed: since >= agrees,
    /** How high all of it still stands, and the line of light into which it folds. */
    stands: 1 - smooth(part(since, folds, ends - .02)), line: smooth(part(since, folds + .05, ends - .02)),
  };
}
