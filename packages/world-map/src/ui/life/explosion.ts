import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from '../art/explosion';
import { TILT } from '../art/kun';
import { along, clamp, mix, smooth, type Keys } from '../math';
import type { Course } from './course';

/**
 * What happens once a reader has touched the glint at her feet. 苏灿灿 heaves up a sword that is far too large for her, a red thread runs from its tip over the river, and three rings lock into place there from the ground up. They
 * draw together, everything holds its breath, and she swings. All that comes of it goes by a clock of its own: the light is there at once, the fire climbs, the wave crosses the valley and reaches her last, dust creeps after it, and
 * smoke comes half a beat later. Then nothing is left of her strength, and the lotus of her mother has to catch her.
 */
export const EXPLODES = {
  /** The sword gives way, she has lunged behind it, and the light has run up to its tip. */
  loosens: 1.12, raised: 2.02, lit: 2.35,
  /** The thread leaves the tip, and is over the far bank. */
  threads: 2.45, crosses: 3.7,
  /** Each ring comes, from the lowest on, and how long it takes to lock. */
  rings: [3.68, 4.16, 4.64], locks: .5,
  /** They draw together and are as small as they get. */
  contracts: 5.45, held: 6.2,
  swings: 6.8, shaft: 7.1, line: 7.28, bursts: 7.65,
  /** The camera leaves her, has the whole valley, turns back, and is with her again. */
  leaves: 2.2, wide: 4.5, returns: 14.1, back: 16.5,
  sleeps: 27.8,
} as const;
/** The comedy after it, seen from close by: she looks back at the flower, takes two tiny steps to it, topples into it, the sword falls over as well, a hand comes up, she picks herself up, and then the sword. */
export const ACTS = { glances: 17.75, steps: 19.2, topples: 19.95, sword: 21.25, salutes: 22.5, rises: 24, raises: 26.3 } as const;
const T = EXPLODES;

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
  // It leans in while the rings draw together, gives way to the blast, and draws back as the smoke rises.
  const near = 1 - .05 * smooth((since - 5) / 1.8) + .075 * smooth((since - T.bursts) / .5) + .045 * smooth((since - 9) / 5);
  const held: Framed = [mix(falls[0], valley[0], near), mix(falls[1], valley[1], near), valley[2] * near];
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
/** The ground that is seen as the camera has the whole valley, and as it is farthest away, just before it turns back, to have its paint there in time. */
export const valleysFor = (aspect: number): readonly Extent[] => [T.wide, T.returns - .01].map((since) => viewAt(since, aspect).bounds);

/**
 * How dark it gets, from 0 to 1, and beyond that until the land is nothing but black. The runes draw the light out of the day before the camera leaves her, and for a moment as it strikes only its own light is left. As the fire dies the smoke shuts out the sky, and day comes back once the camera is with her
 * again. While it flies, trees go by before bright mist: only in such a dusk do they not flicker (`tooling/kit/flashes.py`).
 */
const DUSK: Keys = [[1.6, 0], [2.45, .80], [5, .80], [6.2, .84], [7, .97], [7.2, 1], [7.3, 1.9], [7.5, 1.9], [7.68, .84], [7.9, .40], [8.25, .44], [8.9, .62], [12, .54], [13.7, .80], [15.7, .80], [16.8, .28], [18, .06], [19, 0]];
/** How strong the light over the far bank is: that of the rings first, then one that grows for most of a second and only ever falls from there. */
const GLARE: Keys = [
  [3.65, 0], [4.1, .14], [5.1, .34], [5.5, .4], [6.2, .52], [6.75, .4], [7.05, .06], [7.5, .08], [7.66, .7], [7.86, 2.0], [8.1, 1.8], [8.5, 1.22], [8.8, 1.02], [10, .74], [12, .42], [14, .22], [17, .06], [19.5, 0],
];
/** Of what colour it is by then: scarlet, white gold, orange and at last a deep red. */
const HUES: readonly (readonly [time: number, red: number, green: number, blue: number])[] = [
  [7.05, 1, .09, .05], [7.5, 1, .30, .12], [7.7, 1, .80, .50], [7.95, 1, .83, .50], [8.5, 1, .67, .29], [9, 1, .58, .21], [10, 1, .47, .15], [12.5, .95, .26, .08], [16, .8, .15, .07],
];
const HUE = ([1, 2, 3] as const).map((axis): Keys => HUES.map((key) => [key[0], key[axis]] as const));
/** How far up the light stands, and how far away half of it still falls on the ground, in 亿里. */
const LAMP: Readonly<Record<'high' | 'reach', Keys>> = {
  high: [[3, 30], [5, 60], [7, 60], [7.6, 22], [8.6, 60], [11, 104], [15, 120]],
  reach: [[3, 40], [5, 74], [6.9, 78], [7.3, 90], [8, 190], [10, 176], [14, 130], [19, 100]],
};

/** What a blast does to the land: where it is, how far its wave has gone, how hard that pushes, how dark it is around, how the light falls, and how hot the air over it is. */
export type Blast = Readonly<{ blast: readonly number[]; around: readonly number[]; glare: readonly number[] }>;
const CALM: Blast = { blast: [0, 0, 0, 0], around: [0, 1, 1, 0], glare: [0, 0, 0] };
export function blastAt(since: number | undefined): Blast {
  if (since === undefined || since < DUSK[0][0]) return CALM;
  const gone = waveAt(since);
  const strong = along(GLARE, since);
  return {
    // Below 0 it has not gone off yet: it is awake, and nothing pushes.
    blast: [...EXPLOSION.impact, gone, since < T.bursts ? 1e-3 : Math.max(1e-3, smooth((since - T.bursts) / .15) * smooth((560 - gone) / 330))],
    around: [along(DUSK, since), along(LAMP.high, since), along(LAMP.reach, since), smooth((since - T.bursts) / .4) * smooth((15.5 - since) / 5)],
    glare: HUE.map((track) => along(track, since) * strong),
  };
}

/** One jolt as the wave gets here, after a rumble as the light falls. */
function quakeAt(since: number) {
  const after = (moment: number, fades: number) => (since < moment ? 0 : Math.exp(-(since - moment) / fades));
  return .16 * smooth((since - 5.4) / .8) * smooth((6.3 - since) / .1) + .55 * after(T.bursts, .55) + 1.7 * after(HITS, .2);
}

export const EXPLOSION_COURSE = {
  lasts: () => T.sleeps, quake: quakeAt, dusk: (since: number) => along(DUSK, since),
  shot: { view: viewAt, times: [0, 1.05, T.sleeps - 2.5, T.sleeps], paint: 116 },
} as const satisfies Course;

/**
 * Old burns on the far bank, in 亿里 from the blast: where each is, how large and how plain. The grass has long grown over them, and is only a little darker and drier there: before anybody has touched her the map shall look as if nothing had
 * ever happened, and only who looks for them from close by will find them. The first is where it always strikes.
 */
const OLD: readonly (readonly [x: number, y: number, wide: number, dark: number])[] = [[0, 0, 25, 1], [31, -9, 16, .85], [13, 12, 13, .7], [-15, -12, 11, .75], [47, 3, 10, .6], [9, -63, 12, .8], [24, -76, 9, .7]];
/** The same on the ridge around her feet, where the sword has stood and sparks have fallen. These are fresh. */
const UNDERFOOT: typeof OLD = [[.5, -.35, 1.5, .62], [-1.7, -.75, 1.15, .52], [2.5, -.5, .95, .50], [-3.6, -.35, .8, .42], [1.5, .25, .62, .46], [-.7, .3, .5, .40]];
const rows = (marks: typeof OLD) => Array.from({ length: 10 }, (_, index) => marks[index] ?? [0, 0, 1, 0]).flat();
export const SCORCHED = {
  valley: { at: EXPLOSION.impact, ground: [-58, -98, 76, 36], marks: rows(OLD) },
  ridge: { at: EXPLOSION.feet, ground: [-6, -2.6, 6, 1.6], marks: rows(UNDERFOOT) },
} as const;
/** The one that the blast leaves, large and black until the grass has it again, and how much that still glows, which goes out first. */
export function freshAt(since: number): Readonly<{ marks: readonly number[]; glow: number }> | undefined {
  const comes = smooth((since - T.bursts) / .25);
  const dark = .92 * comes * (1 - smooth((since - 19.5) / (T.sleeps - 20)));
  return dark > 0 ? { marks: rows([[0, 0, 43, dark]]), glow: comes * (1 - smooth((since - 12) / 8)) * 1.1 } : undefined;
}
