import 'server-only';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';
import {
  authenticateDpopConsumerRequest as authenticateSharedDpopConsumerRequest,
  type DpopConsumerReplayPort,
  type DpopTokenKeyConfig,
} from '@daoyuan/auth/server/dpop-consumer';
import type { AuthOriginRuntimeConfig } from '@daoyuan/auth/session/config';
import { readInterruption } from '@daoyuan/monitoring/failure-facts';
import * as Effect from 'effect/Effect';
import { matchConsumerPolicyResource } from './consumer-policy';

export type DpopSecurityFailure = Readonly<{
  stage: 'auth-replay-store';
  reason: 'timeout' | 'aborted' | 'store-unavailable';
  cause?: unknown;
}>;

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
  config: DpopTokenKeyConfig & AuthOriginRuntimeConfig,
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
      // Never forwards the store's own message.
      reason: readInterruption(authentication.cause) ?? 'store-unavailable',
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
