import 'server-only';

import { createArtifactConsumerRuntime } from '@daoyuan/registry/server/artifact-consumer-runtime';
import { verifyWorkshopOperatorBearer, workshopOperatorConsumerIdentity } from '@daoyuan/workshop-governance/identity/server/operator-credential';

import { getWorkshopArtifactRedisStore } from '@/platform/providers/redis';

export function createWorkshopArtifactConsumer(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return createArtifactConsumerRuntime(environment, {
    replayStore: getWorkshopArtifactRedisStore(environment),
    verifyOperator(request, operatorEnvironment) {
      const operator = verifyWorkshopOperatorBearer(request, operatorEnvironment);
      return operator.kind === 'verified'
        ? { kind: 'verified', consumerIdentity: workshopOperatorConsumerIdentity(operator.profileId) }
        : operator;
    },
  });
}
