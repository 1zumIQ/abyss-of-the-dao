import { clamp, mix } from '@daoyuan/world-map/ui/tooling';
import type { Pool } from './forms';
import { between, smoothstep, type Place } from './numbers';
import { surge, type Life } from './sheet';

/** When something comes, is at its greatest and is gone, in seconds after the press. */
export type Span = readonly [comes: number, greatest: number, gone: number];
type Reach = readonly [first: number, last: number];
/** The sea where it is stirred, round a spot of it. */
export type Stirred = Readonly<{
  middle: Place;
  life: Life;
  /** How far it is stirred from there, at first and at last, or when its pit is open, how strong the dark water is there, and how high the small waves are that lie on all of it, in map units. */
  reach: Reach;
  strong: number;
  chops?: number;
  /**
   * The swells that run outwards. The highest stands `high`, and so far `from` the middle or from the edge of the pit, and from the moment at which it `leaves` it runs so `fast`, in map units a second. There are others before it and
   * behind it as far as is told, so far `apart` from each other. None is nearer to the middle than `calm`.
   */
  swells?: Readonly<{ life: Life; from: number; leaves: number; fast: number; high: number; apart: number; ahead: number; behind: number; calm?: number }>;
  /** Where it swells up over the middle, how high, and half as wide as that is. */
  mound?: Readonly<{ life: Life; high: number; wide: number }>;
  /** The foam that washes over it from where great waves come down: how far from the middle that is, and how near to it the foam comes in the end. It runs out from there as well, so many map units in the first second. And how much there is of it, of 1. */
  foam?: Readonly<{ life: Span; from: number; to: number; runs?: number; much?: number }>;
  /**
   * The pit within a crown, all but black where it is deepest: when it opens, is widest, begins to close and is closed, how far it reaches, how far the sea sinks in it and where most, how fast the water runs down into it, how high the
   * wave is that comes in over it, and from which place it opens and round which it closes, if that is not the middle. The foam comes in behind its edge.
   */
  pit?: Readonly<{ life: Life; reach: Reach; sinks: number; deepest: Place; runs: number; lip: number; opens?: Place; closes?: Place }>;
}>;

/** By so much of its way the stirred sea draws back while a pit closes. */
const CALMS = 0.42;
/** How strong something is: from nothing to all of it, and back. */
const swell = ([comes, stands, falls, gone]: Life, time: number) => smoothstep(comes, stands, time) * (1 - smoothstep(falls, gone, time));
/** What gathers way within a third of a second and then goes on evenly, one unit a second. */
const underway = (seconds: number) => Math.max(0, seconds) ** 2 / (Math.max(0, seconds) + 0.35);

/** How the sea is stirred at a moment. Its film shows so many pictures in a second. */
export function poolAt({ middle, life, reach, strong, chops = 0, swells, mound, foam, pit }: Stirred, time: number, pace: number, seed: number): Pool {
  const [comes, , , gone] = life;
  const opened = (then: number) => (pit ? mix(...pit.reach, surge((then - pit.life[0]) / (pit.life[1] - pit.life[0]))) : 0);
  const closed = (then: number) => (pit ? clamp((then - pit.life[2]) / (pit.life[3] - pit.life[2])) : 0);
  /** How far the pit reaches, or how near to the middle the foam has come. */
  const holeBy = (then: number) => {
    if (pit) return opened(then) * (1 - surge(closed(then)));
    return foam ? mix(foam.from, foam.to, surge((then - foam.life[0]) / (foam.life[1] - foam.life[0]))) : 0;
  };
  const ranBy = (then: number) => (swells ? opened(then) + swells.from + swells.fast * underway(then - swells.leaves) : 0);
  const spreadBy = (then: number) => 1 + 0.32 * Math.max(0, then - (foam?.life[0] ?? then)) ** 0.8;
  // What opens with a pit has its middle where that has it.
  const middleBy = (then: number): Place => (pit ? between(pit.opens ?? middle, middle, opened(then) / pit.reach[1]) : middle);
  const aboutBy = (then: number): Place => between(middleBy(then), pit?.closes ?? middle, smoothstep(0, 1, closed(then)));
  const [before, after] = [time - 0.5 / pace, time + 0.5 / pace];
  const [was, about, soon, hole] = [aboutBy(before), aboutBy(time), aboutBy(after), holeBy(time)];
  // While a pit closes the sea comes to rest again far round it, and only the crests of its swells run on there.
  const reached = pit ? (opened(time) / pit.reach[1]) * (1 - CALMS * smoothstep(0, 1, closed(time))) : 1 - (1 - clamp((time - comes) / (gone - comes))) ** 2;
  const goesBy = (one: Place, other: Place): Place => [other[0] - one[0], other[1] - one[1]];
  const narrows = pit ? clamp(hole / pit.reach[1]) : 0;
  return {
    middle: middleBy(time), moves: goesBy(middleBy(before), middleBy(after)), reach: mix(...reach, reached), strong: strong * swell(life, time),
    ran: ranBy(time), high: swells ? swells.high * swell(swells.life, time) : 0, apart: swells?.apart ?? 1, calm: swells?.calm ?? 0,
    ahead: swells?.ahead ?? 1, behind: swells?.behind ?? 1, chops, goes: ranBy(after) - ranBy(before),
    foam: foam ? (foam.much ?? 1) * smoothstep(foam.life[0], mix(foam.life[0], foam.life[1], 0.6), time) * (1 - clamp((time - foam.life[1]) / (foam.life[2] - foam.life[1]))) ** 2.2 : 0, spread: spreadBy(time),
    strewn: foam ? foam.from + (foam.runs ?? 230) * Math.max(0, time - foam.life[0]) ** 0.7 : 0, room: foam && foam.from > 0 ? 240 : 0,
    hole, deep: pit ? smoothstep(pit.life[0], mix(pit.life[0], pit.life[1], 0.2), time) * (1 - smoothstep(0.8, 1, closed(time))) : 0,
    sinks: (pit?.sinks ?? 0) * narrows ** 0.8, lip: pit ? pit.lip * swell([pit.life[2] - 0.15, mix(pit.life[2], pit.life[3], 0.45), mix(pit.life[2], pit.life[3], 0.8), pit.life[3]], time) : 0,
    about, deepest: between(about, pit?.deepest ?? about, narrows), drifts: goesBy(was, soon), nears: holeBy(before) - holeBy(after), opens: Math.log(spreadBy(after) / spreadBy(before)),
    loose: (pit ? 60 * smoothstep(0, 0.2, closed(time)) : 60) * clamp(hole / 170), mound: mound ? mound.high * swell(mound.life, time) : 0, wide: mound?.wide ?? 1,
    slid: (pit?.runs ?? 0) * (time - comes), slides: (pit?.runs ?? 0) / pace, seed,
  };
}
