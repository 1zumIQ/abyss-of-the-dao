import { RISE, TILT } from '@daoyuan/world-map/ui/tooling';
import type { Fan, Strand } from './forms';
import {
  below, between, clamp, degrees, minus, mix, plus, smoothstep, times, TURN, wayFrom, wayOf, type Place, type Seen,
  type Spot,
} from './numbers';

/** When something comes, is at its greatest, begins to go and is gone, in seconds after the press. */
export type Life = readonly [comes: number, stands: number, falls: number, gone: number];
/** Four spots of a strand, from the sea to where its crest begins to roll. */
type Spots = readonly Spot[];

/**
 * A wave as it is designed: how it stands at its greatest moment, and what it does before and after that.
 * A bearing of 0 is east, 180 west and -90 towards the viewer.
 */
export type Wave = Readonly<{
  /** Its outermost strand, which lies in the light, and its innermost one. */
  outer: Spots;
  inner: Spots;
  life: Life;
  /** The bearing in which it rolls, how far in degrees, and how wide. */
  rolls: number;
  over: number;
  radius: number;
  /** How much farther its outer strands go than the inner ones. */
  beak: number;
  bulge: number;
  /** How far apart its strands still are at the crest, as a share of what they were. A tongue runs out in a point. */
  gathered: number;
  /** How far up its outermost strands are lost in the water beside it, and its innermost ones, as a share of them. */
  merges: readonly [outermost: number, innermost: number];
  /** From which part of its strands it is foam (above 1 it has none), how many claws it has and how large they are. */
  foam: number;
  claws: number;
  claw: number;
  light: number;
  hue: number;
  /** How much its back lies in the light and its face in the dark, and how wide the hollow under its crest is. */
  ridge: number;
  hollow: number;
  /** How dark it is where it comes out of the sea. */
  sinks: number;
  /** How high the water swells on its way. */
  swells: number;
  /** How raggedly it comes out of the sea, as a share of its strands. */
  fades: number;
  /** How far its crest hangs back when it is born, and is thrown forward when it breaks. */
  gathers: number;
  thrown: number;
  /** How many drops it throws. */
  drops: number;
  /** The ring round which its strands stand if it belongs to a crown, and are not side by side in a row. */
  crown?: CrownRing;
  /** Whether it is the wall of its crown. There each strand rolls its own way outwards, and `rolls` is beside that. */
  wall: boolean;
  /** How uneven its crest is. */
  ragged: number;
  /** Whether it is before the Kun, and its place among the others: a higher one covers a lower one. */
  near: boolean;
  order: number;
  seed: number;
}>;
/**
 * The ring of a crown. The foot of its waves runs outwards while they rise: from `begins`, a share of the way from its
 * middle. That may be elsewhere at first, for the great crown is born round the Kun and opens towards the far side.
 */
export type CrownRing = Readonly<{ middle: Place; begins: number; cradled?: Place }>;

/** What a wave is unless its design says otherwise. */
export const PLAIN = {
  over: 155, radius: 46, beak: 0.5, bulge: 30, gathered: 1, merges: [0, 0], foam: 0.74, claws: 9, claw: 58,
  light: 0, hue: 0.25, ridge: 1, hollow: 1, sinks: 0, swells: 0, fades: 0.16, gathers: 40, thrown: 160, drops: 5,
  wall: false, ragged: 1, near: false,
} as const satisfies Partial<Wave>;
/** Water that only flows along: it has no crest. */
export const FLAT = { over: 0, radius: 10, foam: 2, claws: 0, drops: 0, bulge: 0 } as const satisfies Partial<Wave>;

/** What has to be said of every wave besides its strands, and what may be. */
export type Told<Must extends keyof Wave = never> = (
  Partial<Omit<Wave, 'outer' | 'inner'>> & Pick<Wave, 'order' | 'seed' | Must>);
/** A wave as it is traced: four spots of both strands as they are seen, and how far north its crest stands. */
export type Traced = Readonly<{ outer: readonly Seen[]; inner: readonly Seen[]; north: number }>;
/** A strand that is seen to go through these spots. Its foot is on the sea, and it leans to where the crest stands. */
const traced = (spots: readonly Seen[], crest: number): Spots => spots.map(([east, up], index) => {
  const north = mix(spots[0][1] / TILT, crest, smoothstep(0, 1, index / 3));
  return [east, north, Math.max(0, (up - TILT * north) / RISE)];
});
export const wave = ({ outer, inner, north, ...told }: Traced & Told<'life' | 'rolls'>): Wave => ({
  ...PLAIN, ...told, outer: traced(outer, north), inner: traced(inner, north),
});

/**
 * How far something has come that gathers way and comes to rest again. So nothing goes farther between two pictures of
 * a film than the map can follow.
 */
export const surge = (share: number) => 1 - (1 - share ** 1.35) ** 2.1;
/** How far a part of a strand has risen, and how far it has fallen. The crest, at 1, comes last and goes first. */
const risen = ({ life: [comes, stands] }: Wave, time: number, part: number) => (
  surge(clamp(((time - comes) / (stands - comes)) * 1.08 - 0.08 * part)));
const fallen = ({ life: [, , falls, gone] }: Wave, time: number, part: number) => {
  const share = clamp(Math.max(0, (time - falls) / (gone - falls)) * 1.14 - 0.14 * (1 - part));
  return share * share * (1.6 - 0.6 * share);
};
/** Where the middle of a ring is that has come so far. */
export const middleOf = ({ middle, cradled = middle }: CrownRing, ran: number) => between(cradled, middle, ran);

/** Where the spots of a strand of a wave are at a moment. */
export function posed(own: Wave, spots: Spots, time: number): Spots {
  const { outer, inner, crown, wall, life, seed } = own;
  const [ran, stood] = [risen(own, time, 0), clamp(time - life[1], 0, 3)];
  const [sways, swings] = [Math.sin(1.9 * time + seed * 1.7), Math.sin(1.3 * time + seed * 2.9)];
  const middles = outer.map((spot, index) => between(spot, inner[index], 0.5));

  // A wave that stands alone is born whole and small, and grows in all directions: from between its foot and its crest.
  const cradle = below(between(middles[0], middles[3], 0.6));
  const grown = own.over < 1 ? 1 : mix(0.10, 1, risen(own, time, 0.5));
  const placeOf = (at: Place, up: number) => {
    if (!crown) return between(cradle, at, grown);
    // In a crown the foot runs outwards, and goes on a little while it stands and falls.
    const foot = below(spots[0]);
    const runs = mix(crown.begins, 1, ran) + (1 - crown.begins) * (0.03 * stood + 0.16 * fallen(own, time, 0));
    const now = plus(middleOf(crown, ran), times(minus(foot, crown.middle), runs));
    return plus(now, times(minus(at, foot), mix(0.24, 1, up)));
  };
  return spots.map((whole, index): Spot => {
    const part = index / 3;
    const [up, down] = [risen(own, time, part), fallen(own, time, part)];
    const at = crown && !wall ? between(middles[index], whole, mix(1, mix(0.22, 1, ran), part)) : whole;
    const ahead = part * part * (own.thrown * down + 26 * stood + 9 * swings) - (1 - up) * own.gathers * part;
    const way = crown && wall ? wayFrom(crown.middle, below(at)) : wayOf(own.rolls);
    return [...plus(placeOf(below(at), up), times(way, ahead)), at[2] * up * (1 - down) * (1 + 0.022 * sways * part)];
  });
}

/**
 * A strand as the shaders are told of it. In a crown its bearings are told as they are nearest to that of the foot of
 * its wave, for none may go the long way round.
 */
function strandOf(spots: Spots, ring?: Readonly<{ middle: Place; foot: Place }>): Strand {
  if (!ring) return spots.map((spot) => [...spot, 0]);
  const bearingOf = (place: Place) => Math.atan2(place[1] - ring.middle[1], place[0] - ring.middle[0]);
  return spots.map((spot) => {
    const own = bearingOf(below(spot));
    return [...spot, own + TURN * Math.round((bearingOf(ring.foot) - own) / TURN)];
  });
}

/** A wave at a moment, and behind it the dark hollow under its crest. */
export function fansOf(own: Wave, time: number): readonly Fan[] {
  const { outer, inner, crown, wall, foam, over, radius, life: [comes, stands, falls, gone] } = own;
  const age = time - comes;
  const [rise, fall] = [age / (stands - comes), Math.max(0, (time - falls) / (gone - falls))];
  const [up, down, stood] = [risen(own, time, 0.8), fallen(own, time, 1), clamp(time - stands, 0, 3)];
  const crested = over >= 1;
  const middle: Place = crown ? middleOf(crown, risen(own, time, 0)) : [0, 0];
  // Bearings are as they are when it is open.
  const ring = crown && { middle, foot: plus(minus(middle, crown.middle), below(between(outer[0], inner[0], 0.5))) };
  const strandAt = (spots: Spots) => strandOf(posed(own, spots, time), ring);

  // It comes crest first and draws its strands out behind it, and when it goes they thin out in the same way.
  const comesOut = crested ? 0.7 * (1 - smoothstep(0, 0.5, rise)) : 2.2 * (1 - smoothstep(0, 1, rise));
  const fades = mix(own.fades, crested ? 1.1 : 2.4, smoothstep(0.62, 1, fall)) + comesOut;
  const whole: Fan = {
    outer: strandAt(outer), inner: strandAt(inner),
    rolls: degrees(own.rolls), over: degrees(over * mix(0.62, 1, up) * (1 + 0.05 * stood + 0.22 * down)),
    // It rolls tighter towards its end.
    radius: radius * mix(0.24, 1, up) * (1 - 0.45 * down), tightens: 0.68,
    bulge: own.bulge * up, ragged: own.ragged, beak: own.beak, swells: own.swells,
    // Its water runs fast at first.
    flow: 250 * age + (620 * (1 - Math.exp(-2.2 * age))) / 2.2, seed: own.seed,
    // It comes softly, for as long as it is but a scrap, and water that only flows along goes in the same way.
    solid: crested ? smoothstep(0.03, 0.17, rise) : smoothstep(0, 0.5, rise) * (1 - smoothstep(0.6, 1, fall)),
    light: own.light,
    foam: foam > 1 ? foam : foam + 0.10 * (1 - smoothstep(0, 0.7, rise)) - 0.34 * down,
    heads: foam > 1 ? 0 : 0.6 * smoothstep(0.05, 0.85, rise) * (1 - 0.6 * down),
    claw: own.claw * mix(0.25, 1, smoothstep(0, 0.75, rise)) * (1 - 0.6 * down) * (1 - smoothstep(0.52, 0.86, fall)),
    claws: own.claws,
    ring: middle, stands: !crown ? 'alone' : wall ? 'as wall' : 'round', frays: over < 90 && !wall,
    merges: own.merges, gathered: own.gathered, sinks: own.sinks,
    lit: clamp(88 / Math.max(1, Math.hypot(...minus(outer[2], inner[2]))), 0.07, 0.30),
    // First its body goes, then stroke after stroke of it.
    body: crested ? 1 - smoothstep(0.42, 0.74, fall) : 1, strokes: crested ? 1 - smoothstep(0.55, 1, fall) : 1,
    hue: own.hue, ridge: own.ridge, fades, order: own.near ? 1000 + own.order : own.order,
  };
  if (over <= 90 || wall) return [whole];

  const inHollow = inner.map((spot, index) => {
    const [ahead, deeper] = [[0.1, 0.7, 1.7, 1.7][index] * own.hollow, [0.2, 0.7, 0.8, -0.7][index]];
    return plus(spot, [...times(wayOf(own.rolls), ahead * radius), -deeper * radius]);
  });
  const hollow: Fan = {
    ...whole, outer: strandAt(outer.map((spot, index) => between(spot, inner[index], 0.5))), inner: strandAt(inHollow),
    over: degrees(26), tightens: 0, bulge: 0, ragged: 1, beak: 0.3, swells: 0,
    seed: own.seed + 500, solid: 1, light: own.light - 0.105, foam: 2, heads: 0, claws: 0,
    merges: [0, 0], gathered: 1, lit: 0.2, ridge: 0, fades: fades * 1.6, order: whole.order - 0.5,
  };
  return [hollow, whole];
}
