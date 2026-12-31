import type { Point } from '@daoyuan/world-map/atlas';

/** A whole turn, in radians. */
export const TURN = Math.PI * 2;

/** The nearest number between two others, or the lower of them where they leave no room. */
export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
/** What lies such a share of the way from one number to another. */
export const mix = (from: number, to: number, share: number) => from + (to - from) * share;
/** What has gone by of the way from one number to another, from 0 to 1. */
export const part = (value: number, from: number, to: number) => clamp((value - from) / (to - from));

/** A leap from 0 over 1 and back to 0. */
export const arch = (share: number) => 4 * share * (1 - share);

export type Ease = (share: number) => number;
/** The easing that a stylesheet calls `cubic-bezier`. */
export function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const along = (first: number, second: number, t: number) => ((1 + 3 * first - 3 * second) * t + 3 * second - 6 * first) * t * t + 3 * first * t;
  return (share) => {
    if (share <= 0 || share >= 1) return clamp(share);
    let [low, high] = [0, 1];
    // Each step halves what is left, down to less than a canvas can show.
    for (let step = 0; step < 18; step += 1) {
      const middle = (low + high) / 2;
      if (along(x1, x2, middle) < share) low = middle;
      else high = middle;
    }
    return along(y1, y2, low);
  };
}

/** A number that goes through its keys: seconds, and what it is by then. */
export type Keys = readonly (readonly [time: number, value: number])[];
/** Where such a number is at a time, at ease in each of its keys and never beyond them. */
export function along(keys: Keys, time: number): number {
  const next = keys.findIndex(([at]) => at > time);
  if (next <= 0) return keys[next === 0 ? 0 : keys.length - 1][1];
  const slope = (index: number) => (keys[index + 1][1] - keys[index][1]) / (keys[index + 1][0] - keys[index][0]);
  /** How fast it passes a key: not at all where it turns back or stays, and nearer to the slower side otherwise. */
  const pace = (index: number) => {
    if (index === 0 || index === keys.length - 1) return 0;
    const [before, after] = [slope(index - 1), slope(index)];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const [[from, low], [to, high]] = [keys[next - 1], keys[next]];
  const [long, share] = [to - from, (time - from) / (to - from)];
  const rest = 1 - share;
  return (1 + 2 * share) * rest ** 2 * low + share * rest ** 2 * long * pace(next - 1) + share ** 2 * (3 - 2 * share) * high - share ** 2 * rest * long * pace(next);
}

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
  return mix(from, to, smooth(beats - beat));
}

/** Cubic interpolation with a level tangent at each reversal, so a stroke holds its full extension for an instant. */
export function sample(keys: readonly (readonly number[])[], time: number): number[] {
  const next = keys.findIndex(([at]) => at > time);
  if (next < 0) return [...keys[keys.length - 1]];
  const a = keys[next - 1];
  const b = keys[next];
  const span = b[0] - a[0];
  const t = (time - a[0]) / span;
  const speed = (at: number, axis: number) => {
    const left = keys[at - 1];
    const here = keys[at];
    const right = keys[at + 1];
    if (!left || !right || (right[axis] - here[axis]) * (here[axis] - left[axis]) <= 0) return 0;
    return (right[axis] - left[axis]) / (right[0] - left[0]);
  };
  const share = smooth(t);
  const bend = span * t * (1 - t);
  return a.map((v, axis) => v + share * (b[axis] - v) + bend * ((1 - t) * speed(next - 1, axis) - t * speed(next, axis)));
}
