import type { Course } from './course';
import { BEATS } from './exposure';
import { beastAt, heedingAt, sleeveAt, TIME } from './gourd-beast';
import { berryAt, coilsAt, collarAt, cordsAt, glimpseAt, gourdAt, hatAt, starsAt, stopperAt } from './gourd-things';
import { snipsAt } from './silver-grass';

export const GOURD_ENDS = TIME.end / BEATS;

/** What a reader has woken before any press: how long the beast has been in its round of waiting, or has pricked up its ears, in seconds, and how close the tamer lies because of that, from 0 to 1. */
export type Waiting = Readonly<{ idle: number; heeded?: number; ducked: number }>;

/** Everything that is seen so many seconds after a press, or before one. */
export function gourdSceneAt(since: number | undefined, clock: number, { idle, heeded, ducked }: Waiting) {
  const beat = since === undefined ? -1 : since * BEATS;
  const cords = cordsAt(beat, clock, ducked);
  const hat = hatAt(beat, clock, ducked);
  if (since === undefined) return { beat, beast: heeded === undefined ? beastAt(beat, idle * BEATS) : heedingAt(heeded * BEATS), hat, cords, berry: berryAt(beat), collar: [], glimpse: 0, stars: [], snips: [] };
  const [beast, gourd] = [beastAt(beat), gourdAt(beat)];
  return {
    beat, beast, hat, cords, berry: berryAt(beat), gourd, stopper: stopperAt(beat), sleeve: sleeveAt(beat), coils: coilsAt(beat), glimpse: glimpseAt(beat), collar: beast ? collarAt(beast) : [],
    stars: starsAt(beat), snips: snipsAt(beat),
  };
}

export const GOURD_COURSE = { lasts: () => GOURD_ENDS } as const satisfies Course;
