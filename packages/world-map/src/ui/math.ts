import type { Point } from '@daoyuan/world-map/atlas';

/** A whole turn, in radians. */
export const TURN = Math.PI * 2;

/** The nearest number between two others, or the lower of them where they leave no room. */
export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };

/** A number from 0 to 1 that follows from its keys, evenly spread and without order. */
export function chance(...keys: readonly number[]): number {
  let hash = 0x9e3779b9;
  for (const key of keys) {
    hash = Math.imul(hash ^ (key | 0), 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
    hash ^= hash >>> 16;
  }
  return (hash >>> 0) / 4_294_967_296;
}
/** One that belongs to a spot, so that no two things move in step. */
export const chanceAt = ([east, north]: Point, ...keys: readonly number[]) => chance(Math.round(east * 8), Math.round(north * 8), ...keys);

/** A number that wanders between 0 and 1 without any order, to another place at every beat. */
export function wander(beats: number, key: number): number {
  const beat = Math.floor(beats);
  const [from, to] = [chance(key, beat), chance(key, beat + 1)];
  return from + (to - from) * smooth(beats - beat);
}
