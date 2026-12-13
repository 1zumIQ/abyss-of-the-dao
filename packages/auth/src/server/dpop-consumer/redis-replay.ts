import 'server-only';

import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import type { RedisStringStore } from '@daoyuan/redis/server';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createDpopProofReplayKey, type DpopConsumerReplayPort } from './ports';

export function createRedisDpopReplayPort(
  store: Pick<RedisStringStore, 'setIfAbsentWithExpiry'>,
  environment: AuthEnvironment,
): DpopConsumerReplayPort {
  return {
    claimProof(claim) {
      return runPromise(Effect.gen(function* () {
        const { ttlSeconds } = claim;
        if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 300) {
          return yield* Effect.fail(new TypeError('DPoP replay claim is invalid'));
        }
        return yield* portStep(() => store.setIfAbsentWithExpiry(
          createDpopProofReplayKey(environment, claim),
          '1',
          { seconds: ttlSeconds },
        ));
      }));
    },
  };
}
