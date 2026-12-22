import 'server-only';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  authenticateDpopConsumerRequest as authenticateSharedDpopConsumerRequest,
  type DpopConsumerAuthentication as SharedDpopConsumerAuthentication,
  type DpopConsumerReplayPort,
  type DpopTokenKeyConfig,
} from '@daoyuan/auth/server/dpop-consumer';
import type { AuthOriginRuntimeConfig } from '@daoyuan/auth/session/config';
import { readInterruption } from '@daoyuan/monitoring/failure-facts';
import * as Effect from 'effect/Effect';

export type DpopSecurityFailure = Readonly<{
  stage: 'auth-replay-store';
  reason: 'timeout' | 'aborted' | 'store-unavailable';
  cause?: unknown;
}>;

type DpopConsumerAuthentication =
  | Exclude<SharedDpopConsumerAuthentication, { kind: 'unavailable' }>
  | ({ kind: 'unavailable' } & DpopSecurityFailure);

/** Authenticates an applause request, the only resource of a consumer that the Wiki serves. */
export const authenticateDpopConsumerRequest = Effect.fn('auth.authenticate-dpop-consumer-request')(function* (
  request: Request,
  config: DpopTokenKeyConfig & AuthOriginRuntimeConfig,
  replay: DpopConsumerReplayPort,
  now: Date = new Date(),
): Effect.fn.Return<DpopConsumerAuthentication, unknown> {
  const authentication = yield* authenticateSharedDpopConsumerRequest(request, {
    policy: WIKI_APPLAUSE_CONSUMER_POLICY,
    tokenConfig: config,
    publicOrigin: config.authOrigin,
    replay,
    clock: { now: () => now },
  });
  if (authentication.kind !== 'unavailable') return authentication;
  return {
    kind: 'unavailable',
    stage: 'auth-replay-store',
    // Never forwards the store's own message.
    reason: readInterruption(authentication.cause) ?? 'store-unavailable',
    cause: authentication.cause,
  };
});
