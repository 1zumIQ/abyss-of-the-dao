import { mix, TURN } from '@daoyuan/world-map/ui/tooling';
import { diceOf } from './dice';
import type { Drop } from './forms';
import { below, between, minus, plus, smoothstep, times, wayFrom, wayOf, type Place, type Spot } from './numbers';
import { posed, type Wave } from './wave';

/** A drop: where and when it leaves the water, how it flies, how large it is, and whether that is before the Kun. */
type Splash = Readonly<{ from: Spot; at: number; flies: Spot; radius: number; near: boolean }>;
/** So much faster it falls in every second. */
const FALLS = 760;

/** A drop at a moment, if it is on its way and not yet back in the sea. It swells up at first, and shrinks later. */
export function dropAt({ from, at, flies, radius }: Splash, time: number): Drop | undefined {
  const age = time - at;
  const lasts = (flies[2] + Math.sqrt(flies[2] ** 2 + 2 * FALLS * Math.max(from[2], 1))) / FALLS;
  const here = plus(plus(from, times(flies, age)), [0, 0, (-FALLS / 2) * age * age]);
  if (age <= 0 || age >= lasts || here[2] <= -4) return undefined;
  // No two are bent alike.
  const luck = radius * 2.849;
  return {
    at: here, size: radius * smoothstep(0, 0.12, age) * (1 - 0.6 * smoothstep(0.55, 1, age / lasts)),
    way: plus(flies, [0, 0, -FALLS * age]), bent: 1.5 * (luck - Math.floor(luck) - 0.5),
  };
}

/** A strand of a wall, such a share of the way round its ring from the outermost to the innermost one. */
function strandIn({ outer, inner }: Wave, ring: Place, share: number): readonly Spot[] {
  const fromRing = (spot: Spot) => {
    const [east, north] = minus(below(spot), ring);
    return { bearing: Math.atan2(north, east), far: Math.hypot(east, north) };
  };
  const foot = fromRing(between(outer[0], inner[0], 0.5)).bearing;
  return outer.map((spot, index) => {
    const [one, other] = [fromRing(spot), fromRing(inner[index])];
    const turn = other.bearing - one.bearing;
    // Of the two ways round that which goes by the middle of its foot.
    const off = one.bearing + turn / 2 - foot;
    const isLong = Math.abs(off - TURN * Math.round(off / TURN)) > TURN / 4;
    const bearing = one.bearing + (isLong ? turn - Math.sign(turn) * TURN : turn) * share;
    const far = mix(one.far, other.far, share);
    return [ring[0] + Math.cos(bearing) * far, ring[1] + Math.sin(bearing) * far, mix(spot[2], inner[index][2], share)];
  });
}

/** The drops that come off the crest of a wave while it rolls over. */
export function splashesOf(wave: Wave): readonly Splash[] {
  const { life, over, drops, crown, wall, radius, near } = wave;
  if (over <= 90) return [];
  const dice = diceOf(wave.seed + 3);
  return Array.from({ length: drops }, () => {
    const at = mix(mix(life[0], life[1], 0.55), mix(life[2], life[3], 0.35), dice.next());
    const strand = crown && wall ? strandIn(wave, crown.middle, dice.next()) : wave.outer;
    const [crest, before] = [posed(wave, strand, at)[3], posed(wave, strand, at - 0.05)[3]];
    const way = crown && wall ? wayFrom(crown.middle, below(crest)) : wayOf(wave.rolls);
    const leaves = plus(crest, [...times(way, radius * dice.between(0.9, 2)), 0]);
    const from = plus(leaves, [0, dice.between(-30, 30), dice.between(-10, 46)]);
    // It takes on some of the speed of the crest, and is thrown forward.
    const carried = plus(times(minus(crest, before), 0.55 / 0.05), [...times(way, dice.between(30, 260)), 0]);
    const flies = plus(carried, [dice.between(-60, 60), dice.between(-80, 80), dice.between(60, 400)]);
    return { from, at, flies, radius: mix(2.4, 10.5, dice.next() ** 3), near };
  });
}
