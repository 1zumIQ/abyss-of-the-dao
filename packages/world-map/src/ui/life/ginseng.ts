import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { GINSENG } from '../art/ginseng';
import { overlap } from '../art/ground';
import { depthIn } from '../art/sites';
import { arch, clamp, mix, smooth } from '../math';
import type { Press } from './interaction';

/** Which of its answers the spirit has ready: a berry, a bump, an iron pot, and a charm on that. Then it starts over. */
export type Turn = 0 | 1 | 2 | 3;
/** One time that the stone was up, in seconds of the course: when it broke loose, and when it was let go of or, if `gently`, set down. */
export type Lift = Readonly<{ turn: Turn; at: number; let?: number; gently?: boolean }>;

/** How high the belly of the stone hangs over the hollow while somebody holds it, in map units, and how fast it falls. */
const [HELD, WEIGHT] = [8.3, 230];
/** The moment in which wet soil still holds on to it, and the seconds until it is up. */
const [STUCK, RISES] = [.09, .74];
/** Before it falls it slips through the fingers: for so many seconds, by so much, and that fast in the end. */
const [SLIPS, SAGS] = [.17, .34];
const PACE = 2 * SAGS / SLIPS;
/** What stops the stone before the ground does: a head with a bump, and the bottom of the pot. */
const ON_BUMP = 2.3;
export const ON_POT = 4.62;
/** How high its middle is while a head carries it, tipped over to the back: with bent knees, and with straight ones. And how long either lasts. */
const [CROUCHED, UPRIGHT] = [2.45, 2.86];
const [CARRIES, BALANCES] = [1.62, 1.25];
/** Where in the crown over the shore the stone comes down again, and how long it needs from there. */
export const CANOPY: Point = [-6.2, 15];
const TUMBLES = .95;
/** For how long the charm holds the stone before it throws it. */
export const BURSTS = .07;
/**
 * A breeze from the left, in gusts, for the reeds on the shore and the leaves under the stone: how hard it blows on the whole, how much later it gets to every map unit farther to the right, and its waves, each by how
 * high and how fast it is, where it begins, and how much of the way to the right is added to that.
 */
export const BREEZE = { rest: .42, late: .05, waves: [[.34, .83, 0, 0], [.2, 1.9, 1.3, 0], [.1, 4.1, 0, 1]] } as const;
const fallen = (t: number) => t < SLIPS ? SAGS * (Math.max(0, t) / SLIPS) ** 2 : SAGS + PACE * (t - SLIPS) + WEIGHT / 2 * (t - SLIPS) ** 2;
/** The seconds after which it has fallen so far. */
const fallsFor = (far: number) => far < SAGS ? SLIPS * Math.sqrt(Math.max(0, far) / SAGS) : SLIPS + (Math.sqrt(PACE ** 2 + 2 * WEIGHT * (far - SAGS)) - PACE) / WEIGHT;
/** The same without a hand that it has to slip out of. */
const dropsFor = (far: number) => Math.sqrt(2 * far / WEIGHT);

/** When what follows a drop happens, in seconds after it: `hits` whatever stood in the way, `lands` on the ground, and the silence is over once it is not `quiet` any more. */
export type Drop = Readonly<{
  from: number; lands: number; quiet: number; hits?: number;
  /** The pot begins to slide. */
  slips?: number;
  /** The head that carries the stone gives in. */
  gives?: number;
  /** The stone comes back into the picture, and on its way down strikes the pot off a head. */
  back?: number; knocks?: number;
  /** When it strikes the ground, and how hard, from 0 to 1. */
  thuds: readonly (readonly [at: number, hard: number])[];
}>;

/** Seconds from the lift after which the spirit has come out, by its turns. Only then is anybody there who could stop the stone, and only then does a drop count. */
const OUT = [.95, 1.6, 1.2, 1.2] as const;

/** Nobody has to wait for the joke: whoever has come out has its answer ready, at the last moment if need be. */
export function dropOf({ turn, at, let: dropped = at, gently }: Lift): Drop {
  const from = heldAt(dropped - at).at[1];
  if (gently) return { from, lands: 1.25, quiet: 1.5, thuds: [[1.25, .1]] };
  const reach = (high: number) => fallsFor(from - high);
  const isOut = dropped - at >= OUT[turn];
  if (turn === 1 && isOut) {
    const hits = reach(ON_BUMP);
    const gives = hits + CARRIES;
    const lands = gives + dropsFor(CROUCHED);
    return { from, hits, gives, lands, quiet: lands + .95, thuds: [[lands, .75]] };
  }
  if (turn === 2 && isOut) {
    const hits = reach(ON_POT);
    const slips = hits + 1.72;
    const gives = slips + BALANCES;
    const lands = gives + dropsFor(UPRIGHT);
    return { from, hits, slips, gives, lands, quiet: lands + 1.5, thuds: [[lands, .9]] };
  }
  if (turn === 3 && isOut) {
    const hits = reach(ON_POT);
    const back = hits + 2.75;
    const lands = back + TUMBLES;
    return { from, hits, back, knocks: back + TUMBLES * .87, lands, quiet: lands + 1.6, thuds: [[lands, 1.1]] };
  }
  const lands = reach(0);
  return { from, lands, quiet: lands + 1, thuds: [[lands, clamp(from / HELD, .1)]] };
}

/**
 * The stone: where its belly is from the middle of the hollow, in the picture, how far it leans to the right, and whether somebody holds it up. While it flies `view` says
 * which one of its turn shows. On a head it is `tipped` over to the back, from 0 to 1, and then `at` is where its middle is.
 */
export type Slab = Readonly<{ at: Point; lean: number; held?: boolean; view?: number; tipped?: number }>;
const LIES: Slab = { at: [0, 0], lean: 0 };
/** How many views there are of its turn. */
const VIEWS = 15;
/** How high the underside of the stone is over a spot of the ground, by how far that lies before the hollow. Tipped over it is higher in front. */
export const roomUnder = (slab: Slab | undefined, before: number) => slab ? slab.at[1] + (slab.tipped ?? 0) * (.89 * before - .6) : Infinity;
/** It dies away in so many seconds after a blow. */
const shaken = (age: number, fast: number, calm: number) => age < 0 ? 0 : Math.exp(-calm * age) * Math.cos(fast * age);

/** The stone in a hand, so many seconds after the lift. It is heavy, so it sways a little and never hangs quite still. */
function heldAt(up: number): Slab {
  if (up < STUCK) return { at: [0, .025 * Math.abs(Math.sin(up * 95))], lean: 0 };
  const u = clamp((up - STUCK) / RISES);
  const high = HELD * (1 - (1 - u) ** 3) + u * (.26 * arch(clamp((up - STUCK - RISES * .55) / .5)) + .11 * Math.sin(up * 1.7));
  return { at: [.17 * u * Math.sin(up * .93), high], lean: u * (.05 * Math.sin(up * 1.21 + .5) + .018 * Math.sin(up * 2.9)), held: true };
}

function fallenAt({ turn, gently, at, let: dropped = at }: Lift, drop: Drop, t: number): Slab | undefined {
  const { from, hits = Infinity, slips = Infinity, gives = Infinity, back = Infinity, lands } = drop;
  const hung = heldAt(dropped - at);
  if (gently) {
    const down = smooth(t / lands);
    return t < lands ? { at: [hung.at[0] * (1 - down), from * (1 - down)], lean: hung.lean * (1 - down) + .02 * Math.sin(t * 5) * (1 - down) } : LIES;
  }
  if (t >= lands) {
    const age = t - lands;
    const hard = turn === 1 && drop.hits !== undefined ? .7 : 1;
    return age > .8 ? LIES : { at: [0, .12 * hard * Math.abs(shaken(age, 26, 13)) * clamp(age * 40)], lean: .035 * hard * shaken(age, 34, 9) };
  }
  if (t < hits) {
    // One edge slips first, and in its fall it comes level again.
    const calm = 1 - smooth(t / .2);
    return { at: [hung.at[0] * calm, from - fallen(t)], lean: hung.lean * calm - .075 * arch(clamp(t / .32)) };
  }
  if (t >= gives) return { at: [0, (turn === 1 ? CROUCHED : UPRIGHT) - WEIGHT / 2 * (t - gives) ** 2], lean: 0, tipped: 1 - smooth((t - gives) / .1) };
  const age = t - hits;
  if (turn === 1) {
    // It comes down on the bump, tips over to the back and is carried, by knees that get weaker and weaker.
    const tipped = smooth(age / .12);
    if (age < .05) return { at: [0, ON_BUMP - 5 * age], lean: 0, tipped };
    const weary = .02 + .05 * smooth((age - .5) / (CARRIES - .5));
    const pushed = CROUCHED - .5 * shaken(age - .05, 11, 6.5);
    return { at: [.03 * Math.sin(age * 41), pushed - .12 * smooth((age - .8) / .7) + .03 * Math.sin(age * 57)], lean: (.11 * shaken(age, 12, 3.4) + weary * Math.sin(age * 23)) * tipped, tipped };
  }
  if (turn === 2) {
    if (t < slips) return { at: [0, ON_POT - .4 * shaken(age, 34, 9)], lean: .08 * Math.exp(-2.4 * age) * Math.sin(13 * age) };
    // The pot goes from under it, with one edge first, and it comes to lie on the head below.
    const gone = t - slips;
    const tips = smooth(gone / .4);
    const tipped = smooth((gone - .37) / .15);
    if (gone < .43) return { at: [-.12 * tips, ON_POT - .1 * tips], lean: -.13 * tips, tipped };
    const falls = clamp((gone - .43) / .09);
    const settles = gone - .52;
    return {
      at: [-.12 * (1 - falls), mix(ON_POT + .1, UPRIGHT, falls ** 2) - (settles < 0 ? 0 : .3 * Math.exp(-9 * settles) * Math.sin(30 * settles))],
      lean: -.13 * (1 - falls) + (settles < 0 ? 0 : (.04 + .1 * Math.exp(-4 * settles)) * Math.sin(settles * 14)), tipped,
    };
  }
  const spin = (turns: number) => Math.floor(((turns % 1) + 1) % 1 * VIEWS);
  // For a moment the charm holds it, trembling, and then it is thrown.
  if (age < BURSTS) return { at: [0, ON_POT - .1 * arch(age / BURSTS) + .03 * Math.sin(age * 210)], lean: .03 * Math.sin(age * 160) };
  const thrown = age - BURSTS;
  if (t < back - .5) return thrown < .5 ? { at: [.5 * thrown, ON_POT + 135 * thrown], lean: 0, view: spin(thrown * 2.4) } : undefined;
  const [x, y] = CANOPY;
  if (t < back) return { at: [x - 20 * (back - t), y + 92 * (back - t)], lean: 0, view: spin((t - back) * 4) };
  const flown = (t - back) / TUMBLES;
  const rises = 12;
  const spot: Point = [x * (1 - flown), y * (1 - flown ** 2) + rises * TUMBLES * flown * (1 - flown)];
  // At the end of its last turn it still stands tipped, and lies down as it lands.
  const lies = clamp((flown - .95) / .05);
  return lies ? { at: spot, lean: 0, tipped: 1 - lies } : { at: spot, lean: 0, view: spin(flown * 1.95 / .95) };
}

/** Where the stone is so many seconds into the course, or nothing while it is out of the picture. */
export function slabAt(lift: Lift | undefined, since: number): Slab | undefined {
  if (!lift) return LIES;
  if (lift.let === undefined || since < lift.let) return heldAt(since - lift.at);
  return fallenAt(lift, dropOf(lift), since - lift.let);
}

/** Seconds from the end of the silence after which nothing moves any more. */
const SETTLES = 5.6;
/** A stone that has hardly moved goes back as if nobody had touched it. */
const HARDLY = .12;
/** CSS pixels to a map unit from which the stone answers. By then all of it can be seen, and a little farther out what has begun still goes on. */
export const ANSWERS_FROM = GINSENG.meantFrom / (GINSENG.bounds[2] - GINSENG.bounds[0]);
const stoneIn = (ground: Extent, scale: number) => scale > .96 * ANSWERS_FROM && overlap(ground, GINSENG.bounds);
/** How hard the shore trembles after a thud. */
const trembles = (age: number, hard: number) => age < 0 || age > .4 ? 0 : .42 * hard * Math.exp(-11 * age);

/** Whoever holds the stone decides when it drops. What it lands on is remembered for as long as this map is open. */
export function createStone() {
  let turn: Turn = 0;
  let lifts: readonly Lift[] = [];
  /** Whether a hand holds it. Otherwise a tap has left it up there. */
  let held = false;
  const last = () => lifts.at(-1);
  const isUp = (lift = last()) => lift !== undefined && lift.let === undefined;
  function drop(now: number, gently: boolean) {
    const lift = last();
    if (!lift || !isUp(lift)) return;
    held = false;
    const up = now - lift.at;
    if (up < HARDLY) {
      lifts = lifts.slice(0, -1);
      return;
    }
    if (!gently && up >= OUT[lift.turn]) turn = (lift.turn + 1) % 4 as Turn;
    lifts = [...lifts.slice(0, -1), { ...lift, let: now, gently }];
  }
  return {
    taps: true, holds: .35,
    /** What waits under the stone, and when it was up since the scene woke: the last time and the one before that. */
    story: () => ({ turn, lifts }),
    /** At rest one takes hold of the stone or of the leaves under it, and later of all that stands below it as well. */
    part: (spot: Point, _scale: number, room: number) => depthIn(isUp() ? GINSENG.under : GINSENG.flat, spot) > -room ? 0 : -1,
    press({ since = 0, held: hand = false }: Pick<Press, 'since' | 'held'>) {
      const lift = last();
      if (isUp(lift)) {
        // A hand that takes hold of a stone which a tap has left up there only has it from then on.
        if (hand) held = true;
        else drop(since, false);
      } else if (!lift || since - lift.let! >= dropOf(lift).lands + .3) {
        held = hand;
        lifts = [...lifts.slice(-1), { turn, at: since }];
      }
      return true;
    },
    loosen(lifted: boolean, since = 0) { if (held) drop(since, !lifted); },
    course: {
      /** A stone that is up never comes down by itself. */
      lasts() {
        const lift = last();
        return lift ? isUp(lift) ? Infinity : lift.let! + dropOf(lift).quiet + SETTLES : 0;
      },
      quake(since: number) {
        const lift = last();
        if (lift?.let === undefined) return 0;
        const { hits = Infinity, thuds } = dropOf(lift);
        // Iron passes a blow on to the ground, and so does a charm.
        const blows = lift.turn < 2 ? thuds : [[hits, .5] as const, ...thuds];
        return blows.reduce((sum, [at, hard]) => sum + trembles(since - lift.let! - at, hard), 0);
      },
      visible: stoneIn,
      /** A stone that hardly moved wakes nobody. */
      discovered: () => lifts.length > 0,
      end() { [lifts, held] = [[], false]; },
    },
  };
}
export type Story = ReturnType<ReturnType<typeof createStone>['story']>;
