import { TENTH } from '../art/tenth';
import { clamp, mix, smooth } from '../math';
import { THUNDER } from './atmosphere';
import type { Strike } from './storm';

const [SETTLE, VISIBLE, FADE] = [1.65, 7.6, 1.25];
const [ARRIVE, NOTICE, STARTLE, REACH, GRASP, PULL, SHUT, STILL, END] = [.46, 1.5, 1.84, 2.96, 3.7, 3.94, 4.7, 5.46, 7.65];

/** The room stays through the whole reply even for a press in the last of the light. */
export function createGlimpse() {
  let [settled, struck, seed] = [Infinity, -Infinity, -1];
  let caught = 1;
  return (clock: number, strikes: readonly Strike[], ready: boolean, moving: boolean, since: number | undefined) => {
    settled = ready && !moving ? Math.min(settled, clock) : Infinity;
    if (since === undefined) {
      if (!ready) {
        struck = -Infinity;
        return;
      }
      const after = Math.max(settled + SETTLE, struck + THUNDER.every);
      if (clock >= after) {
        const first = strikes.find(({ age }) => clock - age >= after);
        if (first) [struck, seed] = [clock - first.age, first.seed];
      }
      const age = clock - struck;
      if (age >= VISIBLE) return;
      caught = smooth(age / .24) * smooth((VISIBLE - age) / FADE);
    }
    const source = strikes.find((strike) => strike.seed === seed);
    // The two channels share their timing but must have different keys in the bolt cache.
    const echo = source && { age: source.age, seed: ~seed, storm: THUNDER };
    const opacity = since === undefined ? caught : mix(caught, 1, smooth(since / .29)) * smooth((END - since - .18) / 1.68);
    return { echo, opacity, open: since === undefined && opacity > .2 };
  };
}

/** He crosses the lamp, catches sight of the reader, then stands quite still before reaching for the curtain. */
export function curtainAt(since: number) {
  const { enters, turns, reaches, drawn, falls } = TENTH.sheet;
  const between = (from: number, to: number) => clamp((since - from) / (to - from));
  if (since < NOTICE) return enters * between(ARRIVE, NOTICE);
  if (since < REACH) return mix(enters, turns, between(NOTICE, STARTLE));
  if (since < PULL) return mix(turns, reaches, between(REACH, GRASP));
  if (since < SHUT) return mix(reaches, drawn, between(PULL, SHUT));
  return mix(drawn, falls, between(SHUT, STILL));
}

export const TENTH_COURSE = {
  lasts: () => END,
  shot: {
    enters: 1.03, leaves: 1.43,
    // Leave room for the raised spire and the old eaves in the same view.
    view: () => ({ bounds: [-12.6, 39.5, 9.6, 74.5] as const, behind: TENTH.place }),
  },
} as const;
