import 'server-only';

import { createArtifactConsumerRuntime } from '@daoyuan/registry/server/artifact-consumer-runtime';
import { verifyWorkshopOperatorBearer } from '@daoyuan/workshop-governance/identity/server/operator-credential';

import { getWorkshopArtifactRedisStore } from '@/platform/providers/redis';

export function createWorkshopArtifactConsumer(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return createArtifactConsumerRuntime(environment, {
    replayStore: getWorkshopArtifactRedisStore(environment),
    verifyOperator: verifyWorkshopOperatorBearer,
  });
}
