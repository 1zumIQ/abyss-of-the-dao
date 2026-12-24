import { chance, type Point } from './living';

/** A thing in the painting that floats. The air around it gives way as it moves, so nothing is cut out of the picture. */
export type Float = Readonly<{
  at: Point;
  half: readonly [width: number, height: number];
  /** Leans its outline, in radians anticlockwise. */
  tilt?: number;
  /** How far it rises and falls, and swings to either side, in 亿里. */
  rise: number;
  swing?: number;
  /** Seconds for one rise and fall. */
  period: number;
  /** How far around it the air gives way, and how far below it where something hangs. */
  air: number;
  below?: number;
}>;

const TURN = Math.PI * 2;

/** How far a floating thing is from where it is painted, east and north. */
export function driftOf({ at, rise, swing = 0, period }: Float, clock: number): Point {
  // Each has a moment of its own, and a slower breath under the first keeps it from beating like a clock.
  const own = chance(Math.round(at[0] * 8), Math.round(at[1] * 8)) * TURN;
  const time = (clock / period) * TURN + own;
  return [swing * Math.sin(time * 0.61 + own), rise * (0.75 * Math.sin(time) + 0.25 * Math.sin(time * 0.37 + own))];
}
