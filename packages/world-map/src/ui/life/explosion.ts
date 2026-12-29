import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from '../art/explosion';
import { TILT } from '../art/kun';
import { along, clamp, mix, smooth, type Keys } from '../math';
import type { Course } from './course';

/**
 * What happens once a reader has touched the glint at her feet. 苏灿灿 heaves up a sword that is far too large for her, a red thread runs from its tip over the river, and where it strikes the meadow a great seal burns itself into the ground.
 * Streams of black and violet light come over the hills from all sides, wind themselves around it and run together in its middle, and what they bring climbs up as a tower of seals, one over the other. It draws together, everything holds
 * its breath, and she swings. All that comes of it goes by a clock of its own: the light is there at once, the fire climbs, the wave crosses the valley and reaches her last, dust creeps after it, and smoke comes half a beat later. Where the
 * meadow was there is a crater now, and the river falls into it. Nothing is left of her strength, and the lotus of her mother has to catch her.
 */
export const EXPLODES = {
  /** The sword gives way, she has lunged behind it, and the light has run up to its tip. */
  loosens: 1.12, raised: 2.02, lit: 2.35,
  /** The thread leaves the tip, and is over the far bank. */
  threads: 2.45, crosses: 3.7,
  /** The streams come over the hills, and are in the middle of the seal. */
  gathers: 3.95, arrives: 5.35,
  /** The great seal on the ground comes, then all that hang over it from the lowest on, and last the crown. */
  seals: [3.62, 4.95, 5.15, 5.28, 5.42, 5.66, 5.90, 6.06, 6.18, 6.55],
  /** They draw together and are as small as they get, and by then the last of the streams has gone into the middle. */
  contracts: 8.35, held: 9.2,
  swings: 9.6, shaft: 9.9, line: 10.08, bursts: 10.45,
  /** The camera leaves her, has the whole valley, bends over what the smoke leaves behind, turns back, and is with her again. */
  leaves: 2.2, wide: 4.5, shows: 14.9, returns: 19.4, back: 21.8,
  sleeps: 33.1,
} as const;
const T = EXPLODES;
/** The comedy after it, seen from close by: she looks back at the flower, takes two tiny steps to it, topples into it, the sword falls over as well, a hand comes up, she picks herself up, and then the sword. */
export const ACTS = { glances: T.back + 1.25, steps: T.back + 2.7, topples: T.back + 3.45, sword: T.back + 4.75, salutes: T.back + 6, rises: T.back + 7.5, raises: T.back + 9.8 } as const;
/** Keys that are told from another moment. */
const told = (moment: number, keys: Keys): Keys => keys.map(([time, value]) => [moment + time, value] as const);

/** A way on the ground as it is, for on the picture one to the north is only so long. */
export const awayFrom = ([east, north]: Point, [x, y]: Point) => Math.hypot(x - east, (y - north) / TILT);
/** So many 亿里 the wave has gone within its first second. It slows down as it spreads: `wentFor` says after how many seconds it is how far. */
export const WAVE = { fast: 192, slows: .6 } as const;
/** It leaves with the light, and is ahead of the fire from the start. */
const WAITS = .04;
export const waveAt = (since: number) => WAVE.fast * Math.max(0, since - T.bursts - WAITS) ** WAVE.slows;
const wentFor = (far: number) => (far / WAVE.fast) ** (1 / WAVE.slows);
/** When it gets to her. */
export const HITS = T.bursts + WAITS + wentFor(awayFrom(EXPLOSION.impact, EXPLOSION.feet));

/** What the camera shows: the middle of it, and how much of the ground its shorter side takes. */
type Framed = readonly [east: number, north: number, shorter: number];
const [stands, falls] = [EXPLOSION.feet, EXPLOSION.impact];
/** She takes a quarter of the shorter side. In the end there has to be room for the flower beside her as well. */
const [WINDS_UP, CATCHES]: Framed[] = [[stands[0] + .55, stands[1] + 2.35, 9.2], [stands[0] - 1.75, stands[1] + 1.95, 8.8]];
/** So much of the ground the shorter side of the picture takes at its closest. */
export const CLOSEST = CATCHES[2];
/**
 * All of the valley. In a wide picture the fire stands right of the middle, half as wide as that is high, and she is small in the lower left. In a tall one the ridge
 * is its foot and the fire has the height.
 */
function valleyIn(aspect: number): Framed {
  const tall = smooth((1.15 - aspect) / .35);
  const [high, across] = [394, 398];
  const [wideW, tallH] = [high * aspect, across / aspect];
  const wide: Point = [falls[0] - .07 * wideW, falls[1] + .08 * high];
  const upright: Point = [falls[0] - .105 * across, stands[1] + (.5 - .13) * tallH];
  return [mix(wide[0], upright[0], tall), mix(wide[1], upright[1], tall), mix(high, across, tall)];
}
/** Between two of them as a camera goes that draws back or comes closer: one spot of the ground stays where it is on the picture. */
function between(from: Framed, to: Framed, share: number): Framed {
  const shorter = from[2] * (to[2] / from[2]) ** share;
  const gone = (shorter - from[2]) / (to[2] - from[2]);
  return [mix(from[0], to[0], gone), mix(from[1], to[1], gone), shorter];
}
const eased = (value: number) => { const t = clamp(value); return t * t * t * (t * (t * 6 - 15) + 10); };

function framedAt(since: number, aspect: number): Framed {
  const valley = valleyIn(aspect);
  // It leans in while the tower draws together, gives way to the blast, and draws back as the smoke rises. Then it bends over the crater, as the wind takes that away.
  const near = 1 - .05 * smooth((since - T.contracts + .4) / 1.4) + .075 * smooth((since - T.bursts) / .5) + .045 * smooth((since - T.bursts - 1.35) / 4);
  const bends = eased((since - T.shows) / (T.returns + .2 - T.shows));
  const above: Framed = [mix(falls[0], valley[0], near), mix(falls[1], valley[1], near), valley[2] * near];
  const held = between(above, [falls[0] - .02 * above[2], falls[1] + .015 * above[2], above[2] * .50], bends);
  const away = eased((since - T.leaves) / (T.wide - T.leaves));
  if (since < T.returns) return between(WINDS_UP, held, away);
  const back = eased((since - T.returns) / (T.back - T.returns));
  const [east, north, shorter] = between(held, CATCHES, back);
  // Down along the river first, and from there to the ridge.
  const bow = Math.sin(Math.PI * back) * shorter * .16;
  return [east + bow, north - bow * .55, shorter];
}
function viewAt(since: number, aspect: number) {
  const [east, north, shorter] = framedAt(since, aspect);
  const [across, up] = aspect > 1 ? [shorter * aspect / 2, shorter / 2] : [shorter / 2, shorter / aspect / 2];
  return { bounds: [east - across, north - up, east + across, north + up] satisfies Extent };
}
/** The ground that is seen as the camera has the whole valley, as it is farthest away, and as it has bent over the crater, just before it turns back, to have its paint there in time. */
export const valleysFor = (aspect: number): readonly Extent[] => [T.wide, T.shows, T.returns - .01].map((since) => viewAt(since, aspect).bounds);

/**
 * How dark it gets, from 0 to 1, and beyond that until the land is nothing but black. The runes draw the light out of the day before the camera leaves her, and for a moment as it strikes only its own light is left. As the fire dies the smoke shuts out the sky, it lets a little of that
 * in again over the crater, and day comes back once the camera is with her. While it flies, trees go by before bright mist: only in such a dusk do they not flicker (`tooling/kit/flashes.py`).
 */
const DUSK: Keys = [
  [1.6, 0], [2.45, .80], [5, .82], [T.contracts, .86], [T.held, .90],
  ...told(T.bursts, [[-.65, .97], [-.45, 1], [-.35, 1.9], [-.15, 1.9], [.03, .84], [.25, .40], [.6, .44], [1.25, .62], [4.35, .56], [6.2, .36], [8.2, .32]]),
  [T.returns + .85, .80], [T.back - .8, .80], ...told(T.back, [[.3, .28], [1.5, .06], [2.5, 0]]),
];
/** How strong the light over the far bank is: that of the seals first, then one that grows for most of a second and only ever falls from there. */
const GLARE: Keys = [
  [T.seals[0], 0], [4.15, .16], [5.1, .30], [6.6, .48], [T.contracts, .54], [T.held, .66], [T.swings, .46],
  ...told(T.bursts, [[-.6, .06], [-.15, .08], [.01, .7], [.21, 2.0], [.45, 1.8], [.85, 1.22], [1.15, 1.02], [2.35, .74], [4.35, .46], [6.4, .26], [9.4, .06], [11.9, 0]]),
];
/** Of what colour it is by then: scarlet, white gold, orange and at last a deep red. */
const HUES: readonly (readonly [time: number, red: number, green: number, blue: number])[] = [
  [-.6, 1, .09, .05], [-.15, 1, .30, .12], [.05, 1, .80, .50], [.3, 1, .83, .50], [.85, 1, .67, .29], [1.35, 1, .58, .21], [2.35, 1, .47, .15], [4.85, .95, .26, .08], [8.35, .8, .15, .07],
];
const HUE = ([1, 2, 3] as const).map((axis): Keys => told(T.bursts, HUES.map((key) => [key[0], key[axis]] as const)));
/** How far up the light stands, and how far away half of it still falls on the ground, in 亿里. */
const LAMP: Readonly<Record<'high' | 'reach', Keys>> = {
  high: [[3, 30], [5, 60], [7, 90], [T.swings, 80], ...told(T.bursts, [[-.05, 22], [.95, 60], [3.35, 104], [7.35, 120]])],
  reach: [[3, 40], [5, 88], [7, 104], [T.swings, 96], ...told(T.bursts, [[-.35, 90], [.35, 190], [2.35, 176], [6.35, 130], [11.35, 100]])],
};

/** What a blast does to the land: where it is, how far its wave has gone, or below 0 how much it draws in before that, how hard the wave pushes, how dark it is around, how the light falls, and how hot the air over it is. */
export type Blast = Readonly<{ blast: readonly number[]; around: readonly number[]; glare: readonly number[] }>;
const CALM: Blast = { blast: [0, 0, 0, 0], around: [0, 1, 1, 0], glare: [0, 0, 0] };
export function blastAt(since: number | undefined): Blast {
  // By the time in which day is back all light and all heat of it are long gone.
  if (since === undefined || since < DUSK[0][0] || since > DUSK[DUSK.length - 1][0]) return CALM;
  const gone = waveAt(since);
  const strong = along(GLARE, since);
  // Until it goes off it draws in what is light around it, more and more, and lets go of that while the land is black.
  const draws = clamp((since - T.gathers) / (T.held - T.gathers)) ** 1.35 * (1 - smooth((since - T.bursts + .33) / .14));
  return {
    // Below 0 the wave has yet to come, and what lies around is drawn in instead.
    blast: [...EXPLOSION.impact, since < T.bursts ? -draws : gone, since < T.bursts ? 1e-3 : Math.max(1e-3, smooth((since - T.bursts) / .15) * smooth((560 - gone) / 330))],
    around: [along(DUSK, since), along(LAMP.high, since), along(LAMP.reach, since), smooth((since - T.bursts) / .4) * smooth((T.bursts + 7.85 - since) / 5)],
    glare: HUE.map((track) => along(track, since) * strong),
  };
}

/** One jolt as the wave gets here, after a rumble as the light falls. */
function quakeAt(since: number) {
  const after = (moment: number, fades: number) => (since < moment ? 0 : Math.exp(-(since - moment) / fades));
  return .16 * smooth((since - T.contracts) / .8) * smooth((T.held + .1 - since) / .1) + .55 * after(T.bursts, .55) + 1.7 * after(HITS, .2);
}

export const EXPLOSION_COURSE = {
  lasts: () => T.sleeps, quake: quakeAt, dusk: (since: number) => along(DUSK, since),
  // Her drawings are finer than that and the ledge under her is a little coarser, so neither is soft from there.
  shot: { view: viewAt, times: [0, 1.05, T.sleeps - 2.5, T.sleeps], paint: 116 },
} as const satisfies Course;

/**
 * Old burns on the far bank, in 亿里 from the blast: where each is, how large and how plain. The grass has long grown over them, and is only a little darker and drier there: before anybody has touched her the map shall look as if nothing had
 * ever happened, and only who looks for them from close by will find them. The first is where it always strikes.
 */
const OLD: readonly (readonly [x: number, y: number, wide: number, dark: number])[] = [[0, 0, 25, 1], [31, -9, 16, .85], [13, 12, 13, .7], [-15, -12, 11, .75], [47, 3, 10, .6], [9, -63, 12, .8], [24, -76, 9, .7]];
/** The same on the ridge around her feet, where the sword has stood and sparks have fallen. These are fresh. */
const UNDERFOOT: typeof OLD = [[.5, -.35, 1.5, .62], [-1.7, -.75, 1.15, .52], [2.5, -.5, .95, .50], [-3.6, -.35, .8, .42], [1.5, .25, .62, .46], [-.7, .3, .5, .40]];
/** As many burns as one of both has. */
export const MOST_BURNS = Math.max(OLD.length, UNDERFOOT.length);
export const SCORCHED = {
  valley: { at: EXPLOSION.impact, ground: [-58, -98, 76, 36], marks: OLD.flat() },
  ridge: { at: EXPLOSION.feet, ground: [-6, -2.6, 6, 1.6], marks: UNDERFOOT.flat() },
} as const;
/** The crater that the blast leaves: how far from its middle the land is new, in 亿里, which follows the fire that runs out over it, and how much of it still glows. */
export function craterAt(since: number): Readonly<{ reach: number; glow: number }> | undefined {
  const t = since - T.bursts;
  if (t <= 0) return undefined;
  return { reach: 16 + 230 * smooth(t / .62), glow: along(GLOWS, t) };
}
/** From this second on all of its land is new, and the tiles of the map show it. */
export const LAID_BARE = T.bursts + .7;
const GLOWS: Keys = [[0, 1], [4.4, 1], [6.6, .84], [9, .52], [13, .2], [20, 0]];
/** The steam where the river falls into it: how long that has climbed, how much of it there is, and how much the ground under it glows. */
export function steamAt(since: number): Readonly<{ age: number; amount: number; glow: number }> | undefined {
  const t = since - T.bursts;
  const amount = smooth((t - 3.6) / 2.2) * (1 - .9 * smooth((t - 10) / 11));
  return t > 3.6 && since < T.sleeps ? { age: t, amount: amount * (1 - smooth((since - T.sleeps + 2) / 2)), glow: along(GLOWS, t) } : undefined;
}
