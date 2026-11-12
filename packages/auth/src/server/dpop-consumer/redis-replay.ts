import 'server-only';

import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import type { RedisStringStore } from '@daoyuan/redis/server';
import { createDpopProofReplayKey, type DpopConsumerReplayPort } from './ports';

export function createRedisDpopReplayPort(
  store: Pick<RedisStringStore, 'setIfAbsentWithExpiry'>,
  environment: AuthEnvironment,
): DpopConsumerReplayPort {
  return {
    async claimProof(claim) {
      const { ttlSeconds } = claim;
      if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 300) {
        throw new TypeError('DPoP replay claim is invalid');
      }
      return store.setIfAbsentWithExpiry(
        createDpopProofReplayKey(environment, claim),
        '1',
        { seconds: ttlSeconds },
      );
    },
  };
}
