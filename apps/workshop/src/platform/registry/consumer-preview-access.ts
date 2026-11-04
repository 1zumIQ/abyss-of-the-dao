import 'server-only';

import { readWorkshopAccess } from '@/platform/access/policy';
import type { ArtifactConsumerAuthenticator, ArtifactConsumerResource } from '@daoyuan/registry/server/artifact-consumer-auth';
import type { ArtifactConsumerLimiter } from '@daoyuan/registry/server/artifact-download-metrics';
import { createArtifactConsumerRuntime } from '@daoyuan/registry/server/artifact-consumer-runtime';
import {
  verifyWorkshopOperatorBearer,
} from '@daoyuan/workshop-governance/identity/server/operator-credential';

type ConsumerPreviewAccess =
  | Readonly<{ kind: 'allowed' }>
  | Readonly<{ kind: 'unauthenticated' | 'denied' }>
  | Readonly<{ kind: 'unavailable'; failureId?: string }>
  | Readonly<{ kind: 'limited'; retryAfterSeconds: number }>;

export function createConsumerPreviewAuthorizer(dependencies: Readonly<{
  readAccess?: typeof readWorkshopAccess;
  authenticate: ArtifactConsumerAuthenticator;
  limiter: ArtifactConsumerLimiter;
}>) {
  return async (request: Request, resource: ArtifactConsumerResource, environment: Readonly<Record<string, string | undefined>>): Promise<ConsumerPreviewAccess> => {
    // Cookie identities retain their original access-flag decision. A denied
    // Cookie must never gain access by presenting a second DPoP credential.
    const access = await (dependencies.readAccess ?? readWorkshopAccess)(request, environment);
    if (access.kind === 'denied' || access.kind === 'unavailable') return access;
    const authentication = await dependencies.authenticate(request, resource, environment);
    if (authentication.kind !== 'authenticated') return authentication;
    if (authentication.principal.transport === 'cookie' && access.kind !== 'allowed') {
      return { kind: 'unauthenticated' };
    }
    const limit = await dependencies.limiter.admit(authentication.principal.identifier);
    return limit.allowed ? { kind: 'allowed' } : { kind: 'limited', retryAfterSeconds: limit.retryAfterSeconds };
  };
}

export type ConsumerPreviewAuthorizer = ReturnType<typeof createConsumerPreviewAuthorizer>;
let composed: Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  authorize: ConsumerPreviewAuthorizer;
}> | undefined;
/** Redis and DPoP adapters always belong to the environment being authorized. */
export const authorizeConsumerPreview: ConsumerPreviewAuthorizer = (request, resource, environment) => {
  if (composed?.environment !== environment) {
    composed = Object.freeze({
      environment,
      authorize: createConsumerPreviewAuthorizer(createArtifactConsumerRuntime(environment, {
        verifyOperator: verifyWorkshopOperatorBearer,
      })),
    });
  }
  return composed.authorize(request, resource, environment);
};
