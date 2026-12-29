import type { Point } from '@daoyuan/world-map/atlas';
import { CALABASH, GOURD, GOURD_SHEET, TILT } from '../art/gourd';
import { arch, clamp, mix, sample, smooth, TURN } from '../math';
import { beastAt, DUCKS, NEAR, ROLLS, TAKES, TIME, type Figure } from './gourd-beast';
import { shaken, SHAKES } from './gourd-shake';

const { home, hides } = GOURD;
const { bulb, upper, rim, waist } = CALABASH;
const run = GOURD_SHEET.play.runs;

/** How much of a height is left on the picture, as the map looks down on it, and how much of a way back. */
const [STANDS, LIES_BACK] = [Math.cos(TILT), Math.sin(TILT)];
/** East, north and up. */
export type Vector = readonly [east: number, north: number, up: number];
export const unitOf = ([x, y, z]: Vector): Vector => { const long = Math.hypot(x, y, z); return [x / long, y / long, z / long]; };
/** An axis that leans over to the right by an angle, and at the same time out of the picture towards the reader. */
const leaning = (lean: number, around = 0): Vector => [Math.sin(lean) * Math.cos(around), -Math.abs(Math.sin(lean)) * Math.sin(around), Math.cos(lean)];
/** The same for what lies: its direction on the ground, from the right over towards the reader to the left, and how far it points up. */
const pointing = (way: number, up: number): Vector => [Math.cos(up) * Math.cos(way), -Math.cos(up) * Math.sin(way), Math.sin(up)];
/** Something turned, plaited or carved: the ground under its middle, how high that is, where its axis points and how far it has rolled about that. */
export type Solid = Readonly<{ x: number; y: number; high: number; axis: Vector; rolled: number }>;
export type Calabash = Solid & Readonly<{ shut: boolean; hatted: boolean; /** The light in its opening. */ glow: number; /** The light in its bead. */ lamp: number; /** How far the hat has hopped off it. */ lift: number; /** How much larger it is while it swallows. */ swell: number; /** It hangs under the chin of the beast. */ hung?: true }>;

/** So many beats after the hat has begun to go, the stopper sits in its place again. */
const CORKED = 9;
/** Where the gourd lies with its opening to the beast, and where its base is held. */
const LIES = .35;
const HELD: Point = [LIES + bulb, 0];
/** How far a gourd leans over that lies on both of its bulbs. */
const FLAT = Math.PI / 2 + Math.asin((bulb - upper[1]) / upper[0]);

/** A spot on the axis of a thing, so far from its middle: to the right, back and up. */
const along = ({ x, y, high, axis }: Solid, far: number): Vector => [x + axis[0] * far, y + axis[1] * far * LIES_BACK, high + axis[2] * far];
/** Where that is on the picture. A height looks a little shorter from up there. */
const seen = ([x, y, high]: Vector): Point => [x, y + high * STANDS];

/** How high the middle of the lower bulb has to be for neither of the two to sink into the ground. */
const clear = (lean: number) => Math.max(bulb, upper[1] - upper[0] * Math.cos(lean));

/** The bead lights up while it leans and goes dark as it comes to rest. */
const lampOf = (...sinces: readonly number[]) => sinces.reduce((most, since) => Math.max(most, since > 0 && since < SHAKES ? smooth(since / 3) * smooth((SHAKES - since) / 6) : 0), 0);
/** A round base rolls: the middle goes over to the side to which it leans. */
const rocked = (lean: number, more: Partial<Calabash>): Calabash => ({ x: bulb * lean, y: 0, high: bulb, axis: leaning(lean), rolled: .25 * lean, shut: true, hatted: false, glow: 0, lamp: 0, lift: 0, swell: 0, ...more });
/** What it has taken in goes down in one gulp. */
const gulped = (since: number) => .13 * arch(clamp((since + 1.5) / 3.5)) - .05 * arch(clamp((since - 2) / 3));

export function gourdAt(beat: number): Calabash | undefined {
  const { opens, shuts, stands, first, second, third, pops, swings, aims, fires, sticks, kicks, again, shakes, stars, doffs, slings, dons, strolls, stirs, flash } = TIME;
  const [[leaves], , , [rolls]] = ROLLS;
  if (beat < 1 || beat > flash) return undefined;
  // It comes up in the sleeve that throws it.
  if (beat < leaves) return { ...gourdAt(leaves)!, x: 5.45, high: mix(1.05, 1.75, smooth((beat - 1) / (leaves - 1))), axis: leaning(1.25) };
  if (beat < opens) {
    // Over and over out of the reeds, three hops and a last roll.
    const [begins, ends, a, b, up] = ROLLS.find(([, until]) => beat < until) ?? ROLLS[3];
    const share = clamp((beat - begins) / (ends - begins));
    const lean = beat < rolls ? mix(TURN * .9, -FLAT + .25, (beat - leaves) / (rolls - leaves)) : -FLAT + .25 * Math.cos((beat - rolls) * .9) * Math.exp(-.33 * (beat - rolls));
    const [x, high] = [mix(a, b, begins === rolls ? 1 - (1 - share) ** 2 : share), Math.max(clear(lean), bulb + up * arch(share) + (begins === leaves ? .7 * (1 - share) : 0))];
    return { x, y: -.05 * smooth((beat - leaves) / 14), high, axis: leaning(lean, .22 * smooth((beat - 8) / 8)), rolled: 0, shut: true, hatted: false, glow: 0, lamp: 0, lift: 0, swell: 0 };
  }
  if (beat < shuts) {
    // The light lifts the neck as water does a hose.
    const up = smooth((beat - opens) / 4) * .52 + .02 * Math.sin(beat * 2.1);
    return { x: LIES + .06 * smooth((beat - opens) / 3) + .10 * smooth((beat - shuts + 2) / 2), y: -.05, high: bulb, axis: leaning(-FLAT + up, .22), rolled: 0, shut: false, hatted: false, glow: smooth((beat - opens) / 3), lamp: 0, lift: 0, swell: gulped(beat - shuts) };
  }
  if (beat < stands) {
    const t = (beat - shuts) / (stands - shuts);
    const lean = mix(-FLAT + .52, 0, smooth(t * 1.08));
    return { x: mix(LIES + .16, 0, t), y: -.05 * (1 - t), high: Math.max(clear(lean), bulb) + .95 * arch(t), axis: leaning(lean, .22 * (1 - t)), rolled: 0, shut: true, hatted: false, glow: 0, lamp: 0, lift: 0, swell: gulped(beat - shuts) };
  }
  if (beat < pops) {
    const lands = .16 * Math.sin((beat - stands) * .85) * Math.exp(-.42 * (beat - stands));
    // The third time it only gets half way, and something in there pushes against the stopper.
    const since = beat - third;
    const half = since > 0 ? -.4 * smooth(since / 5) - .035 * Math.sin(since * 2.4) * smooth((since - 3) / 3) : 0;
    return rocked(lands + shaken(beat - first, -1) + shaken(beat - second, 1) + half, { lamp: Math.max(lampOf(beat - first, beat - second), smooth(since / 3)) });
  }
  if (beat < swings) {
    const since = beat - pops;
    const fallen = clamp(since / 9);
    const lean = since < 9 ? mix(-.4, -FLAT, fallen ** 2) : -FLAT + .16 * Math.abs(Math.sin((since - 9) * .62)) * Math.exp(-.3 * (since - 9));
    return {
      x: mix(-.4 * bulb, LIES, smooth(since / 13)), y: -.05 * smooth(fallen), high: clear(lean) + .22 * arch(clamp(since / 9)), axis: leaning(lean, .22 * fallen), rolled: 0,
      shut: false, hatted: false, glow: smooth(1 - (since - 5) / 6), lamp: 0, lift: 0, swell: .10 * arch(clamp((since + 1) / 3)),
    };
  }
  if (beat < kicks) {
    // Half a circle about its base, and the neck comes round towards us.
    const t = clamp((beat - swings - .5) / 7);
    const way = mix(Math.PI - .22, .22, clamp(smooth(t) + .05 * Math.sin(Math.PI * clamp((beat - swings - 6) / 5))));
    // It bucks under the paw like a hose, and the slap that sets it off and the hat that shuts it jolt it.
    const pulls = beat > fires && beat < sticks;
    const up = beat > fires ? .5 * smooth((beat - fires) / 4) * smooth((sticks + 3 - beat) / 5) + (pulls ? .05 * Math.sin(beat * 2.1) + .03 * Math.sin(beat * 3.7) : 0) : .12 * smooth((beat - aims) / 4);
    const hatted = beat >= sticks;
    const knock = hatted ? .20 * Math.sin((beat - sticks) * 1.5) * Math.exp(-.45 * (beat - sticks)) : -.16 * arch(clamp((beat - fires) / 3));
    const back = -.10 * Math.abs(Math.sin(beat * .52)) * Number(pulls) - .16 * Number(hatted) * Math.exp(-.3 * (beat - sticks));
    const axis = pointing(way, Math.PI / 2 - FLAT + up + knock);
    return { x: HELD[0] + bulb * axis[0] + back, y: HELD[1] + bulb * axis[1], high: bulb, axis, rolled: -2.6 * smooth(t), shut: false, hatted, glow: beat < fires ? 0 : smooth((beat - fires) / 3) * smooth((sticks + 2 - beat) / 2), lamp: 0, lift: 0, swell: hatted ? gulped(beat - sticks - 2) : 0 };
  }
  if (beat < again) {
    // First it kicks out against whoever holds it, and then it jumps up by itself, as it did with the beast in it.
    const t = clamp((beat - kicks - 1.5) / (again - kicks - 1.5));
    const lean = mix(FLAT, 0, smooth(t * 1.08)) - .30 * arch(clamp((beat - kicks) / 2.2));
    return { x: mix(HELD[0] + bulb, 0, t), y: -.05 * (1 - t), high: Math.max(clear(lean), bulb) + 1.15 * arch(t), axis: leaning(lean, .22 * (1 - t)), rolled: -2.6 * (1 - t), shut: false, hatted: true, glow: 0, lamp: 0, lift: .10 * arch(clamp((beat - kicks) / 3)), swell: .08 * arch(clamp((beat - kicks + .5) / 2.5)) };
  }
  if (beat < doffs) {
    const lands = -.16 * Math.sin((beat - again) * .85) * Math.exp(-.42 * (beat - again));
    return rocked(lands + shaken(beat - shakes[0], -1) + shaken(beat - shakes[1], 1) + shaken(beat - shakes[2], -1, .9), {
      shut: false, hatted: true, lamp: lampOf(...shakes.map((at) => beat - at)),
      // The stars push the hat up, and light falls out under it.
      lift: .2 * arch(clamp((beat - stars + 1) / 5)) + .05 * arch(clamp((beat - stars - 4) / 3)), glow: smooth((beat - stars + 1) / 2) * smooth((stars + 9 - beat) / 6),
    });
  }
  const beast = beastAt(beat);
  const worn = beast && wornIn(beast.drawing);
  if (!worn) return undefined;
  // Let go, it swings under the chin and does not leap there.
  const hung = beat - slings - 7;
  const [, , , x, y, swings_] = hung >= 0 && beat < dons ? HOLDS.sling[2].map((from, i) => mix(from, worn[i], smooth((hung + .4) / 3.4))) : worn;
  const held = beat >= slings;
  const pulled = beast.drawing - run.doff.from;
  // Whoever is in there gives a sign of life now and then, and at last wants to be let out.
  const [one, two] = stirs.map((at) => beat - at);
  const twitch = one > 0 ? shaken(one, -1) + shaken(two, 1) : beat > strolls ? .12 * Math.sin((beat - strolls) * 2.2) * smooth(1 - Math.abs(((beat - strolls) % 24) - 16) / 4) : 0;
  // And there it swings out.
  const lean = swings_ * TURN / 360 + twitch + (hung > 0 ? .34 * Math.exp(-.22 * hung) * Math.cos(.85 * hung) : 0);
  // In its last beat on the ground the paw already has hold of it.
  if (!held) return rocked(lean, { shut: beat >= doffs + CORKED, hatted: pulled < 1, high: bulb + .28 * clamp(beat - slings + 2) });
  // On its cord it hangs before the beast, a little nearer to us.
  const [ground, up] = [beast.y - .12, (beast.high + y / 100) / STANDS + .13];
  return { x: beast.x + x / 100, y: ground, high: up, axis: leaning(lean), rolled: 0, shut: true, hatted: false, glow: 0, lamp: lampOf(one, two), lift: 0, swell: 0, hung: true };
}

/** The opening of the gourd on the picture, and on the ground below that. In the grass it is where the beast has ducked. */
export function mouthAt(beat: number): Readonly<{ on: Point; over: Point; high: number }> | undefined {
  const gourd = gourdAt(beat);
  if (!gourd) return beat > TIME.flash && beat < TIME.flash + 14 ? { on: [DUCKS[0], DUCKS[1] + .5], over: DUCKS, high: .5 } : undefined;
  const mouth = along(gourd, rim[0]);
  return { on: seen(mouth), over: [mouth[0], mouth[1]], high: mouth[2] };
}

/** Hundredths of a map unit from the spot of the beast: where its hat is and how that is tipped, then the middle of the gourd it wears and how that leans, both in degrees. See `gourd/layout.ts worn`. */
type Worn = readonly [hatX: number, hatY: number, tipped: number, gourdX: number, gourdY: number, leans: number];
const HOLDS: Readonly<Record<'doff' | 'sling' | 'don' | 'stroll' | 'held', readonly Worn[]>> = {
  doff: Array.from({ length: 4 }, (_, i): Worn => [0, 0, 0, 112, 36, [0, 5, 0, 0][i]]),
  sling: [[0, 0, 0, 106, 66, 4], [0, 0, 0, 113, 100, 24], [0, 0, 0, 70, 60, 42], [18, 169, 4, -20, 38, 88]],
  don: [[0, 0, 0, -28, 41, 75], [2, 148, 4, -26, 39, 78], [-11, 184, -9, -24, 41, 71], [2, 184, -2, -24, 41, 75]],
  // Only for its fright in the grass. The arm that holds it up has taken both back.
  held: [[1, 188, -7, -10, 44, 72]],
  stroll: [[12, 189, -4, -4, 42, 71], [27, 174, 4, 1, 39, 77], [28, 180, 4, 3, 40, 80], [12, 189, -4, -3, 42, 75], [-3, 178, -12, -8, 39, 69], [-3, 184, -12, -10, 41, 66]],
};
/** The cord on its way from the gourd over the head, in the same measure, for each drawing in which a paw lifts that. */
const LOOPS: readonly (readonly Point[][])[] = [
  [[[108, 96], [100, 122], [105, 150]], [[109, 96], [113, 120], [109, 148]]], [[[125, 128], [114, 172], [66, 203]], [[-46, 140], [-14, 176], [22, 197], [60, 201], [94, 182], [124, 128]]], [[[-74, 104], [-38, 172], [10, 197], [52, 182], [89, 134], [91, 82]]],
];
/** The cord on the beast itself, on the picture and in map units, as long as a paw lifts it over the head. After that the mane hides it. */
export const collarAt = ({ drawing, x, y, high }: Figure): readonly Cord[] => (LOOPS[drawing - run.sling.from] ?? []).map((cord, i, { length }) => ({
  lies: 0, sinks: drawing > run.sling.from && i === length - 1, path: cord.map(([u, v]): Point => [x + u / 100, y + high + v / 100]),
}));

/** What the beast holds and wears in a drawing, if it does. */
function wornIn(drawing: number): Worn | undefined {
  for (const name of ['doff', 'sling', 'don', 'stroll', 'held'] as const) {
    const { from: first, count } = run[name];
    if (drawing >= first && drawing < first + count) return HOLDS[name][drawing - first];
  }
  return undefined;
}

/** The hat as long as it is on nobody's gourd. */
export type Hat = Solid & Readonly<{ droop: number; /** On him in the grass, on the tail or on the head of the beast, or on its way over everything. */ on: 'tamer' | 'tail' | 'beast' | 'air'; /** How dark it is under the brim, where somebody crouches. */ hidden: number }>;
/** How far the hat has come up out of the reeds, by what its owner hopes and fears: beats, and map units above its place. */
const PEEPS = (() => {
  const { shuts, stands, first, second, third, pops, lands, regards, schemes, swings, aims, fires } = TIME;
  // It does not stir as long as the gourd stands still, and with every shake it jumps up by a head.
  const jumps = [[stands, .32], [first + SHAKES - 1, .50], [second + SHAKES - 1, .72], [third + 4, .90]];
  return [
    [0, 0], [2, -.12], [5, .25], [10, .3], [shuts, .2],
    ...jumps.flatMap(([at, high], i) => [[at, i ? jumps[i - 1][1] : .2], [at + 2, high + .07], [at + 4, high]]),
    [pops, .9], [pops + 3, 1.04], [lands, .8], [lands + 8, .42], [regards + 10, .4], [schemes, .38], [schemes + 3, -.28], [swings + 3, -.3], [aims + 1, .35], [aims + 3, .5], [fires, .5],
  ];
})();
const DROOPS = [[0, 0], [TIME.pops + 4, 0], [TIME.lands + 2, 1], [TIME.regards + 11, 1], [TIME.schemes + 2, .5], [TIME.aims, .15], [TIME.fires, 0]];

export function hatAt(beat: number, clock: number, ducked = 0): Hat | undefined {
  const { fires, sticks, doffs, dons, flash, out, end } = TIME;
  const peeping = (high: number, lean: number, more: Partial<Hat> = {}): Hat => ({ x: hides[0], y: hides[1], high: 1.36 + high, axis: unitOf([Math.sin(lean), .16, Math.cos(lean)]), rolled: 0, droop: 0, on: 'tamer', hidden: .8, ...more });
  // At rest it bobs up now and then, and ducks from a pointer.
  const bobs = .24 + .1 * smooth(Math.sin(clock * .9) * 1.4 - .3) - .55 * ducked;
  const peers = -.12 - .1 * smooth(Math.sin(clock * .9 - .5));
  if (beat < fires + TAKES.hat) {
    const rests = beat < 0 ? 1 : 1 - smooth(beat / 5);
    const high = beat < 0 ? 0 : sample(PEEPS, beat)[1];
    const tug = smooth((beat - fires - TAKES.hat + 7) / 6);
    const lean = -.14 - .3 * smooth((high - .3) / .5) - .5 * tug + (tug ? .06 * Math.sin(beat * 3) : 0);
    return peeping(high + .1 * tug + bobs * rests, mix(lean, peers, rests), { x: hides[0] - .5 * tug, droop: beat < 0 ? 0 : sample(DROOPS, beat)[1] });
  }
  if (beat < sticks) {
    // Off with it, last of all, and with its hollow side onto the opening.
    const t = (beat - fires - TAKES.hat) / (sticks - fires - TAKES.hat);
    const { over, high } = mouthAt(sticks - .01)!;
    // The light drags it down faster and faster.
    const fast = t ** 1.7;
    return { x: mix(hides[0] - .5, over[0] + .12, mix(t, fast, .6)), y: mix(hides[1], 0, t), high: mix(1.95, high, fast) + .55 * arch(t), axis: leaning(mix(-.6, FLAT - .2, smooth(t)), .3 * (1 - t)), rolled: 5 * t, droop: 0, on: 'air', hidden: 0 };
  }
  const [up, rests_, down] = [doffs + 3, doffs + 11, dons + 5];
  if (beat < up) return undefined;
  const [tail, brush] = [NEAR[0] - 1.06, 1.02];
  if (beat < rests_) {
    // Over its head and onto its tail, which has nothing else to do.
    const t = (beat - up) / (rests_ - up);
    return { x: mix(.05, tail, smooth(t)), y: mix(0, NEAR[1], t), high: mix(1.35, brush, t) + 1.1 * arch(t), axis: leaning(-TURN * smooth(t) + mix(.1, -.20, t), .25 * Math.sin(Math.PI * t)), rolled: 3 * t, droop: 0, on: 'air', hidden: 0 };
  }
  if (beat < dons) {
    const since = beat - rests_;
    return { x: tail, y: NEAR[1], high: brush - .07 * Math.exp(-.4 * since) * Math.cos(since * 1.3), axis: leaning(-.20 + .10 * Math.exp(-.2 * since) * Math.sin(since * 1.1), .1), rolled: 3, droop: 0, on: 'tail', hidden: .3 };
  }
  if (beat < down) {
    // The tail swings up, and off it goes onto the head.
    const t = (beat - dons) / (down - dons);
    return { x: mix(tail - .06, NEAR[0] + .02, t), y: NEAR[1], high: mix(brush, 1.62, t) + .68 * arch(t), axis: leaning(mix(-.5, .07, smooth(t)), .15), rolled: 3 + t, droop: 0, on: 'air', hidden: 0 };
  }
  const beast = beastAt(beat);
  const worn = beast && beat <= flash && wornIn(beast.drawing);
  if (worn) {
    const [x, y, tipped] = worn;
    return { x: beast.x + x / 100, y: beast.y, high: (beast.high + y / 100) / STANDS, axis: leaning(tipped * TURN / 360 - beast.turn, .12), rolled: 0, droop: 0, on: 'beast', hidden: .2 };
  }
  // Up again beside the arm that holds out the beast. The two look at each other, and then he looks after it.
  const since = beat - out;
  if (since < 0) return undefined;
  const rests = smooth((since - 31) / (end - out - 32));
  const high = sample([[0, -.9], [4, .74], [6, .60], [15, .60], [18, .76], [21, .56], [end, .56]], since)[1];
  const looks = sample([[0, .1], [3, -.20], [7, -.20], [10, -.42], [15, -.42], [17, -.04], [20, -.46], [28, -.30], [end, -.12]], since)[1];
  return peeping(mix(high, bobs, rests), mix(looks, peers, rests));
}

/** The stopper while it is out of the gourd: on its cord, on the ground, and in the paw of the beast. */
export function stopperAt(beat: number): Solid | undefined {
  const { opens, shuts, pops, swings, aims, kicks, again, doffs } = TIME;
  const lying = (x: number, y: number, rolled = 0): Solid => ({ x, y, high: .075, axis: unitOf([.93, -.36, .06]), rolled });
  if (beat >= opens && beat < shuts) {
    // On its cord it is whirled about the opening, and comes back as the light goes out.
    const t = (beat - opens) / (shuts - opens);
    const { over, high } = mouthAt(beat)!;
    const round = 2.2 + .62 * (beat - opens);
    const far = smooth(t * 5) * smooth((1 - t) * 4);
    return { x: over[0] - (.10 + .16 * Math.cos(round)) * far, y: over[1], high: high + (.16 + .30 * Math.sin(round)) * far, axis: leaning(-.9 + .8 * Math.sin(round)), rolled: 4 * t };
  }
  if (beat >= pops && beat < kicks) {
    // Out it flies, and then it lies where the gourd is turned away over it.
    const t = clamp((beat - pops) / 13);
    const turned = clamp((beat - swings - 2) / (aims - swings));
    const rests = lying(mix(LIES - .28, 1, smooth(turned)), -.42, 6 * turned);
    if (t === 1) return rests;
    const { over, high } = mouthAt(pops)!;
    return { x: mix(over[0], rests.x, t) - .62 * arch(clamp(t * 1.1)), y: mix(0, rests.y, t), high: mix(high, rests.high, t ** 2) + 1.2 * arch(t), axis: leaning(9 * t), rolled: 3 * t };
  }
  const [x, y]: Point = [1.22, -.3];
  if (beat >= kicks && beat < again) {
    // The gourd takes it along, some way behind.
    const t = (beat - kicks) / (again - kicks);
    return { x: mix(1, x, t) + .3 * arch(t), y: mix(-.42, y, t), high: .075 + .62 * arch(t), axis: leaning(TURN / 4 + TURN * t), rolled: 0 };
  }
  if (beat >= again && beat < doffs + CORKED) {
    const picked = smooth((beat - doffs - CORKED + 5) / 5);
    return picked ? { x: mix(x, .02, picked), y: mix(y, 0, picked), high: mix(.075, 1.42, picked) + .3 * arch(picked), axis: leaning(mix(1.4, 0, picked)), rolled: 0 } : lying(x, y);
  }
  return undefined;
}

/** A cord as the spots that it passes, on the picture and in map units, from the reeds on, how far it lies on the ground and not in the air, from 0 to 1, and whether it comes out of fur where it begins. */
export type Cord = Readonly<{ path: readonly Point[]; lies: number; sinks?: boolean }>;
const LOOP: readonly Point[] = [[4.1, .05], [3.7, -.14], [3.38, -.06], [3.12, -.2], [2.86, -.12], [2.66, -.22]];
export function cordsAt(beat: number, clock: number, ducked = 0): readonly Cord[] {
  const { fires, shuts, stands, pops, swings, kicks, again, doffs, seated } = TIME;
  const cords: Cord[] = [];
  const [gourd, stopper] = [gourdAt(beat), stopperAt(beat)];
  const tied = gourd && seen(along(gourd, waist[0]));
  // The end that the tamer has laid out. He pulls it in when he throws, and a little when somebody points at the beast.
  const laid = (beat < 0 ? 1 : beat < 4 ? 1 - smooth(beat / 4) : smooth((beat - seated - 1) / 8)) * (1 - .3 * ducked);
  if (laid > 0) {
    const twitch = .05 * smooth(Math.sin(clock * .9 + 1.4) * 3 - 2);
    cords.push({ lies: 1, path: LOOP.map(([x, y], i): Point => [mix(LOOP[0][0], x, laid) + twitch * i / 5, mix(LOOP[0][1], y, laid)]) });
  }
  if (tied && beat > 4 && beat < fires + 11) {
    // Behind the gourd it runs back to him, taut in the air and slack on the grass. In the end the light swallows it from his end on.
    const slack = Math.max(smooth((beat - 16) / 6) * smooth((shuts + 1 - beat) / 3), smooth((beat - stands) / 6) * smooth((pops - beat) / 2), smooth((beat - pops - 8) / 6));
    const eaten = smooth((beat - fires - 4) / 7);
    const path = Array.from({ length: 9 }, (_, i): Point => {
      const t = mix(eaten, 1, i / 8);
      // Once the gourd looks at the grass, the cord hangs down from its waist before it runs there.
      const hangs = .5 * smooth((beat - swings - 3) / 4) * Math.exp(-(((t - .88) / .12) ** 2));
      const wave = Math.sin(t * 9 + .6) * Math.sin(Math.PI * t) * mix(.10 * Math.sin(beat * .9), .15, slack) - .10 * slack * Math.sin(Math.PI * t) - hangs;
      return [mix(3.9, tied[0], t), mix(.05, tied[1], t ** mix(1, 4, slack)) + wave + eaten * .3 * Math.sin(i * 1.4 + beat) * (1 - i / 8)];
    });
    cords.push({ path, lies: slack * (1 - eaten) });
  }
  if (stopper && tied && beat < doffs + CORKED) {
    const [[a, b], [c, d]] = [tied, seen(along(stopper, 0))];
    // While it flies the cord runs after it in a bow, and beside the gourd that stands again it lies on the ground in a wave.
    const bow = [.22 * arch(clamp((beat - pops) / 12)) + .10 * arch(clamp((beat - kicks) / 10)), .20 * arch(clamp((beat - kicks) / 10))];
    const slack = smooth((beat - again) / 3) * smooth((doffs + 3 - beat) / 2);
    const between = [[.42, .04], [.66, -.22], [.98, -.13]].map(([x, y], i): Point => {
      const share = (i + 1) / 4;
      const hangs = Math.sin(Math.PI * share);
      return [mix(mix(a, c, share) + bow[0] * hangs, x, slack), mix(mix(b, d, share) + (bow[1] - .06) * hangs, y, slack)];
    });
    cords.push({ lies: slack, path: [[a, b], ...between, [c, d]] });
  }
  return cords;
}

type Colour = readonly [red: number, green: number, blue: number];
/**
 * Bands of light that wind themselves round something: from where to where on their way they are out, how far they have turned and how often each has raced into the opening, the middle of what they fetch, how wide they are around that, how much they wind themselves round it, from 0 to 1, how much of their way those run that pass before it, and which two colours it has.
 * Then the light that this throws on the ground: from which spot to which, and how strong it is.
 */
export type Coils = Readonly<{ out: readonly [from: number, to: number]; turned: number; flow: number; to: Point; wide: number; winds: number; before: number; tint: Colour; pale: Colour; from: Point; over: Point; shines: number }>;
/** The violet and the mane of the beast, and the washed indigo of the tamer. */
const [FUR, HEMP] = [{ tint: [.48, .42, .57], pale: [.805, .77, .80] }, { tint: [.33, .385, .475], pale: [.60, .67, .71] }] as const;
export function coilsAt(beat: number): Coils | undefined {
  const { opens, torn, shuts, pops, fires, sticks, flash } = TIME;
  const middle = ({ x, y, high }: Figure): Point => [x, y + high + GOURD_SHEET.middle];
  const lit = (begins: number, ends: number) => smooth((beat - begins) / 4) * smooth((ends - beat) / 6);
  const pulled = (begins: number, ends: number) => ({ out: [0, smooth((beat - begins) / 6) * smooth((ends - beat) / 3)], from: mouthAt(Math.min(beat, ends - .01))!.over, shines: lit(begins, ends + 2) }) as const;
  if (beat > opens && beat < shuts + 2) return { ...pulled(opens, shuts), ...FUR, turned: .2 * (beat - opens), flow: (beat - opens) / 12, to: middle(beastAt(Math.min(beat, shuts - .01))!), over: home, wide: mix(1.25, .5, smooth((beat - torn) / 9)), winds: 1, before: .74 };
  // Let go, the light runs the other way: it leaves the opening and has nothing left to hold.
  if (beat > pops && beat < pops + 12) return { out: [smooth((beat - pops - 2) / 7), smooth((beat - pops + 1) / 4)], ...FUR, turned: -.04 * (beat - pops), flow: 0, to: middle(beastAt(beat)!), wide: .95, winds: 1, before: 1, from: mouthAt(beat)!.over, over: home, shines: .4 * lit(pops - 2, pops + 12) };
  if (beat > fires && beat < sticks + 3) return { ...pulled(fires, sticks + 1), ...HEMP, turned: .11 * (beat - fires), flow: (beat - fires) / 12, to: [hides[0] - 1.3, hides[1] + 1.1], over: [hides[0], -.1], wide: mix(.95, .45, smooth((beat - fires - 10) / 9)), winds: .12, before: 1 };
  // And once more it falls out between the blades, where the beast has carried the gourd.
  if (beat > flash && beat < flash + 12) return { out: [0, 0], ...FUR, turned: 0, flow: 0, to: DUCKS, wide: 0, winds: 0, before: 1, from: DUCKS, over: [DUCKS[0] - 2.4, -.1], shines: lit(flash - 2, flash + 12) };
  return undefined;
}
/** How far the light in the clump has opened, from 0 to 1. */
export const glimpseAt = (beat: number) => beat <= TIME.flash - 1 || beat >= TIME.flash + 11 ? 0 : smooth((beat - TIME.flash + 1) / 2.5) * smooth((TIME.flash + 11 - beat) / 8);

/** The berry hops where something heavy comes down beside it. */
export function berryAt(beat: number): Solid {
  const { opens, shuts, lands, stars, seated } = TIME;
  // The light tugs at it, but it was meant for somebody else. When the beast comes down beside its trophies it hops out of the way, and back when that comes home.
  const tugged = .11 * smooth((beat - opens - 2) / 4) * smooth((shuts + 4 - beat) / 5);
  const aside = smooth((beat - stars - 10) / 7) * smooth((seated + 7 - beat) / 7);
  const [x, y] = [GOURD.berry[0] + tugged + .06 * aside, GOURD.berry[1] - .42 * aside];
  const hops = [[lands, .22], [stars + 10, .16], [seated, .24]].reduce((sum, [at, up]) => sum + up * arch(clamp((beat - at) / 7)), 0);
  return { x, y, high: .125 + hops, axis: unitOf([.35 + 3 * hops + 2 * tugged, -.2 - aside, .9]), rolled: 0 };
}

/** A gold star: where it is on the picture and where it was a moment before, how large, how far it has turned, a number of its own, and how much of the leaf has crumbled away. */
export type Star = Readonly<{ at: Point; was: Point; size: number; turn: number; own: number; crumbles: number; /** How strong the stroke still is that it draws behind it. */ trail: number }>;
export function starsAt(beat: number): readonly Star[] {
  const since = beat - TIME.stars;
  if (since < 0 || since > 25) return [];
  return [[.34, 1.70, -.22, .13], [1.0, 2.02, .10, .46], [1.66, 1.52, .34, .82]].map(([x, y, tilt, own], i): Star => {
    // Out together from behind the brim. Then each stays where it is, one leaf of gold on the picture, until it crumbles.
    const way = (beats: number): Point => { const t = 1 - Math.exp(-Math.max(0, beats) * (.29 + .03 * i)); return [x * t, 1.0 + y * t]; };
    return {
      at: way(since), was: way(since - 3.5), size: (.37 - .025 * i) * smooth(since / 2) * (1 + .3 * Math.exp(-since * .5)), turn: tilt * (1 - Math.exp(-since * .28)) + .4 * Math.exp(-since * .15), own,
      crumbles: smooth((since - 14 - 1.5 * i) / 8), trail: smooth(since / 2) * smooth((9 - since) / 6),
    };
  });
}
