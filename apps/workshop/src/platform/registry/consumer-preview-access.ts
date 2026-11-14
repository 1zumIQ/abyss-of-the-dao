import 'server-only';

import { readWorkshopAccess } from '@/platform/access/policy';
import type { ArtifactConsumerAuthenticator, ArtifactConsumerResource } from '@daoyuan/registry/server/artifact-consumer-auth';
import { admitWorkshopSiteRequest } from '@/platform/providers/site-rate-limit';

import { createWorkshopArtifactConsumer } from './artifact-consumer';

type ConsumerPreviewAccess =
  | Readonly<{ kind: 'allowed' }>
  | Readonly<{ kind: 'unauthenticated' | 'denied' }>
  | Readonly<{ kind: 'unavailable'; failureId?: string }>
  | Readonly<{ kind: 'limited'; retryAfterSeconds: number }>;

export function createConsumerPreviewAuthorizer(dependencies: Readonly<{
  readAccess?: typeof readWorkshopAccess;
  authenticate: ArtifactConsumerAuthenticator;
  admitSiteRequest: typeof admitWorkshopSiteRequest;
}>) {
  return async (request: Request, resource: ArtifactConsumerResource, environment: Readonly<Record<string, string | undefined>>): Promise<ConsumerPreviewAccess> => {
    // Cookie identities retain their access-flag decision. A denied Cookie
    // must never gain access by presenting a second DPoP credential.
    const access = await (dependencies.readAccess ?? readWorkshopAccess)(request, environment);
    if (access.kind === 'denied' || access.kind === 'unavailable') return access;
    // The gate verified the Cookie once; the authenticator reuses that result.
    // Development admission reads no session, so the authenticator reads it.
    const session = access.kind === 'unauthenticated'
      ? null
      : access.source === 'access-flag' ? access.session : undefined;
    const authentication = await dependencies.authenticate(request, resource, environment, session);
    if (authentication.kind !== 'authenticated') return authentication;
    const limit = await dependencies.admitSiteRequest(authentication.principal.subject, environment);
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
      authorize: createConsumerPreviewAuthorizer({
        authenticate: createWorkshopArtifactConsumer(environment),
        admitSiteRequest: admitWorkshopSiteRequest,
      }),
    });
  }
  return composed.authorize(request, resource, environment);
};
