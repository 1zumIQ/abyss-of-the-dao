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

import type {
  ArtifactConsumerDpopVerifier,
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

  return async (request, resource) => {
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
    const authentication = await authenticateDpopConsumerRequest(request, {
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      tokenConfig: {
        environment: session.environment,
        sessionSecret: session.sessionSecret,
      },
      publicOrigin: origin.authOrigin,
      replay: options.replay,
      clock,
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
  };
}
