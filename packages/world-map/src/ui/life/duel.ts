import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { ROAD } from '../art/caravan';
import { DUEL, HEAP } from '../art/duel';
import type { Land } from '../art/ground';
import { along, chance, clamp, mix, smooth, TURN, type Keys } from '../math';
import type { Course } from './course';
import { FORD } from './woodcutter';

/**
 * Two armouries fight over the sword heap, and neither owner is seen. Gold strikes first and drives the line on which the weapons meet down to the top of the heap. Then the ground itself answers and drives it back up to the
 * rings from which the gold comes. At last one blade arrives when all is over, and the smallest and rustiest sword of the field sends it home.
 */

/** What happens when, in seconds after the press. */
export const DUEL_TIME = {
  /** The light has run up the great blade. The wind dies, and sand hangs where it was. */
  rung: .34, stills: 1.15,
  /** The far end of the canyon turns red, and in the end gets its own colours back. */
  dusk: [.4, 2], dawn: [9.95, 12.1],
  /** The swords in the field shudder. Gold strikes, and at last the ground bursts. */
  shudder: 2.3, strikes: 3.9, counter: 7.15,
  /** The two great weapons meet, and let go of each other. */
  meets: 9, parts: 9.3,
  /** The swords of the ranks go home, the farthest first. */
  homeward: 9.6, home: 10.6,
  /** All is quiet. Then one more point shows in the last ring, which is half shut by then, and sticks in it. It comes free, is hit just before it lands, flies back, falls into the ring, and that shuts behind it. */
  late: 12.3, frees: 12.95, swat: 13.62, lets: 13.88, falls: 14.74, shut: 15.12, ends: 16.9,
} as const;

/** The way in which a weapon gets through a stretch of its flight: it eases in and out, tears loose and slows, gathers speed until it strikes, shoots off at once, or flies on as it was thrown. */
const WAYS = { soft: smooth, tears: (u: number) => 1 - (1 - u) ** 3, rushes: (u: number) => u ** 2.6, darts: (u: number) => u ** 1.35, flies: (u: number) => u } as const;
/** A stretch of a flight: until when it lasts, where its middle is by then, which way the point shows, in degrees from the east against the clock, how far it has turned about its own length and how far it leans out of the picture, both in degrees, by how much its way rises above a straight line, and how many times as large it looks, because it comes so near. */
type Leg = readonly [until: number, east: number, up: number, tip: number, roll: number, lean: number, way: keyof typeof WAYS, rise?: number, near?: number];
export type Pose = Readonly<{ east: number; up: number; tip: number; roll: number; lean: number; near: number }>;
type Flight = readonly Leg[];
const DEGREE = TURN / 360;
/** The middle of a weapon, about which it turns: so much of its length lies before it, towards the point. */
export const AHEAD = .6;

/** Where a weapon is on its flight. Before the first stretch ends it stands there, and after the last one it stays. */
function poseAt(flight: Flight, time: number): Pose {
  const next = flight.findIndex(([until]) => until > time);
  const to = flight[next < 0 ? flight.length - 1 : next];
  const from = flight[Math.max(0, (next < 0 ? flight.length : next) - 1)];
  const [until, east, up, tip, roll, lean, way, rise = 0, near = 1] = to;
  const share = next <= 0 ? 1 : clamp((time - from[0]) / (until - from[0]));
  const gone = WAYS[way](share);
  // What it was given as it was thrown keeps it turning evenly.
  const turned = way === 'rushes' || way === 'darts' ? smooth(share) : gone;
  return {
    east: mix(from[1], east, gone), up: mix(from[2], up, gone) + 4 * rise * gone * (1 - gone),
    tip: mix(from[3], tip, turned) * DEGREE, roll: mix(from[4], roll, turned) * DEGREE, lean: mix(from[5], lean, turned) * DEGREE, near: mix(from[8] ?? 1, near, gone),
  };
}

/** The swords that leave their places in the painting and come back to them, by the names of their drawings. */
export const STEEL = ['great', 'brass', 'brown', 'tassel', 'dark', 'grey', 'olive', 'rusty'] as const;
/** The golden ones. Those of the first volley have their names from the rings out of which they rain. */
export const GOLD = ['rain4', 'rain7', 'rain0', 'rain2', 'sword', 'axe', 'spear', 'king', 'halberd', 'sabre', 'second', 'late'] as const;
export type SteelId = typeof STEEL[number];
export type GoldId = typeof GOLD[number];

/** Where each of them stands in the ground, as `duel/arms.py` measures it: its middle, which way the point shows, in degrees, how long all of it is, and how much of that is in the ground. */
export const STANDS = {
  great: [-75.68, 2.21, 251.84, 34, 9.39], brass: [-109.32, -54.16, 286.49, 22, 5.03], brown: [-86.7, -56.43, 259.9, 22, 3.93], tassel: [-56.99, -55.41, 253.08, 27, 4.14],
  dark: [-75.87, -35.11, 253.8, 20, 3.59], grey: [-80.53, -29.21, 259.56, 16, 2.25], olive: [-64.46, -22.32, 258.23, 19, 3.84], rusty: [-78.96, -39.23, 272.18, 12, 3.83],
} as const satisfies Readonly<Record<SteelId, readonly [east: number, up: number, tip: number, length: number, buried: number]>>;
/** The golden weapons that were painted, and how long they are. */
export const GOLDEN = { sword: 21, axe: 22, spear: 33, king: 46, halberd: 27, sabre: 20, late: 23 } as const;

const stands = (id: SteelId, until: number): Leg => { const [east, up, tip] = STANDS[id]; return [until, east, up, tip, 0, 0, 'soft']; };
/** Back in its place after so many turns against the clock and so many about its own length. */
const returns = (id: SteelId, until: number, turns: number, rolls: number): Leg => { const [east, up, tip] = STANDS[id]; return [until, east, up, tip + 360 * turns, 360 * rolls, 0, 'rushes']; };

/**
 * Each of them rises, turns towards another ring and waits. Three meet the gold one after the other and are thrown back: the first only glances off, the second is pushed back along its edge, and the third is ground down into the heap. The
 * others wait for the counter, and the greatest for the one blow that decides it.
 */
const RISES = {
  dark: [
    stands('dark', 2.95), [3.2, -73, -25.4, 254, 0, 0, 'tears'], [3.76, -71, -17.5, 400, 34, 0, 'soft'], [4.4, -71, -16.6, 398, 30, 0, 'soft'], [4.52, -75, -20.4, 398, 24, 0, 'soft'],
    [4.78, -18.8, 34.1, 401, 360, 0, 'rushes'], [4.9, -19.4, 33.6, 406, 360, 0, 'soft'],
    [5.66, -60, -2, 760, 640, 40, 'flies', 18], returns('dark', 6.25, 1, 2),
  ],
  tassel: [
    stands('tassel', 3.05), [3.32, -53.8, -44.8, 252, 0, 0, 'tears'], [3.92, -50, -35, 393, -36, 0, 'soft'], [5.12, -50, -33.6, 398, -28, 0, 'soft'], [5.25, -53, -39.4, 408, -22, 0, 'soft'],
    [5.5, -32.6, 14, 412, -360, 0, 'rushes'], [5.62, -33, 13.6, 414, -360, 0, 'soft'], [5.9, -37.4, 8.6, 422, -366, 0, 'soft'],
    [6.5, -72, -16, 110, -600, -40, 'flies', 12], returns('tassel', 7.05, 0, -2),
  ],
  brown: [
    stands('brown', 3.15), [3.42, -84.8, -45.6, 260, 0, 0, 'tears'], [4, -82, -37, 390, 38, 0, 'soft'], [5.86, -82, -35.4, 393, 26, 0, 'soft'], [6.02, -87, -39.4, 394, 20, 0, 'soft'],
    [6.3, -2.2, 6.6, 398, 360, 0, 'rushes'], [6.42, -2, 6.8, 402, 360, 0, 'soft'], [6.88, -8.6, 1.4, 424, 372, 0, 'soft'],
    [7.5, -52, -20, 700, 560, 30, 'flies', 16], returns('brown', 8, 1, 2),
  ],
  brass: [
    stands('brass', 3), [3.26, -112.4, -43.8, 287, 0, 0, 'tears'], [3.9, -104, -36, 380, -34, 0, 'soft'], [7.3, -104, -34, 382, -22, 0, 'soft'], [7.46, -110, -38.4, 384, -16, 0, 'soft'],
    [8.35, 14, 45, 394, 540, 0, 'rushes'], [8.47, 14.4, 45.3, 397, 540, 0, 'soft'], [9.2, -50, -8, 700, 700, 30, 'flies', 5], [10.2, -66, -12, 660, 720, 0, 'soft'], [11, -104, -30, 646.49, 720, 0, 'soft', 6], returns('brass', 11.24, 1, 2),
  ],
  grey: [
    stands('grey', 2.85), [3.1, -78.6, -19, 261, 0, 0, 'tears'], [3.66, -77, -8, 386, 30, 0, 'soft'], [7.2, -77, -6.6, 389, 22, 0, 'soft'], [7.34, -81, -10.4, 391, 16, 0, 'soft'],
    [7.72, 7.6, 16.4, 397, -360, 0, 'rushes'], [7.82, 8, 16.7, 394, -360, 0, 'soft'], [9.3, 52, 24, 420, -720, 0, 'flies', 10], [10.1, 22, 22, 600, -720, 0, 'soft'], [10.72, -78, -13, 619.56, -720, 0, 'soft', 8], returns('grey', 10.92, 1, -2),
  ],
  olive: [
    stands('olive', 2.9), [3.16, -62.2, -12, 258, 0, 0, 'tears'], [3.74, -58, -4, 377, -30, 0, 'soft'], [7.5, -58, -2.6, 380, -24, 0, 'soft'], [7.66, -63, -7, 383, -18, 0, 'soft'],
    [8.12, 27.4, 24.6, 397, 360, 0, 'rushes'], [8.22, 27.8, 24.9, 400, 360, 0, 'soft'], [9.3, 66, 34, 380, 720, 0, 'flies', 8], [10.2, 26, 30, 600, 720, 0, 'soft'], [10.86, -62, -6, 618.23, 720, 0, 'soft', 8], returns('olive', 11.06, 1, 2),
  ],
  // It drives the golden one back into its ring, and goes on through the gap for a good part of its length.
  great: [
    stands('great', 7.5), [7.86, -71.6, 14.7, 252, 0, 0, 'tears'], [8.4, -64, -1, 388, 0, 0, 'soft', 0, 1.12], [8.6, -71, -6, 388, -6, 0, 'soft', 0, 1.14],
    [9, -5.8, 28.2, 388, 0, 0, 'rushes', 0, 1.65], [9.3, -5.4, 28.4, 388, 0, 0, 'soft', 0, 1.67],
    [9.62, 30, 47.4, 389, 8, 0, 'tears', 0, 1.6], [10, 32, 48.4, 394, 24, 0, 'soft', 0, 1.55], [10.6, -8, 30, 500, 34, 16, 'soft', 0, 1.2], [11.2, -71.4, 15.4, 611.84, 0, 0, 'soft', 6], returns('great', 11.5, 1, 0),
  ],
  // It ducks, leaps at the last moment, comes near, takes a long swing at a blade that is larger than itself and drops back as if nothing had happened.
  rusty: [
    stands('rusty', 13.14), [13.22, -79, -40.8, 272, 0, 0, 'soft'], [13.42, -56, 5, 206, 0, 0, 'tears', 0, 2.1], [13.53, -57, 4.4, 180, 0, 0, 'soft', 0, 2.2],
    [DUEL_TIME.swat, -54.2, 5.8, 302, 0, 0, 'rushes', 0, 2.2], [DUEL_TIME.lets, -53.9, 6.1, 304, 0, 0, 'soft', 0, 2.2], [14.22, -57, 10, 452, 0, 0, 'tears', 0, 1.9], [14.58, -71, 0, 610, 0, 0, 'soft', 0, 1.4], returns('rusty', 14.9, 1, 0),
  ],
} as const satisfies Readonly<Record<SteelId, Flight>>;

/**
 * The rings in the air: their middle, how wide they are across, how far off they hang in the haze, from 0 to 1, when each opens and when it has shut, and which way it faces, in degrees. Five of them are struck out while the steel drives the
 * fight back, and the gate from which the greatest of the gold comes is the last to go.
 */
export const RINGS = [
  [36, 65, 4.6, .75, 2.05, 8.1, 220], [49, 76, 7.4, .4, 2.14, 10.3, 210], [58, 59.5, 5.2, .6, 2.26, 8.42, 214], [69, 71, 8, .3, 2.4, 8.84, 208], [107, 71, 8.6, .3, 2.54, 10.7, 214],
  [100, 42, 10.4, .1, 2.68, 11.1, 206], [79, 41, 6.4, .3, 2.8, 8.7, 214], [103, 19, 5.8, .3, 2.92, 8.56, 204], [85, 74.5, 13.6, 0, 3.04, DUEL_TIME.shut, 210],
] as const satisfies readonly (readonly [east: number, up: number, across: number, far: number, opens: number, shuts: number, faces: number])[];
/** The rings that a sword of the counter strikes out, by their place in `RINGS`. */
export const STRUCK_OUT = RINGS.flatMap(([, , , , , shuts], ring) => (shuts < DUEL_TIME.meets ? [ring] : []));
const KING = RINGS.length - 1;

/** What a golden weapon looks like, which ring it comes from, when its point shows in that, and how it flies. One of the first volley also has the spot of the ground in which it sticks, which way it does, and from when to when. */
type Volley = Readonly<{ like: keyof typeof GOLDEN; ring: number; shows: number; shoots: number; flight: Flight; sticks?: Readonly<{ at: Point; down: number; from: number; until: number }> }>;
/** Lies ready before its ring with so much of its length out of it, draws back once and shoots. */
function volley(like: Volley['like'], ring: number, shows: number, shoots: number, tip: number, out: number, ...flight: Leg[]): Volley {
  const [east, up] = RINGS[ring];
  const [x, y] = [Math.cos(tip * DEGREE), Math.sin(tip * DEGREE)];
  const at = (share: number, time: number, way: Leg[6]): Leg => { const on = GOLDEN[like] * (share - AHEAD); return [time, east + x * on, up + y * on, tip, 0, 0, way]; };
  return { like, ring, shows, shoots, flight: [at(-.04, shows, 'soft'), at(out, Math.min(shows + 1, shoots - .3), 'soft'), at(out, shoots - .16, 'soft'), at(out - .12, shoots, 'soft'), ...flight] };
}
/** How much of its length is in the ground of what sticks in that. */
export const BURIED = .34;
/** Beaten gold comes down behind the middle of the heap, this far to the east of its top and well below the crest there. */
const falls = (east: number, until: number, tip: number, roll: number, lean: number, rise: number): Leg => [until, east, -28, tip, roll, lean, 'flies', rise];
/** Rains down among the swords, against which nothing rises yet, and sticks in the ground until that bursts and flings it out over the heap. */
function rain(like: Volley['like'], ring: number, shows: number, shoots: number, from: number, [east, up]: Point, tip: number, until: number, fallen: number): Volley {
  const down = tip * DEGREE;
  const above = (AHEAD - BURIED) * GOLDEN[like];
  const middle = [east - Math.cos(down) * above, up - Math.sin(down) * above] as const;
  return { ...volley(like, ring, shows, shoots, 207, .42, [from, ...middle, tip, 0, 0, 'darts', 11], [until, ...middle, tip, 0, 0, 'soft'], falls(fallen, until + 1.5, tip + 640, 420, 40, 66)), sticks: { at: [east, up], down, from, until } };
}
export const VOLLEYS: Readonly<Record<GoldId, Volley>> = {
  rain4: rain('spear', 4, 2.8, DUEL_TIME.strikes, 4.22, [-37, -59], 236, 7.4, 6), rain7: rain('sabre', 7, 3, 3.98, 4.3, [-14, -47], 226, 7.54, 14),
  rain0: rain('axe', 0, 2.7, 4.06, 4.38, [-41, -17], 236, 7.32, 10), rain2: rain('sword', 2, 2.9, 4.14, 4.48, [-92, -24], 229, 7.2, 0),
  sword: volley('sword', 1, 2.66, 4.28, 210, .46, [4.78, -4.4, 44.4, 210, 0, 0, 'darts'], [4.9, -5, 44, 208, 0, 0, 'soft'], falls(12, 6.1, -230, 400, 50, 34)),
  axe: volley('axe', 3, 2.86, 4.98, 206, .42, [5.5, -14.9, 29.5, 206, 0, 0, 'darts'], [5.62, -15.3, 29.2, 208, 0, 0, 'soft'], [5.9, -19.8, 24, 214, 0, 0, 'soft'], falls(8, 7.1, 860, -400, 50, 36)),
  // It slides down along the other blade and drives into the top of the heap.
  spear: volley('spear', KING, 3.3, 5.76, 218, .4, [6.3, 18.6, 23.4, 221, 0, 0, 'darts'], [6.42, 18.2, 23, 219, 0, 0, 'soft'], [6.88, 11.2, 15.4, 228, 0, 0, 'soft'], [7.2, 11.2, 15.4, 228, 0, 0, 'soft'], falls(16, 8.4, 560, 200, 50, 50)),
  sabre: volley('sabre', 6, 3, 7.3, 216, .45, [7.72, 23, 28, 219, 0, 0, 'rushes'], [7.82, 22.7, 27.7, 216, 0, 0, 'soft'], falls(15, 8.9, -240, 400, 40, 34)),
  halberd: volley('halberd', 5, 3.1, 7.66, 204, .42, [8.12, 48.4, 36.4, 211, 0, 0, 'rushes'], [8.22, 48, 36, 214, 0, 0, 'soft'], falls(18, 9.3, 800, -300, 40, 28)),
  second: volley('sword', 1, 6.7, 7.92, 214, .44, [8.35, 33, 58.1, 217, 180, 0, 'rushes'], [8.47, 32.6, 57.7, 214, 180, 0, 'soft'], falls(18, 9.6, -260, 560, 40, 16)),
  king: volley('king', KING, 7.7, 8.62, 208, .3, [9, 59.3, 62.8, 208, 0, 0, 'rushes', 0, 1.45], [9.3, 58.9, 62.6, 208, 0, 0, 'soft', 0, 1.46], [9.78, 126, 96, 220, 60, 0, 'flies', 3, 1.3]),
  // It sticks in the ring by its wings, wriggles and comes free too late.
  late: { like: 'late', ring: KING, shows: DUEL_TIME.late, shoots: DUEL_TIME.frees, flight: [
    [DUEL_TIME.late, 99, 82.3, 209, 0, 0, 'soft'], [12.48, 90.2, 77.4, 209, 0, 0, 'tears'], [12.58, 91.2, 77.9, 214, 0, 0, 'soft'], [12.67, 90, 77.2, 204, 0, 0, 'soft'], [12.76, 90.8, 77.7, 212, 0, 0, 'soft'], [DUEL_TIME.frees, 95, 80, 209, 0, 0, 'soft'],
    [DUEL_TIME.swat, -33.3, 8.3, 209, 0, 0, 'darts', 0, 1.5], [DUEL_TIME.lets, -33, 8.5, 206, 0, 0, 'soft', 0, 1.5], [14.58, 60, 60.5, -871, 0, 0, 'flies', 5, 1.35], [14.86, 98, 81.8, -871, 0, 0, 'flies', 0, 1.2],
  ] },
};

/** How many times as large as on the ground a weapon looks where it comes nearest to us. */
export const NEAREST = Math.max(...[...Object.values<Flight>(RISES), ...Object.values(VOLLEYS).map(({ flight }) => flight)].flat().map(([, , , , , , , , near = 1]) => near));

/** No two clashes look the same: an edge glances off, two edges grind along each other, a point bursts into the heap, or both strike each other head-on. */
export const CLASH_KINDS = ['glances', 'grinds', 'bursts', 'meets'] as const;
/** So many seconds after they have met two edges begin to slide along each other, and if they do not slide they let go. Those that do let go as much later. */
export const HOLDS = { slides: .12, lets: .13 } as const;
/** Where weapons strike each other: how they do, when and where, along which line their edges meet, in degrees, how hard that is, and for how long they slide along each other after it, and how far. */
export type Clash = readonly [kind: typeof CLASH_KINDS[number], at: number, east: number, up: number, along: number, hard: number, slides?: readonly [seconds: number, east: number, up: number]];
export const CLASHES: readonly Clash[] = [
  ['glances', 4.78, -12, 40, 36, .9], ['grinds', 5.5, -24, 25, 38, .95, [.27, -4.6, -5.2]], ['bursts', 6.3, 6, 12.2, 40, 1, [.46, -7, -8.6]],
  ['glances', 7.72, 15.4, 22.6, 38, .7], ['grinds', 8.12, 37.4, 29.8, 34, .8], ['glances', 8.35, 25.8, 53, 35, .7],
  ['meets', DUEL_TIME.meets, 24, 44, 28, 1.6], ['meets', DUEL_TIME.swat, -50, -1, 29, 1.3, [DUEL_TIME.lets - DUEL_TIME.swat - HOLDS.lets, 0, 0]],
];

export const steelAt = (id: SteelId, since: number) => poseAt(RISES[id], since);
export const goldAt = (id: GoldId, since: number) => poseAt(VOLLEYS[id].flight, since);
const endOf = (flight: Flight) => flight[flight.length - 1][0];
/** Whether a golden weapon is on this side of its ring at all. */
export const isOut = (id: GoldId, since: number) => since > VOLLEYS[id].shows && since < endOf(VOLLEYS[id].flight);
/** How far a beaten one is on its last flight, from 0 to 1. On the second half of that it comes down behind the heap. Two of them go back into their ring instead. */
export function beatenAt(id: GoldId, since: number) {
  if (id === 'king' || id === 'late') return 0;
  const [[from], [until]] = VOLLEYS[id].flight.slice(-2);
  return clamp((since - from) / (until - from));
}
/** When a sword of the eight first sets out against the gold. Until then it only hangs there and sways. */
export const setsOutAt = (id: SteelId) => (RISES[id] as Flight).find(([, , , , , , way], leg) => leg > 1 && way === 'rushes')?.[0] ?? 0;

/** The fast stretches of all flights, on which a weapon leaves a trail: whose they are, from when to when, and where the end of its shaft is in between. Gold leaves none behind its ring, and what has been hit and only tumbles leaves none at all. */
export const RUSHES = [...STEEL.map((id) => ({ id, ring: undefined, long: STANDS[id][3], flight: RISES[id] as Flight })), ...GOLD.map((id) => ({ id, ring: VOLLEYS[id].ring, long: GOLDEN[VOLLEYS[id].like], flight: VOLLEYS[id].flight }))]
  .flatMap(({ id, ring, long, flight }) => flight.slice(1).flatMap(([until, east, up, , , , way], index) => {
    const [from, x, y] = flight[index];
    if (way === 'soft' || way === 'flies' || Math.hypot(east - x, up - y) <= 40) return [];
    const at = (time: number) => {
      const [here, last, next] = [time, Math.max(from, time - .004), Math.min(until - 1e-4, time + .004)].map((when) => poseAt(flight, when));
      const [dx, dy] = [next.east - last.east, next.up - last.up];
      const behind = (1 - AHEAD) * long * here.near / (Math.hypot(dx, dy) || 1);
      return { east: here.east - dx * behind, up: here.up - dy * behind, near: here.near };
    };
    const before = (time: number) => {
      if (ring === undefined) return true;
      const [[a, b, , , , , faces], tail] = [RINGS[ring], at(time)];
      return (tail.east - a) * Math.cos(faces * DEGREE) + (tail.up - b) * Math.sin(faces * DEGREE) > 0;
    };
    const times = Array.from({ length: 61 }, (_, step) => mix(from, until, step / 60)).filter(before);
    return times.length < 2 ? [] : [{ id, gold: ring !== undefined, from: times[0], until: times[times.length - 1], at }];
  }));

/** The line on which the weapons meet, by how far it lies from the top of the heap towards the rings, in 亿里: the gold drives it down, and then the ranks drive it back. */
const FRONT: Keys = [[4.6, 20], [5.4, 4], [6.9, -14], [7.3, -10], [8.2, 48], [9, 84], [9.8, 96]];
export const frontAt = (since: number) => along(FRONT, since);

/** The line on which the two great weapons meet, through where they do. The ranks leave it open so far to both sides. */
export const LANE = { through: [24, 44], way: [Math.cos(28 * DEGREE), Math.sin(28 * DEGREE)], wide: 13 } as const;
/** The wall of dust that their blow drives out over the ground: its middle, how flat its ring lies, how wide that is at first and by how much it widens, in 亿里, and how fast it slows down. */
export const BLAST = { middle: [12, 0], flat: .52, begins: 22, widens: 103, slows: 2.4 } as const;
/** Whom the ranks must not cross: the caravan on its road above the canyon, and the woodcutter at the ford below it. */
const PASSERS: readonly Extent[] = [[ROAD[0] - HEAP[0] - 9, ROAD[1] - HEAP[1] - 9, ROAD[2] - HEAP[0] + 9, ROAD[3] - HEAP[1] + 9], [FORD[0] - HEAP[0] - 14, FORD[1] - HEAP[1] - 14, FORD[0] - HEAP[0] + 14, FORD[1] - HEAP[1] + 14]];
/** A sword of the ranks: where it comes out of the ground and where it hangs in the air, how long it is and how far off, when it comes and when it goes home, two chance numbers, and how far its way bends to one side, as a share of that. */
export type Rank = Readonly<{ from: Point; to: Point; long: number; far: number; comes: number; goes: number; luck: Point; bends: number }>;
/** Which way the point of a sword shows as it gets to its place, in radians, give or take so much. */
const [HEADS, ASTRAY] = [33 * DEGREE, 22 * DEGREE];
/** Where a sword of the ranks is after a share of its way: it comes out of the ground steeply and bends over towards the enemy, along whose line it lies at last. */
export function rankAt({ from: [east, up], to, bends }: Pick<Rank, 'from' | 'to' | 'bends'>, share: number): Point {
  const [x, y] = [to[0] - east, to[1] - up];
  const aside = bends * share * (1 - share);
  return [east + x * share - y * aside, up + y * share + x * aside];
}
const RANKS = 420;
/** On its way home a sword of the ranks falls for so many seconds, stands in the ground for so many, and sinks into it. */
export const RANK_TIME = { falls: .62, stands: .42, sinks: .6 } as const;
/** The swords of the counter, the farthest first. They fill the light at the end of the gorge and the air around it, but for the gap. */
export function ranksOf(): readonly Rank[] {
  const rank = (i: number, attempt = 0): Rank => {
    const luck = (key: number) => chance(i + attempt * RANKS, key, 83);
    const near = i / RANKS;
    const beside = LANE.wide * (1.05 + 3.6 * luck(3) ** 1.5) * (luck(1) < .38 ? 1 : -1);
    const along = mix(-54, 84, luck(2));
    const to: Point = [LANE.through[0] + LANE.way[0] * along - LANE.way[1] * beside, LANE.through[1] + LANE.way[1] * along + LANE.way[0] * beside];
    const [east, up]: Point = luck(4) < .7 ? [mix(-120, -30, luck(5)), mix(-64, -14, luck(6))] : [mix(-90, 70, luck(5)), mix(-66, -48, luck(6))];
    const odd = luck(10);
    const found = { from: [east, up], to, luck: [luck(9), odd], bends: Math.tan(clamp(Math.atan2(to[1] - up, to[0] - east) - HEADS - ASTRAY * (odd - .5), -.9, .9)) } as const;
    const crosses = Array.from({ length: 24 }, (_, step) => (step + 1) / 24).some((share) => PASSERS.some(([west, south, right, top]) => { const [p, q] = rankAt(found, share); return p > west && p < right && q > south && q < top; }));
    const reach = Math.hypot(to[0] - east, to[1] - up);
    if (crosses || to[1] > 84 || to[1] < -22 || to[0] > 118 || reach < 60 || reach > 178) return rank(i, attempt + 1);
    // They come in three waves, of which the first is the largest. The blow of the two great weapons knocks all of them out of the air, and they come down the farthest first.
    const wave = luck(7) < .5 ? 0 : luck(7) < .8 ? 1 : 2;
    return {
      ...found, long: (6.5 + 11.5 * near ** 2.2) * mix(.75, 1.35, luck(11) ** 2), far: .74 * (1 - near) ** 1.1,
      comes: DUEL_TIME.counter + .3 * wave + .16 * luck(8), goes: mix(DUEL_TIME.homeward, DUEL_TIME.home, clamp((-10 - up) / 54) * .8 + .2 * luck(12)),
    };
  };
  return Array.from({ length: RANKS }, (_, i) => rank(i));
}

/** When a sword tears loose, and when it is back in the ground. */
export const tearsAt = (id: SteelId) => RISES[id][0][0];
export const landsAt = (id: SteelId) => endOf(RISES[id]);
/** Before it stirs the drawn sword takes over from the painted one, and once it has stopped quivering it gives way to that again. The ground under it is bare in the meantime. */
const [TAKES_OVER, STIRS, QUIVERS, GIVES_WAY] = [.32, 1.05, .5, .4];
const stirsAt = (id: SteelId) => Math.max(DUEL_TIME.shudder, tearsAt(id) - STIRS);
export const shownAt = (id: SteelId, since: number) => smooth((since - stirsAt(id)) / TAKES_OVER) * smooth((landsAt(id) + QUIVERS + GIVES_WAY - since) / GIVES_WAY);
export const isBare = (id: SteelId, since: number) => since > stirsAt(id) + TAKES_OVER && since < landsAt(id) + QUIVERS;
/** How hard a sword shudders before it tears loose, from 0 to 1, and how far it swings to one side after it has struck the ground, in radians. */
export const shudderAt = (id: SteelId, since: number) => smooth((since - stirsAt(id) - TAKES_OVER) / .4) * smooth((tearsAt(id) + .06 - since) / .06);
export const quivers = (age: number) => (age > 0 ? .05 * Math.sin(44 * age) * Math.exp(-7 * age) * smooth((QUIVERS - age) / .15) : 0);

/** How much of the light that wanders from blade to blade around the heap is out, from 0 to 1. It goes out as the wind dies and comes back once the last ring has shut, or it would draw the eye from the last blow. */
export function hushAt(since: number) {
  const { rung, stills, shut } = DUEL_TIME;
  return smooth((since - rung) / (stills - rung)) * (1 - smooth((since - shut) / 1.4));
}

/** Every how many seconds light slides up the great blade while nobody is there, how long it takes, and how often it does under a pointer. */
const [GLINTS, SLIDES, CALLED] = [7, 1.5, 1.9];
/** The light on the great blade: how far up it is, from 0 to 1, how bright, how much of it stays behind, and how brightly it stands on the pommel. A press sends it up at once, and with that the wind dies. */
export function glintAt(clock: number, gaze: number, since?: number) {
  if (since !== undefined) {
    const { rung } = DUEL_TIME;
    return { up: since / rung, bright: 1.25 * smooth((rung + .5 - since) / .5), stays: 1, rings: smooth((since - rung + .08) / .08) * Math.exp(-5.5 * Math.max(0, since - rung)) };
  }
  const every = gaze > .5 ? CALLED : GLINTS;
  const age = clock % every;
  const share = age / SLIDES;
  return { up: smooth(share) * 1.06 - .03, bright: share < 1 ? mix(.85, 1.1, gaze) * smooth(share / .12) * smooth((1 - share) / .16) : 0, stays: .25 + .4 * gaze, rings: mix(.6, .9, gaze) * smooth((age - .88 * SLIDES) / .12) * Math.exp(-6 * Math.max(0, age - SLIDES)) };
}

/** How far the gears are sunk behind the heap and the cliffs, in 亿里. They come up once the end of the gorge burns and are gone before it cools, or one would see through them. */
export const sunkenAt = (since: number) => { const sinks = clamp((since - DUEL_TIME.parts - .2) / 1.25); return 112 * (1 - smooth((since - .8) / 1.9) + sinks ** 2); };

/** How many teeth of the gears have passed. They start heavily, and stand still as long as the two great weapons do. */
export function turnedAt(since: number) {
  const { meets, parts } = DUEL_TIME;
  const runs = since < meets ? since : Math.max(meets, since - (parts - meets));
  const begun = Math.max(0, runs - .5);
  return .46 * (begun < 1.4 ? begun * begun / 2.8 : begun - .7);
}

/** So many things shine at once over the canyon besides the red light: the rings, and what is struck. */
export const MOST_LIGHTS = 11;

/** How far the red light has come, from 0 to 1. */
function duskAt(since: number) {
  const [[from, to], [fades, gone]] = [DUEL_TIME.dusk, DUEL_TIME.dawn];
  return smooth((since - from) / (to - from)) * smooth((gone - since) / (gone - fades));
}

/** How hard the ground shakes: as the spear drives into the heap, as the field bursts, and as the two great weapons let go of each other. While they hold each other nothing moves. */
const SHAKES: Keys = [[4.2, 0], [4.26, .25], [4.5, .2], [4.7, 0], [6.26, 0], [6.38, .3], [6.88, .55], [7.1, .15], [7.3, .6], [7.9, .3], [8.8, .1], [9, 0], [9.29, 0], [9.35, 1.1], [9.8, .4], [10.4, 0]];

/**
 * What the camera shows on a wide stage: both armouries and all of the heap. When all is quiet again it draws a little nearer, for there is something to come.
 */
const [WIDE, QUIET]: readonly Extent[] = [[-1675, -31, -1427, 124], [-1648, -11, -1437, 122]];
const framed = (since: number) => { const nears = smooth((since - 11.5) / 1.3); return WIDE.map((side, i) => mix(side, QUIET[i], nears)) as unknown as Extent; };
/**
 * A phone held upright has room for the swords that rise and the last of the rings, but then most of its height is quiet land. So it goes closer for as long as they fight: to the rings, along the three clashes down to the heap and up again
 * with the counter, until the two great weapons fill its width. The largest ring stays in sight. After that it draws back, for the last blade flies from one side to the other. Each row is a second, the middle of what is seen by then, east
 * and up from the top of the heap, and how wide that is.
 */
const UPRIGHT = [
  [0, 5.5, 18, 195], [1.9, 5.5, 18, 195], [3.8, 23, 38, 148], [5.6, 23.5, 27, 147], [6.7, 27.5, 19, 139], [7.3, 28, 20, 138], [DUEL_TIME.meets - .05, 34, 40, 127], [DUEL_TIME.parts + .1, 34, 40, 127], [11.1, 5.5, 18, 195],
] as const;
const [EASTWARDS, UPWARDS, ACROSS] = ([1, 2, 3] as const).map((axis): Keys => UPRIGHT.map((row) => [row[0], row[axis]]));
function followed(since: number): Extent {
  const [east, up, half] = [HEAP[0] + along(EASTWARDS, since), HEAP[1] + along(UPWARDS, since), along(ACROSS, since) / 2];
  return [east - half, up - half, east + half, up + half];
}
export const DUEL_COURSE = {
  lasts: () => DUEL_TIME.ends,
  shot: { view: (since: number, aspect: number) => ({ bounds: aspect < 1 ? followed(since) : framed(since), behind: DUEL.place }), times: [0, 1.6, 15.4, DUEL_TIME.ends] },
  quake: (since: number, _land: Land, [east, up]: Point) => along(SHAKES, since) * smooth((330 - Math.hypot(east - HEAP[0], up - HEAP[1])) / 180),
  dusk: duskAt,
} as const satisfies Course;
