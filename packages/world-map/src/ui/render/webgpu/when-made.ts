import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import type { Pipeline } from '../pipelines';

/** What the driver makes in the background: the pipelines, what packs pictures, and what keeps the scene from one frame to the next. */
type Name = Pipeline | 'packing' | 'kept scene';

/** Takes what the driver makes in the background once it is there, as long as the device lives. A shader it refuses is a bug and raised as one, and whoever waits for that can tell that it does not come. */
export function createMaking(life: Lifetime) {
  const refused = new Set<Name>();
  return {
    refused: (name: Name) => refused.has(name),
    whenMade<Made>(name: Name, made: Promise<Made>, take: (made: Made) => void) {
      life.await(Effect.promise(() => made), (outcome) => {
        if (outcome.kind === 'failed') {
          refused.add(name);
          throw outcome.error;
        }
        take(outcome.value);
      });
    },
  };
}
export type WhenMade = ReturnType<typeof createMaking>['whenMade'];
