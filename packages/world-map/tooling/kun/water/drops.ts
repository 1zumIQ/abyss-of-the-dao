import { mix, RISE, TILT } from '@daoyuan/world-map/ui/tooling';
import { diceOf } from './dice';
import type { DropForm, Knot } from './forms';
import type { Seen } from './numbers';
import { posed, seenAt, spotOn, type Sheet } from './sheet';
import { SIZES } from './sizes';

type Range = readonly [least: number, most: number];
/** What a sheet throws off its crest while that rolls over: how many drops, how fast they fly off in map units a second, how large the largest is, and on which strands they leave, from 0 for the first to 1. */
export type Spray = Readonly<{ off: Sheet; many: number; fast: Range; large?: number; along?: Range; seed: number }>;
/** A drop: where it leaves the water and when, how it flies in the picture, half as wide as it is, how much of its way it shows, in seconds, and how light it is. */
export type Drop = Readonly<{ from: Seen; north: number; at: number; flies: Seen; half: number; trails: number; tone: number; near: boolean; seed: number }>;
/** So fast it falls after a second. */
const FALLS = 640;

/** The drops of a spray. Few are large, and most are no more than a fleck of paint. */
export function dropsOff({ off, many, fast, large = 9, along = [0, 1], seed }: Spray): readonly Drop[] {
  const dice = diceOf(seed);
  const [comes, stands, falls, gone] = off.life;
  return Array.from({ length: many }, (_, index) => {
    const at = mix(mix(comes, stands, 0.5), mix(falls, gone, 0.3), dice.next());
    const [a, v] = [mix(...along, dice.next()), dice.between(0.72, 0.97)];
    const [here, earlier, below] = [spotOn(posed(off, at), a, v), spotOn(posed(off, at - 0.05), a, v), spotOn(posed(off, at), a, v - 0.08)];
    const [east, up] = [here[0] - below[0], seenAt(here) - seenAt(below)];
    const [speed, turn] = [dice.between(...fast) / Math.max(1, Math.hypot(east, up)), dice.between(-0.7, 0.7)];
    const [c, s] = [Math.cos(turn) * speed, Math.sin(turn) * speed];
    const size = dice.next() ** 4;
    return {
      from: [here[0] + dice.between(-14, 14), seenAt(here) + dice.between(-14, 14)], north: here[1], at,
      // It takes on half the speed of the crest, and flies on along its strand.
      flies: [(here[0] - earlier[0]) / 0.1 + east * c - up * s, (seenAt(here) - seenAt(earlier)) / 0.1 + east * s + up * c + dice.between(20, 160)],
      half: mix(1.1, large, size), trails: mix(0.035, 0.085, dice.next()) * mix(0.8, 1.3, size), tone: dice.between(0.62, 0.8), near: off.near, seed: seed + index,
    };
  });
}

/** A drop at a moment, if it is on its way and not yet back in the sea. */
export function dropAt({ from, north, at, flies, half, trails, tone, seed }: Drop, time: number): DropForm | undefined {
  const age = time - at;
  // Nobody sees it come down on the open sea: it is spent on its way.
  const lasts = 0.75 + 0.5 * ((seed * 0.618) % 1);
  const [head, seen] = [from[0] + flies[0] * age, from[1] + flies[1] * age - 0.5 * FALLS * age * age];
  if (age <= 0.01 || age > lasts || (seen - TILT * north) / RISE < -2) return undefined;
  const way = [flies[0], flies[1] - FALLS * age];
  const fast = Math.max(Math.hypot(...way), 1);
  const wide = half * Math.min(1, age / 0.1) * (1 - Math.max(0, (age / lasts - 0.6) / 0.4) ** 1.5);
  // It has a round head, and behind that a tail along the way on which it has come, longer the faster it is.
  const long = Math.max(fast * trails, 3.4 * wide);
  const cap = Math.min(0.5, wide / long);
  const spine = Array.from({ length: SIZES.SPINE }, (_, index): Knot => {
    // Its knots are closer together where it is round.
    const q = 1 - (1 - index / (SIZES.SPINE - 1)) ** 1.6;
    const back = (1 - q) * long;
    // It fell more slowly there.
    const bent = Math.min(0.5 * FALLS * (back / fast) ** 2, 0.3 * back);
    const share = q > 1 - cap ? Math.sqrt(Math.max(0, 1 - ((q - 1 + cap) / cap) ** 2)) : Math.sin((Math.PI / 2) * (q / (1 - cap))) ** 1.7;
    return [head - (way[0] / fast) * back, north, (seen - (way[1] / fast) * back - bent - TILT * north) / RISE, wide * share];
  });
  return { spine, tone, seed };
}
