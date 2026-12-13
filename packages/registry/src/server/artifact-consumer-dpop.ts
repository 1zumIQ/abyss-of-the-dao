import 'server-only';

import {
  SYSTEM_DPOP_CONSUMER_CLOCK,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
  authenticateDpopConsumerRequest,
  type DpopConsumerClockPort,
  type DpopConsumerReplayPort,
} from '@daoyuan/auth/server/dpop-consumer';
import {
  parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema,
} from '@daoyuan/auth/session/config';

import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import type {
  ArtifactConsumerDpopVerifier,
  ArtifactConsumerResource,
} from './artifact-consumer-auth';
export function createArtifactConsumerDpopVerifier(options: Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  replay: DpopConsumerReplayPort;
  clock?: DpopConsumerClockPort;
}>): ArtifactConsumerDpopVerifier {
  const session = parseAuthSessionRuntimeConfigSchema(options.environment).config;
  const origin = parseAuthOriginRuntimeConfigSchema(options.environment).config;
  if (!session || !origin) {
    throw new TypeError('Artifact DPoP runtime is unavailable');
  }
  const clock = options.clock ?? SYSTEM_DPOP_CONSUMER_CLOCK;

  const verify = Effect.fn('registry.artifact-consumer.verify-dpop')(function* (
    request: Request,
    resource: ArtifactConsumerResource,
  ): Effect.fn.Return<Awaited<ReturnType<ArtifactConsumerDpopVerifier>>, unknown> {
    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url);
    } catch {
      return Object.freeze({ kind: 'unauthenticated' });
    }
    if (
      request.method !== resource.method
      || requestUrl.pathname !== resource.canonicalPath
      || requestUrl.search !== ''
      || requestUrl.hash !== ''
    ) {
      return Object.freeze({ kind: 'unauthenticated' });
    }
    const authentication = yield* Effect.tryPromise({
      try: () => authenticateDpopConsumerRequest(request, {
        policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
        tokenConfig: {
          environment: session.environment,
          sessionSecret: session.sessionSecret,
        },
        publicOrigin: origin.authOrigin,
        replay: options.replay,
        clock,
      }),
      catch: (cause) => cause,
    });
    switch (authentication.kind) {
      case 'authenticated':
        return Object.freeze({
          kind: 'authenticated',
          subject: authentication.subject,
        });
      case 'unavailable':
        return Object.freeze({ kind: 'unavailable', cause: authentication.cause });
      case 'unauthorized':
        return Object.freeze({ kind: 'unauthenticated' });
    }
  });

  return (request, resource) => runServerEffect(verify(request, resource));
}
