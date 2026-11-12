import 'server-only';

import { createRedisDpopReplayPort } from '@daoyuan/auth/server/dpop-consumer';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import type { RedisStringStore } from '@daoyuan/redis/server';

import {
  createArtifactConsumerAuthenticator,
  type ArtifactConsumerOperatorVerifier,
} from './artifact-consumer-auth';
import { createArtifactConsumerDpopVerifier } from './artifact-consumer-dpop';

export function createArtifactConsumerRuntime(
  environment: Readonly<Record<string, string | undefined>>,
  options: Readonly<{
    replayStore: Pick<RedisStringStore, 'setIfAbsentWithExpiry'>;
    verifyOperator?: ArtifactConsumerOperatorVerifier;
  }>,
) {
  return createArtifactConsumerAuthenticator({
    verifyOperator: options.verifyOperator,
    dpopVerifier: createArtifactConsumerDpopVerifier({
      environment,
      replay: createRedisDpopReplayPort(
        options.replayStore,
        readAuthSessionRuntimeConfig(environment).environment,
      ),
    }),
  });
}
