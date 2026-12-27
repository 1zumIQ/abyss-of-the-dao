import type { Point } from '@daoyuan/world-map/atlas';
import { LIVING } from './atmosphere';
import { chance, TURN } from '../math';
import type { Hue, Storm } from './living';

/** Seconds of a turn. Each belongs to a single strike of the whole map, or to none. */
const SPELL = 0.7;
/**
 * How late in its turn a strike may fall. Any three strikes are so more than a second apart, and no view, however far,
 * flashes more than twice in a second: more than that is a danger to some readers.
 */
const LATE = 0.35;
/** Seconds after which a strike has died away. */
const LIFE = 1.2;

export type Strike = Readonly<{ seed: number; age: number; storm: Storm }>;
/** The light of a strike: its middle and how far it falls, in 亿里. */
export type Flash = Readonly<{ at: Point; radius: number; brightness: number; hue: Hue }>;
/** One channel of a bolt: its points from the middle of the storm, how wide it is beside the main channel, and how much of the bolt has struck when it starts. */
export type Channel = Readonly<{ points: readonly Point[]; width: number; from: number }>;

const STORMS = Object.values(LIVING).flat().filter((layer) => layer.kind === 'storm');

/** The storm that a turn belongs to, if any: a single draw decides, and each has as large a share of it as it is to strike often. */
function ownerOf(turn: number, storms: readonly Storm[]): Storm | undefined {
  let draw = chance(turn, 1) / SPELL;
  return storms.find(({ every }) => {
    draw -= 1 / every;
    return draw < 0;
  });
}

/** The strike of a turn. No storm strikes in two turns that follow each other, for there may be another light around it. */
function strikeOf(turn: number, storms: readonly Storm[]) {
  const storm = ownerOf(turn, storms);
  return storm && storm !== ownerOf(turn - 1, storms) ? { storm, at: turn * SPELL + LATE * chance(turn, 2), seed: Math.floor(chance(turn, 3) * 2 ** 31) } : undefined;
}

/** The turns that touch a stretch of time, in seconds. */
const turnsIn = (from: number, to: number) => Array.from({ length: Math.floor(to / SPELL) - Math.floor(from / SPELL) + 1 }, (_, index) => Math.floor(from / SPELL) + index);

/** The strikes that burn at a moment, on the whole map or among some storms that share its turns. */
export function strikesAt(clock: number, storms: readonly Storm[] = STORMS): Strike[] {
  return turnsIn(clock - LIFE - LATE, clock).flatMap((turn) => {
    const strike = strikeOf(turn, storms);
    const age = strike ? clock - strike.at : -1;
    return strike && age >= 0 && age < LIFE ? [{ seed: strike.seed, age, storm: strike.storm }] : [];
  });
}

/** Seconds over which the source of a storm gathers its light. */
const CHARGE = 4;

/** How far the source of a storm has gathered light for the strike to come, from 0 to 1. */
export function chargeAt(storm: Storm, clock: number, storms: readonly Storm[] = STORMS): number {
  const next = turnsIn(clock, clock + CHARGE).map((turn) => strikeOf(turn, storms)).find((strike) => strike?.storm === storm && strike.at >= clock);
  return next ? Math.max(0, 1 - (next.at - clock) / CHARGE) : 0;
}

/** How bright a strike is: it flares once, and its afterglow dies slowly. A second stroke would be a second flash. */
export const flare = ({ age }: Strike): number => Math.min(1, age / 0.03) * (0.68 * Math.exp(-age / 0.09) + 0.32 * Math.exp(-age / 0.45)) * Math.min(1, (LIFE - age) / 0.3);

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
  const [turn, out] = [chance(seed, 11) * TURN, storm.radius * Math.sqrt(chance(seed, 12))];
  const heading = storm.wild ? chance(seed, 14) * TURN : (chance(seed, 14) - 0.5) * 1.1 - Math.PI / 2;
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

/** The strikes of a moment, the brightest first, for the scene to light its clouds and its ground by; with a circle, those whose light falls into it. */
export function flashesOf(strikes: readonly Strike[], within?: Readonly<{ at: Point; radius: number }>): readonly Flash[] {
  return strikes.map((strike): Flash => {
    const { storm: { at, hue, strength } } = strike;
    const [[x0, y0], [x1, y1]] = spanOf(strike);
    return { at: [at[0] + (x0 + x1) / 2, at[1] + (y0 + y1) / 2], radius: 1.8 * Math.hypot(x1 - x0, y1 - y0), brightness: flare(strike) * strength, hue };
  }).filter(({ at, radius }) => !within || Math.hypot(at[0] - within.at[0], at[1] - within.at[1]) < radius + within.radius)
    .sort((a, b) => b.brightness - a.brightness);
}
