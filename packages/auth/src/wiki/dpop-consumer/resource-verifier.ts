import 'server-only';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';
import {
  authenticateDpopConsumerRequest as authenticateSharedDpopConsumerRequest,
  type DpopConsumerReplayPort,
} from '@daoyuan/auth/server/dpop-consumer';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import * as Effect from 'effect/Effect';
import { matchConsumerPolicyResource } from './consumer-policy';

type DpopVerifierConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  authOrigin: string;
}>;

export type DpopSecurityFailure = Readonly<{
  stage: 'auth-replay-store';
  reason: 'timeout' | 'aborted' | 'store-unavailable';
  cause?: unknown;
}>;

function securityFailureReason(error: unknown): DpopSecurityFailure['reason'] {
  // Only known runtime categories are safe to project; never forward store messages.
  if (error instanceof Error || error instanceof DOMException) {
    if (error.name === 'TimeoutError') return 'timeout';
    if (error.name === 'AbortError') return 'aborted';
  }
  return 'store-unavailable';
}

export type DpopConsumerAuthentication =
  | {
      kind: 'authenticated';
      subject: string;
      policyId: ConsumerPolicyId;
    }
  | { kind: 'unauthorized' }
  | ({ kind: 'unavailable' } & DpopSecurityFailure);

export const authenticateDpopConsumerRequest = Effect.fn('auth.authenticate-dpop-consumer-request')(function* (
  request: Request,
  config: DpopVerifierConfig,
  replay: DpopConsumerReplayPort,
  now: Date = new Date(),
): Effect.fn.Return<DpopConsumerAuthentication, unknown> {
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return { kind: 'unauthorized' };
  }
  const policy = matchConsumerPolicyResource(
    request.method,
    `${requestUrl.pathname}${requestUrl.search}`,
  );
  if (!policy) return { kind: 'unauthorized' };
  const authentication = yield* authenticateSharedDpopConsumerRequest(request, {
    policy,
    tokenConfig: config,
    publicOrigin: config.authOrigin,
    replay,
    clock: { now: () => now },
  });
  if (authentication.kind === 'unavailable') {
    return {
      kind: 'unavailable',
      stage: 'auth-replay-store',
      reason: securityFailureReason(authentication.cause),
      cause: authentication.cause,
    };
  }
  if (authentication.kind !== 'authenticated') return authentication;

  return {
    kind: 'authenticated',
    subject: authentication.subject,
    policyId: authentication.policyId,
  };
});
