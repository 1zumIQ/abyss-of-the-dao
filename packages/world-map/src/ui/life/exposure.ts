import type { Run } from '../art/runs';

/** Timed like a drawn film, in twenty-fourths of a second. Most drawings are seen for two of them, a fast one for one. */
export const BEATS = 24;
/** A drawing by its number on the sheet, and for how many beats it is seen. */
type Shown = readonly [drawing: number, beats: number];

/** Chosen drawings of a run, each with its beats. */
export const of = ({ from }: Run, ...shown: readonly Shown[]): Shown[] => shown.map(([which, beats]) => [from + which, beats]);
/** Neighbouring drawings of a run, all for as long, and backwards if the last lies before the first. */
export const through = ({ from }: Run, first: number, last: number, beats = 2) => Array.from(
  { length: Math.abs(last - first) + 1 }, (_, step): Shown => [from + first + step * Math.sign(last - first), beats],
);

/** Drawings one after the other, with the beat at which each gives way to the next. */
export function strip(...parts: readonly (readonly Shown[])[]) {
  let beats = 0;
  const cuts = parts.flat().map(([drawing, long]) => ({ drawing, until: beats += long }));
  return { beats, at: (beat: number) => (cuts.find(({ until }) => beat < until) ?? cuts[cuts.length - 1]).drawing };
}
export type Strip = ReturnType<typeof strip>;
/** The same without an end. */
export const round = ({ beats, at }: Strip, beat: number) => at(((beat % beats) + beats) % beats);
