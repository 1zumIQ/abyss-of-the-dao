import 'server-only';

import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import {
  createArtifactConsumerAuthenticator,
  type ArtifactConsumerOperatorVerifier,
} from './artifact-consumer-auth';
import {
  createArtifactConsumerDpopVerifier,
  createArtifactDpopReplayPort,
  createUpstashArtifactDpopReplayStore,
} from './artifact-consumer-dpop';
import {
  createRedisArtifactDownloadAuthority,
  createUpstashArtifactRedisBoundary,
  readArtifactRedisConfig,
} from './artifact-download-metrics';

/**
 * One authentication/replay/quota owner for artifacts and their read-only
 * representations. The composing App supplies the operator verifier.
 */
export function createArtifactConsumerRuntime(
  environment: Readonly<Record<string, string | undefined>>,
  options: Readonly<{ verifyOperator?: ArtifactConsumerOperatorVerifier }> = {},
) {
  const redisConfig = readArtifactRedisConfig(environment);
  const authority = createRedisArtifactDownloadAuthority({
    environment: resolveWorkshopDeploymentEnvironment(environment),
    redis: createUpstashArtifactRedisBoundary(redisConfig),
  });
  return {
    ...authority,
    authenticate: createArtifactConsumerAuthenticator({
      verifyOperator: options.verifyOperator,
      dpopVerifier: createArtifactConsumerDpopVerifier({
        environment,
        replay: createArtifactDpopReplayPort({
          environment: readAuthSessionRuntimeConfig(environment).environment,
          store: createUpstashArtifactDpopReplayStore(redisConfig),
        }),
      }),
    }),
  };
}
