import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { readWorkshopAccess } from '@/platform/access/policy';
import type { ArtifactConsumerAuthenticator, ArtifactConsumerResource } from '@daoyuan/registry/server/artifact-consumer-auth';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { readWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { withWorkshopFailureId } from '@daoyuan/workshop-observability/server/reporter';
import { admitWorkshopSiteRequest } from '@/platform/providers/site-rate-limit';

import { createWorkshopArtifactConsumer } from './artifact-consumer';

/** Headers of an answer only its authorized reader may see, refusals included. */
export const privateConsumerReadHeaders = () => ({
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  ...createWorkshopProviderCacheHeaders('no-store'),
});

type ConsumerPreviewRefusal = 'unavailable' | 'unauthenticated' | 'forbidden';

/**
 * Admits a read of published Registry content: everyone in Production, an
 * authorized consumer elsewhere. The route builds each refusal's body.
 */
export const admitPublishedRead = Effect.fn('workshop.registry.admit-published-read')(function* (
  request: Request,
  resource: ArtifactConsumerResource,
  environment: Readonly<Record<string, string | undefined>>,
  authorize: ConsumerPreviewAuthorizer,
  refuse: (code: ConsumerPreviewRefusal, status: number) => Response,
) {
  if (readWorkshopRuntimeEnvironment(environment) === 'production') return { publicRead: true } as const;
  const access = yield* portStep(() => authorize(request, resource, environment));
  switch (access.kind) {
    case 'allowed':
      return { publicRead: false } as const;
    case 'limited': {
      const response = refuse('unavailable', 429);
      response.headers.set('Retry-After', String(access.retryAfterSeconds));
      return response;
    }
    case 'unauthenticated':
      return refuse('unauthenticated', 401);
    case 'denied':
      return refuse('forbidden', 403);
    case 'unavailable':
      // The access check already reported this failure; reuse its identity.
      return withWorkshopFailureId(refuse('unavailable', 503), access.failureId);
  }
});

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
  return (request: Request, resource: ArtifactConsumerResource, environment: Readonly<Record<string, string | undefined>>): Promise<ConsumerPreviewAccess> => runPromise(Effect.gen(function* () {
    // Cookie identities retain their access-flag decision. A denied Cookie
    // must never gain access by presenting a second DPoP credential.
    const access = yield* portStep(() => (dependencies.readAccess ?? readWorkshopAccess)(request, environment));
    if (access.kind === 'denied' || access.kind === 'unavailable') return access;
    // The gate verified the Cookie once; the authenticator reuses that result.
    // Development admission reads no session, so the authenticator reads it.
    const session = access.kind === 'unauthenticated'
      ? null
      : access.source === 'access-flag' ? access.session : undefined;
    const authentication = yield* portStep(() => dependencies.authenticate(request, resource, environment, session));
    if (authentication.kind !== 'authenticated') return authentication;
    const { subject } = authentication.principal;
    const limit = yield* portStep(() => dependencies.admitSiteRequest(subject, environment));
    return limit.allowed
      ? { kind: 'allowed' } as const
      : { kind: 'limited', retryAfterSeconds: limit.retryAfterSeconds } as const;
  }));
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
