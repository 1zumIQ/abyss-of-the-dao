import { LIVING } from './atmosphere';
import { chance, type Hue, type Point, type Storm } from './living';

/** Share of its moments a storm lets pass without a strike, which now and then makes a long pause. */
const PAUSE = 0.24;
/** Seconds after which a strike has died away. */
const LIFE = 0.55;
/** The longest a volley of strikes lasts. */
const VOLLEY = 1.6;

export type Strike = Readonly<{ seed: number; age: number; storm: Storm }>;
/** The light of a strike: its middle and how far it falls, in 亿里. */
export type Flash = Readonly<{ at: Point; radius: number; brightness: number; hue: Hue }>;
/** One channel of a bolt: its points from the middle of the storm, how wide it is beside the main channel, and how much of the bolt has struck when it starts. */
export type Channel = Readonly<{ points: readonly Point[]; width: number; from: number }>;

/** The number a storm draws its luck from, the length of its beats in seconds, and how many of them have passed. */
function beatOf(storm: Storm, clock: number) {
  const seed = Math.round(storm.at[0] * 7919 + storm.at[1] * 104_729 + storm.radius);
  const beat = storm.every * (1 - PAUSE) * (0.9 + 0.2 * chance(seed, 1));
  return { seed, beat, now: clock / beat + chance(seed, 2) };
}

/**
 * The strikes of a storm that burn at a moment. Time is cut into the storm's own
 * uneven beats; each beat holds a volley of one to three strikes at a random moment,
 * or none. Where a storm stands sets both the length of its beat and what falls in it,
 * so no storm keeps step with another.
 */
export function strikesAt(storm: Storm, clock: number): Strike[] {
  const { seed, beat, now } = beatOf(storm, clock);
  const strikes: Strike[] = [];
  for (let index = Math.floor(now - VOLLEY / beat); index <= now; index += 1) {
    if (chance(seed, index, 3) < PAUSE) continue;
    const luck = chance(seed, index, 4);
    let age = (now - index - chance(seed, index, 5)) * beat;
    for (let shot = 0; shot < (luck < 0.6 ? 1 : luck < 0.88 ? 2 : 3); shot += 1) {
      if (shot > 0) age -= 0.1 + 0.42 * chance(seed, index, shot, 6);
      if (age >= 0 && age < LIFE) strikes.push({ seed: Math.floor(chance(seed, index, shot, 7) * 2 ** 31), age, storm });
    }
  }
  return strikes;
}

/** Seconds over which the source of a storm gathers its light. */
const CHARGE = 4;

/** How far the source of a storm has gathered light for the strike to come, from 0 to 1. */
export function chargeAt(storm: Storm, clock: number): number {
  const { seed, beat, now } = beatOf(storm, clock);
  for (let index = Math.floor(now); index <= now + CHARGE / beat; index += 1) {
    const wait = (index + chance(seed, index, 5) - now) * beat;
    if (wait >= 0 && chance(seed, index, 3) >= PAUSE) return Math.max(0, 1 - wait / CHARGE);
  }
  return 0;
}

/** How bright a strike is: it flares at once, flickers as the channel fires again, and dies. */
export function flare({ seed, age }: Strike): number {
  let light = 0;
  let at = 0;
  for (let stroke = 0; stroke < 4; stroke += 1) {
    const since = age - at;
    if (since < 0) break;
    const strength = stroke === 0 ? 1 : 0.35 + 0.55 * chance(seed, stroke, 1);
    light = Math.max(light, strength * Math.min(1, since / 0.016) * Math.exp(-since / 0.075));
    at += 0.07 + 0.09 * chance(seed, stroke, 2);
  }
  return light * Math.min(1, (LIFE - age) / 0.12);
}

/** Splits a line again and again, moving each new point aside by less each time, as lightning feels its way. */
function jagged(from: Point, to: Point, splits: number, seed: number): Point[] {
  let points: Point[] = [from, to];
  let aside = 0.17 * Math.hypot(to[0] - from[0], to[1] - from[1]);
  for (let split = 0; split < splits; split += 1) {
    points = points.flatMap((point, index) => {
      const next = points[index + 1];
      if (!next) return [point];
      const [dx, dy] = [next[0] - point[0], next[1] - point[1]];
      const length = Math.hypot(dx, dy) || 1;
      const off = (chance(seed, split, index, 1) - 0.5) * 2 * aside;
      const share = 0.5 + (chance(seed, split, index, 2) - 0.5) * 0.3;
      return [point, [point[0] + dx * share - (dy / length) * off, point[1] + dy * share + (dx / length) * off]];
    });
    aside *= 0.54;
  }
  return points;
}

/** Where a strike starts and ends, from the middle of its storm. */
function spanOf({ seed, storm }: Strike): readonly [from: Point, to: Point] {
  const [turn, out] = [chance(seed, 11) * Math.PI * 2, storm.radius * Math.sqrt(chance(seed, 12))];
  const heading = storm.wild ? chance(seed, 14) * Math.PI * 2 : (chance(seed, 14) - 0.5) * 1.1 - Math.PI / 2;
  const half = (storm.reach[0] + (storm.reach[1] - storm.reach[0]) * chance(seed, 13) ** 1.5) / 2;
  if (storm.source !== undefined) {
    const upward = Math.PI / 2 + (chance(seed, 14) - 0.5) * 1.8;
    return [[0, 0], [2 * half * Math.cos(upward), 2 * half * Math.sin(upward)]];
  }
  // A flat cloud is half as deep as it is wide in this view.
  const [x, y, dx, dy] = [out * Math.cos(turn), (out * Math.sin(turn)) / 2, half * Math.cos(heading), half * Math.sin(heading)];
  return [[x - dx, y - dy], [x + dx, y + dy]];
}

/** The shape of a strike: its main channel first, then its forks. */
export function boltOf(strike: Strike): readonly Channel[] {
  const { seed, storm } = strike;
  const [from, to] = spanOf(strike);
  const reach = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const channels: Channel[] = [{ points: jagged(from, to, 6, seed), width: 1, from: 0 }];
  for (let fork = 0; fork < storm.forks; fork += 1) {
    // The first two leave the main channel, the others any channel there is.
    const parent = channels[fork < 2 ? 0 : Math.floor(chance(seed, fork, 21) * channels.length)];
    const share = 0.08 + 0.72 * chance(seed, fork, 22);
    const root = Math.floor(share * (parent.points.length - 1));
    const [start, ahead] = [parent.points[root], parent.points[Math.min(parent.points.length - 1, root + 6)]];
    const heading = Math.atan2(ahead[1] - start[1], ahead[0] - start[0]) + (chance(seed, fork, 23) < 0.5 ? -1 : 1) * (0.35 + 0.65 * chance(seed, fork, 24));
    const length = reach * parent.width * (1 - share) * (0.3 + 0.5 * chance(seed, fork, 25));
    channels.push({
      points: jagged(start, [start[0] + Math.cos(heading) * length, start[1] + Math.sin(heading) * length], 4, seed + fork + 1),
      width: parent.width * (0.34 + 0.26 * chance(seed, fork, 26)),
      from: parent.from + (1 - parent.from) * share,
    });
  }
  return channels;
}

const STORMS = Object.values(LIVING).flat().filter((layer) => layer.kind === 'storm');

/** The four brightest strikes of a moment, for the scene to light its clouds and its ground by; with a circle, those whose light falls into it. */
export function flashesAt(clock: number, within?: Readonly<{ at: Point; radius: number }>): readonly Flash[] {
  return STORMS.flatMap((storm) => strikesAt(storm, clock)).map((strike): Flash => {
    const { storm: { at, hue, strength } } = strike;
    const [[x0, y0], [x1, y1]] = spanOf(strike);
    return { at: [at[0] + (x0 + x1) / 2, at[1] + (y0 + y1) / 2], radius: 1.8 * Math.hypot(x1 - x0, y1 - y0), brightness: flare(strike) * strength, hue };
  }).filter(({ at, radius }) => !within || Math.hypot(at[0] - within.at[0], at[1] - within.at[1]) < radius + within.radius)
    .sort((a, b) => b.brightness - a.brightness).slice(0, 4);
}
