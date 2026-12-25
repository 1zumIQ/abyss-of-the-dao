import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';

/** Takes what the driver makes in the background once it is there, as long as the device lives. A shader it refuses is a bug, and raised as one. */
export const createWhenMade = (life: Lifetime) => <Made>(made: Promise<Made>, take: (made: Made) => void) => {
  life.await(Effect.promise(() => made), (outcome) => {
    if (outcome.kind === 'failed') throw outcome.error;
    take(outcome.value);
  });
};
export type WhenMade = ReturnType<typeof createWhenMade>;
