import type { Point } from '@daoyuan/world-map/atlas';
import { chance, clamp, mix, smooth, TURN } from '../math';
import { ACTS, EXPLODES as T, HITS } from './explosion';
import { BRACES, celOf, HEAVES, HOISTS, LIMP, LUNGES, PROUD, RAISES, REARS, RISES, STRIDES, STRIKES, WAITS, type Cel } from './explosion-drawings';
import { CATCHES, CLOSES, givesAt, STRUCK } from './explosion-lotus';
import { WORN, type Held } from './explosion-strands';

/** Where her sword stands in the ground, from her feet, and there the stone has split. */
export const CLEFT: Point = [.86, -.02];
/** That once more, how deep it is in there, so that her hand is on its grip, and how deep its tip still is when it has levered itself out. */
const PLANTED = { x: CLEFT[0], deep: 1.1, tip: .62 } as const;
/** From the end of its grip to its tip, in 亿里. She herself is 2.33 tall. */
export const REACH = 2.84;
/** How far behind that its tassel hangs from the ring, and how far beside the middle of that. */
const RING = [.44, .05] as const;
/** How far from that end she holds it, right under its guard, and where from when she has it over her head on, so that it reaches farther. */
const [HOLD, LUNGING] = [.26, .04];

/** Which of her drawings is seen from when on, and how far to the right of her first spot the middle between her feet is. */
type Shot = readonly [time: number, drawing: number, x?: number];
/** Some drawings one after the other from a moment on, each for so long. */
const run = (from: number, each: number, first: number, count: number, x?: number): readonly Shot[] => Array.from({ length: count }, (_, index) => [from + each * index, first + index, x]);
/** The same few again and again until a moment. */
const round = (from: number, until: number, each: number, drawings: readonly number[], x?: number): readonly Shot[] => (
  Array.from({ length: Math.ceil((until - from) / each) }, (_, index) => [from + each * index, drawings[index % drawings.length], x])
);
/** Until she strides back out of it, she stands in her lunge. */
const [LUNGED, LEAVES] = [T.raised, T.swings - .42];
/** How far to the right of her first spot she stands in it, so that the circle lies around both her boots, and how far over the stone the ray pushes her back. */
const [LUNGE, SLIPS] = [.12, -.16];
const slippedAt = (since: number) => (since > T.threads && since < LEAVES ? SLIPS * (1 - Math.exp(-(since - T.threads) * 11)) : 0);
/** She points the sword along the way that the ray will take, which is a little steeper than the painter has it. */
const AIMS = .154;
/** How she trembles there under the weight of the sword, about her heels. */
const trembles = (since: number) => smooth((since - LUNGED) / .25) * smooth((LEAVES - since) / .12) * (.005 * Math.sin(since * 9.3) + .004 * Math.sin(since * 23.7));
/** Under the sword as she raises it again, its tip stands where it stood: so where she is follows from how high she holds it. */
function under(drawing: number): number {
  const { sword } = celOf(drawing);
  return sword ? PLANTED.x - sword.at[0] - sword.at[1] / Math.tan(-sword.turn) : 0;
}

/**
 * The film. At first she looks at whoever has touched her, points at herself and takes hold. She heaves, and nothing moves. She heaves once more, it gives way, and for a moment she hangs behind it on one leg before she has it upright.
 * She lunges with it and holds it there until everything holds its breath, and rams it into the ground. The wave tears at her, she is beside herself with joy, and by the time the camera is back her fingers make a V. Then she is spent.
 */
let film: readonly Shot[] | undefined;
const filmed = () => [
  [0, WAITS + 9], [.06, WAITS + 10], [.12, WAITS + 11],
  ...run(.34, .06, HEAVES, 5), [.70, HEAVES + 5], [.77, HEAVES + 6], [.90, HEAVES + 5], [.97, HEAVES + 6], ...run(T.loosens, .055, HEAVES + 7, 5),
  ...run(T.loosens + .36, .06, HOISTS, 2), [T.loosens + .48, HOISTS + 2], [LUNGED - .31, HOISTS + 3],
  // She has it upright before her and draws up her knee. One long stride, and she has all her weight behind it. As the ray leaves the tip, it throws her back, and her boots slip on the stone.
  [LUNGED - .25, REARS], [LUNGED - .17, REARS + 1], [LUNGED - .055, STRIDES, LUNGE / 2], ...round(LUNGED, T.threads, .13, [LUNGES, LUNGES + 1], LUNGE), [T.threads, STRIDES + 1, LUNGE], ...round(T.threads + .19, LEAVES, .13, [LUNGES + 1, LUNGES], LUNGE),
  [LEAVES, STRIDES], [T.swings - .36, STRIKES], ...run(T.swings, .055, STRIKES + 1, 4), [T.swings + .22, STRIKES + 5], [T.swings + .52, STRIKES + 6], [T.swings + .64, STRIKES + 7], [T.bursts + .8, STRIKES + 8],
  [HITS - .07, STRIKES + 9], ...round(HITS + .03, HITS + .75, .12, [STRIKES + 10, STRIKES + 11]), [HITS + .75, BRACES], [HITS + 1.1, BRACES + 1], [HITS + 1.5, BRACES + 2], [HITS + 1.62, BRACES + 3],
  ...round(HITS + 1.8, T.back - .1, .17, [BRACES + 4, BRACES + 5]),
  [T.back - .1, BRACES + 6], [T.back, BRACES + 7], [T.back + .18, BRACES + 8], [T.back + .25, BRACES + 9], [T.back + .65, BRACES + 10], [T.back + .9, BRACES + 11],
  // She looks back at the flower. It is there. Two tiny steps, and she lets herself fall.
  [ACTS.glances, PROUD], [ACTS.glances + .1, PROUD + 1], [ACTS.glances + .19, PROUD + 2], [ACTS.glances + .5, PROUD + 3], [ACTS.glances + .8, PROUD + 4], [ACTS.glances + 1.12, PROUD + 5], [ACTS.glances + 1.22, PROUD + 6],
  ...run(ACTS.steps, .09, PROUD + 7, 3), [ACTS.steps + .29, PROUD + 10, -.12], [ACTS.steps + .37, PROUD + 11, -.20],
  [ACTS.steps + .47, LIMP, -.24], [ACTS.steps + .58, LIMP + 1, -.24], [ACTS.topples - .06, LIMP + 2, -.24], [ACTS.topples + .16, LIMP + 3, -.24], [CATCHES, LIMP + 4, -.24], [CATCHES + .30, LIMP + 5, -.24],
  // The sword comes down as well: one eye opens. All is well, and a thumb goes up.
  [STRUCK, LIMP + 11, -.24], ...run(ACTS.salutes, .07, LIMP + 6, 2, -.24), [ACTS.salutes + .14, LIMP + 8, -.24], [ACTS.salutes + .65, LIMP + 9, -.24], [ACTS.salutes + 1.1, LIMP + 10, -.24], [ACTS.salutes + 1.2, LIMP + 11, -.24],
  // She draws in her feet and gets up beside the grip of the sword, dusts herself off, and raises it like a ladder.
  ...[-.26, -.32, -.42, -.55, -.70, -.84].map((x, index): Shot => [ACTS.rises + .11 * index, RISES + index, x]),
  ...[-.92, -1.02, -1.10, -1.16, -1.20, -1.22].map((x, index): Shot => [ACTS.rises + .95 + .10 * index, RISES + 6 + index, x]),
  [ACTS.rises + 1.75, RAISES, -1.26], [ACTS.rises + 1.9, RAISES + 1, -1.28], [ACTS.rises + 2.02, RAISES, -1.30], [ACTS.rises + 2.14, RAISES + 1, -1.32], [ACTS.raises - .12, RAISES + 2, -1.45],
  ...Array.from({ length: 7 }, (_, index): Shot => [ACTS.raises + .115 * index, RAISES + 4 + index, under(RAISES + 4 + index)]),
  [ACTS.raises + .81, RAISES + 11], [ACTS.raises + 1.25, WAITS + 1], [ACTS.raises + 1.4, WAITS],
] satisfies readonly Shot[];

/** The drawing that is seen at a moment, and the one that comes after it. */
function shotAt(since: number): readonly [now: Shot, next: Shot | undefined] {
  film ??= filmed();
  let [low, high] = [0, film.length - 1];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (film[middle][0] <= since) low = middle; else high = middle - 1;
  }
  return [film[low], film.at(low + 1)];
}

/** How she waits: she breathes, blinks, admires the sword and looks out for something to blow up. With a pointer on her for so many seconds she looks at that and points at herself: watch this! */
export function waitingAt(clock: number, pointed?: number): number {
  if (pointed !== undefined) return WAITS + (pointed < .28 ? 9 : pointed < .38 ? 10 : 11);
  const LASTS = 3.4;
  const [beat, now] = [Math.floor(clock / LASTS), clock % LASTS];
  const does = chance(beat, 61);
  if (does > .80 && now > .5 && now < 2.5) return WAITS + (now < .62 || now > 2.38 ? 5 : 6);
  if (does < .22 && now > .5 && now < 2.6) return WAITS + (now < .62 || now > 2.48 ? 7 : 8);
  if (Math.abs(now - 1.1 - 1.4 * chance(beat, 62)) < .065) return WAITS + 4;
  return WAITS + (now < 1.3 ? 0 : now < 1.6 ? 1 : now < 2.7 ? 2 : now < 3 ? 1 : 0);
}

/** One of her drawings as it stands: where the middle between her feet is, and how far all of it is turned about her heels, to the left. */
export type Shown = Readonly<{ drawing: number; x: number; y: number; turn: number; /** Whether she lies on her back in it. */ down: boolean }>;
/** Where her heels are from the middle between her feet. About them she topples. */
export const HEELS = -.09;
/** She comes to lie with her heels on the ground and her back on the petals. */
const LIES = Math.PI / 2;
/** How much nearer to the standing sword she steps where both her hands would not get to it. The rest of the way it leans to her. */
function nearerIn(drawing: number): number {
  const { sword, hands } = celOf(drawing);
  return sword?.planted && hands.length > 1 ? .62 * (PLANTED.x - hands.reduce((sum, [u]) => sum + u, 0) / hands.length) : 0;
}
export function shownAt(since: number): Shown {
  const [[, drawing, stands = 0], next] = shotAt(since);
  // Walking under the sword as she raises it she goes along with it.
  const x = mix(stands, next?.[2] ?? 0, since > ACTS.raises && next && !celOf(next[1]).sword?.planted ? sweepsAt(since) : 0) + nearerIn(drawing);
  const age = since - ACTS.topples;
  if (age <= 0) return { drawing, x: x + slippedAt(since), y: 0, turn: trembles(since), down: false };
  // Limp as a sack, and ever faster. The petals give, throw her up a little and rock her, and once more as the sword comes down on her.
  if (since < CATCHES) return { drawing, x, y: 0, turn: LIES * (age / (CATCHES - ACTS.topples)) ** 2.5, down: false };
  const [caught, struck] = [since - CATCHES, Math.max(0, since - STRUCK)];
  const rocks = .15 * Math.exp(-caught * 3.4) * Math.sin(caught * 9.5) - .10 * Math.exp(-struck * 6) * Math.sin(struck * 15);
  const up = smooth((since - ACTS.rises) / .5);
  // Those of her lying are drawn as she lies.
  const seat = .12 * smooth((since - ACTS.rises) / .4) * (1 - smooth((since - ACTS.rises - .8) / .45));
  return { drawing, x, y: seat, turn: since < ACTS.rises + .95 ? (rocks + .13 * givesAt(since)) * (1 - up) : 0, down: drawing >= LIMP + 4 && drawing < RISES + 5 };
}
/** Where on the ground before her first spot something on her is that is told from the middle between her feet. */
export function onHer({ x, y, turn }: Shown, [u, v]: Point): Point {
  const [sine, cosine] = [Math.sin(turn), Math.cos(turn)];
  return [x + HEELS + (u - HEELS) * cosine - v * sine, y + (u - HEELS) * sine + v * cosine];
}

/** Her sword: where the end of its grip is from her first spot, which way it points, in radians from the right upwards, how deep it is in the ground, and whether it is behind her. */
export type Sword = Readonly<{ grip: Point; turn: number; sunk: number; behind: boolean }>;
/** How long it falls, how far it has tipped over to the left when she and the petals stop it, and how far when it lies on the stone. */
const [FALLS, LEANS, LOWEST] = [.74, 1.31, 1.45];
/** From when it falls until she raises it again. */
export const swordLies = (since: number) => since >= ACTS.sword && since < ACTS.raises;
/** How far it has tipped over by itself. It has stood there well enough until she fell down beside it: since then it totters, to one side and to the other, goes down ever faster and jumps up twice from where it lands. */
function tippedAt(since: number): number {
  const age = since - ACTS.sword;
  if (since < CATCHES || since >= ACTS.raises) return 0;
  const totters = .055 * smooth((since - CATCHES) / .3) * Math.sin((since - CATCHES) * 12.1) * (1 - smooth(age / .25));
  if (age <= 0) return totters;
  if (age < FALLS) return totters + LEANS * (age / FALLS) ** 2.6;
  const jump = age - FALLS;
  // As she gets up, its grip slides down from her and the petals onto the stone.
  const slides = since - ACTS.rises - .55;
  const rests = slides <= 0 ? 0 : slides < .22 ? (slides / .22) ** 2 : 1 - .16 * Math.exp(-(slides - .22) * 7) * Math.abs(Math.sin((slides - .22) * 16));
  return LEANS - .19 * Math.exp(-jump * 4.6) * Math.abs(Math.sin(jump * 9)) - .10 * givesAt(since) + (LOWEST - LEANS) * rests;
}
/** It turns about the spot where it stands in the ground. */
function stood(tipped: number, deep: number): Sword {
  const turn = Math.PI / 2 + tipped;
  return { grip: [PLANTED.x + (REACH - deep) * Math.cos(turn), (REACH - deep) * Math.sin(turn)], turn: turn - Math.PI, sunk: deep * (1 - smooth(tipped / 1.1)), behind: false };
}
/** Her drawings follow each other in steps, but the sword that she swings goes all the way from one to the next. It takes no longer than this, so that it rests as long as she does. How far it is on that way: */
const SWEEPS = .065;
function sweepsAt(since: number): number {
  const [, next] = shotAt(since);
  return next ? clamp(1 - (next[0] - since) / SWEEPS) : 0;
}
const holdIn = (drawing: number) => (drawing >= HOISTS && drawing < STRIKES ? LUNGING : HOLD);
/** Which way she holds it in a drawing, as far as she does. */
function heldIn(drawing: number): number | undefined {
  const { sword } = celOf(drawing);
  return sword && !sword.planted ? sword.turn + (drawing >= LUNGES && drawing < STRIDES ? AIMS : 0) : undefined;
}
function sweptAt(since: number): number {
  const [[, drawing], next] = shotAt(since);
  const turn = heldIn(drawing) ?? celOf(drawing).sword?.turn ?? 0;
  const far = ((next && heldIn(next[1])) ?? turn) - turn;
  return turn + (far - TURN * Math.round(far / TURN)) * sweepsAt(since);
}
export function swordAt(since: number): Sword {
  const shown = shownAt(since);
  const { drawing, x } = shown;
  const { sword } = celOf(drawing);
  // Rammed down it goes in all the way, and falling over it levers itself out. She raises it on its tip, and in the end it sinks in again by its own weight.
  if (!sword || sword.planted || swordLies(since)) {
    const rammed = smooth((since - T.swings - .16) / .10);
    const levered = since < ACTS.sword ? 0 : since < ACTS.raises ? clamp((since - ACTS.sword) / FALLS) ** 2 : 1 - smooth((since - ACTS.raises - .81) / .10);
    // With both hands on it she pulls it towards her.
    const { hands } = celOf(drawing);
    const pulled = sword?.planted && hands.length > 1 ? hands.reduce((sum, [u, v]) => sum + Math.atan2(PLANTED.x - x - u, v), 0) / hands.length : 0;
    return stood(tippedAt(since) + pulled, since > T.swings && since < T.swings + .3 ? mix(.1, PLANTED.deep, rammed) : mix(PLANTED.deep, PLANTED.tip, levered));
  }
  if (since > ACTS.rises) return stood(Math.PI / 2 + sweptAt(since), PLANTED.tip);
  // It is so heavy that it goes too far as she lunges, and never quite holds still there. The thread kicks as it leaves.
  const held = since > T.raised && since < T.swings - .3;
  const swings = (from: number, far: number, fades: number, fast: number) => (since < from ? 0 : far * Math.exp(-(since - from) * fades) * Math.sin((since - from) * fast));
  const turn = sweptAt(since) + (held ? .016 * Math.sin(since * 11) + .010 * Math.sin(since * 27) + swings(T.raised, -.24, 6, 13) + swings(T.threads, .13, 7, 15) : 0);
  const [east, up] = [Math.cos(turn), Math.sin(turn)];
  const [handX, handY] = onHer(shown, sword.at);
  const [, next] = shotAt(since);
  const hold = mix(holdIn(drawing), holdIn(next?.[1] ?? drawing), sweepsAt(since));
  const grip: Point = [handX - hold * east, handY - hold * up];
  return { grip, turn, sunk: up < 0 ? clamp((grip[1] + REACH * up) / up, 0, REACH) : 0, behind: sword.behind };
}
/** How much of the script in it is alight, how brightly that shines on her, and how brightly it burns at the tip. */
export function burnsAt(since: number): Readonly<{ lit: number; shines: number; tip: number }> {
  const wakes = clamp((since - T.lit + .55) / .55);
  return { lit: wakes * (1 - smooth((since - ACTS.salutes) / 2)), shines: wakes * (1 - smooth((since - T.swings - .2) / .5)), tip: clamp((since - T.lit) / .1) * clamp((T.swings + .5 - since) / .3) };
}
export const tipOf = ({ grip: [x, y], turn }: Sword): Point => [x + REACH * Math.cos(turn), y + REACH * Math.sin(turn)];

/** The glint at her feet, from there: one of the spirit stones that fall out of her pouches. How large and how bright it is by the scene's clock, by the seconds since somebody touched it, and by how long a pointer is on it, from 0 to 1. */
export const GLINT: Point = [.40, -.46];
export function glintAt(clock: number, since: number | undefined, gaze: number): Readonly<{ wide: number; shine: number }> {
  if (since !== undefined) {
    // It answers the touch, and is not seen again before all is over.
    const flares = smooth(since / .09) * (1 - smooth((since - .16) / .4));
    return { wide: .50 + .62 * flares, shine: Math.max(.9 * flares, .34 * smooth((since - T.sleeps + 1.2) / 1)) };
  }
  // It catches the light now and then, and never quite loses it.
  const beat = clock % 3.6;
  const catches = smooth(beat / .16) * (1 - smooth((beat - .2) / .75)) + .45 * smooth((beat - .95) / .12) * (1 - smooth((beat - 1.1) / .5));
  return { wide: .50 + .55 * catches + .45 * gaze, shine: Math.min(1, .34 + .66 * catches + .6 * gaze) };
}

/** Dust that her sword raises: where, from when on, how wide and how high. It tears it out of the ground and rams it back in, it comes down flat, and in the end it stands again. */
const SCUFFS: readonly (readonly [x: number, from: number, wide: number, high: number])[] = [
  [PLANTED.x, T.loosens + .05, .85, .75], [PLANTED.x, T.swings + .2, 1.30, .80], [PLANTED.x + .35, STRUCK, 1.45, .42], [PLANTED.x, ACTS.raises + .85, .75, .42],
];
/** How long it takes to settle. */
const SETTLES = 1.15;
export const scuffsAt = (since: number) => SCUFFS.flatMap(([x, from, wide, high], index) => (since > from && since < from + SETTLES ? [{ at: [x, -.05] satisfies Point, age: (since - from) / SETTLES, spread: [wide, high], luck: 3 + 11 * index }] : []));

/** How far she lies, from 0 to 1: she topples, and later sits up. */
export const liesIn = ({ down, turn }: Shown, { leans }: Cel) => smooth(down ? (-leans - .3) / .8 : turn / 1.2);
/** How her hair comes to lie on the petals, from where it is tied to its tip: a little over their rim, and in a loose bow down along the outer ones. */
const SPREAD: readonly Point[] = [[-2.52, .18], [-2.70, .28], [-2.90, .32], [-3.09, .26], [-3.24, .14], [-3.40, .02], [-3.60, -.01]];
/** How the two ends of her sash do, from her waist over the edge of the petal before her. */
const SPILLS: readonly (readonly Point[])[] = [
  [[-1.44, .35], [-1.42, .15], [-1.33, -.06], [-1.21, -.21], [-1.05, -.32], [-.86, -.36]],
  [[-1.45, .37], [-1.52, .18], [-1.57, -.03], [-1.56, -.22], [-1.48, -.39]],
];
/** Such a line for something that is held a little beside where it begins: what is near to that goes along with it, and its tip stays. */
const drawnTo = ([x, y]: Point, line: readonly Point[]): readonly Point[] => line.map(([u, v], index) => {
  const near = (1 - index / (line.length - 1)) ** 2;
  return [u + (x - line[0][0]) * near, v + (y - line[0][1]) * near];
});

/** Where her hair, the ends of her sash, her pouches and the tassel of her sword are held, in the order of `WORN`, in a drawing as it stands. */
export function heldOn(strand: number, shown: Shown, cel: Cel, sword: Sword): Held {
  const { knot, hair, belt: [x, y], leans } = cel;
  const { down } = shown;
  const lies = liesIn(shown, cel);
  if (strand < 3) {
    // Her hair falls away behind her, on the side to which she does not look. When she looks at us it hangs over her back, which is at the left, a little beside her head, or nothing would be seen of it.
    const front = 1 - Math.min(1, 2 * Math.abs(Math.cos(hair)));
    const side = hair < Math.PI / 2 && front < .45 ? 1 : -1;
    // As she falls it streams along with her head, and then it lies on the petals. The shorter locks lie closer to her, and all of them come together at its tip.
    const at = onHer(shown, [knot[0] + side * .17 * front, knot[1] - .10 * front]);
    const streams = down ? Math.PI - .4 : Math.PI / 2 + shown.turn - .22 * (1 - strand * .3);
    const rests = down ? drawnTo(at, SPREAD.map(([u, v], index) => [u + .045 * strand * index / 3, v - .06 * strand * Math.sin(Math.PI * index / 6)])) : undefined;
    return { at, way: mix(hair - side * (.75 + .5 * front + .12 * strand) + shown.turn, streams, lies), floor: down ? -.6 : mix(.03, .1, lies), firm: down ? .10 * smooth((lies - .75) / .2) : .05 * smooth((shown.turn - .3) / .5), rests };
  }
  /** So far along her belt to the right of her hip, and up from there. */
  const on = (along: number, up: number) => onHer(shown, [x + along * Math.cos(leans) + up * Math.sin(leans), y - along * Math.sin(leans) + up * Math.cos(leans)]);
  /** Down along her legs. */
  const legs = -Math.PI / 2 - leans + shown.turn;
  // As long as she stands it is knotted before her hip, so that its ends fall beside the arm that hangs there, and the pouches make room for it.
  const stands = smooth((y - .8) / .25);
  if (strand < 5) {
    // While she lies there they fall over the edge of the petal, and as she sits up they are drawn along until they hang from her.
    // Lying down she was painted with her belt a little nearer to her head.
    const at = on(mix(mix(-.15, -.055, stands) + .05 * (strand - 3), .06 + .02 * (strand - 3), lies), down ? mix(-.02, .11, smooth((-leans - 1.15) / .22)) : -.02);
    const way = Math.PI * 1.40 + shown.turn - (down ? 0 : leans);
    const low = 1 - smooth((y - .5) / .2);
    const line = SPILLS[strand - 3];
    const hung = WORN.sash[strand - 3].long / (line.length - 1);
    const sways = (index: number) => .05 * (strand - 3.4) * Math.sin(Math.PI * index / (line.length - 1));
    const rests = low > 0 ? drawnTo(at, line).map(([u, v], index): Point => [mix(at[0] + Math.cos(way) * hung * index + sways(index), u, lies), mix(at[1] + Math.sin(way) * hung * index, v, lies)]) : undefined;
    // Until she is on her feet nothing but the petals is under them, and over these they hang down.
    const laps = down || (shown.drawing >= RISES && shown.drawing < RAISES);
    return { at, way, floor: laps ? Math.min(.03, at[1] - 1.02 * WORN.sash[strand - 3].long) : mix(.03, .34, lies), firm: .07 * low, rests };
  }
  const floor = mix(.03, .34, lies);
  // The pouches lie on her as soon as she tips over.
  if (strand < 8) return { at: on([-.04, .09, .21][strand - 5] + [.035, .02, .01][strand - 5] * stands, -.07), way: legs, floor, firm: down ? 1 : smooth((shown.turn - .04) / .16) };
  const [along, across] = [Math.cos(sword.turn), Math.sin(sword.turn)];
  return { at: [sword.grip[0] - RING[0] * along + RING[1] * across, sword.grip[1] - RING[0] * across - RING[1] * along], way: -Math.PI / 2, floor: .03 };
}
export function heldAt(strand: number, since: number): Held {
  const at = (time: number) => {
    const shown = shownAt(Math.max(0, time));
    return heldOn(strand, shown, celOf(shown.drawing), swordAt(Math.max(0, time)));
  };
  // What hangs on her does not leap from one drawing to the next.
  const [from, to] = [at(since - .05), at(since)];
  // As she sits up her hair is heavy enough to have swung down by the time she does.
  const weighs = strand < 3 ? 1 + 3 * smooth((since - ACTS.rises - .15) / .1) * (1 - smooth((since - ACTS.rises - 1.1) / .5)) : 1;
  return { ...to, at: [mix(from.at[0], to.at[0], .6), mix(from.at[1], to.at[1], .6)], way: mix(from.way, to.way, .6), weighs };
}
/** From when she has fallen into the flower until she stands, the ends of her sash hang over the petals before her. So long they are loose and run out thin: whether they do, and how loose they are. */
export const sashAt = (since: number) => ({ laps: since > CATCHES + .28 && since < CLOSES, loose: smooth((since - CATCHES) / .2) * (1 - smooth((since - CLOSES) / .7)) });
/** How much of what moves on her is the breeze that is there while nobody has touched her, and that goes over into the rest. */
export const breezeAt = (since: number | undefined) => (since === undefined ? 1 : 1 - smooth(since / .45) + smooth((since - T.sleeps + 1) / .9));
/** For how long what the wave has brought along has been drifting by, which goes on long after that. */
export function broughtAt(since: number): number | undefined {
  const age = since - HITS + .2;
  return age > 0 && age < 11 ? age : undefined;
}
/** The wind on the ridge: a breeze, then the breath of the spell from the valley, which is strongest as she lunges into it, the wave as it gets here, and calm. */
export function windAt(since: number): Point {
  const spell = smooth((since - LUNGED + .1) / .15) * (1 + .9 * smooth((T.crosses - since) / .8)) * (1 - smooth((since - T.held) / .15));
  const wave = since < HITS ? 0 : Math.exp(-(since - HITS) / 1.2);
  const rest = smooth((since - T.bursts) / .6) * (1 - smooth((since - T.returns + .5) / 2.4));
  return [-4 - 17 * spell - 78 * wave - 15 * rest, 2 + 7 * spell + 10 * wave + 5 * rest];
}
