import 'server-only';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  authenticateDpopConsumerRequest as authenticateSharedDpopConsumerRequest,
  type DpopConsumerAuthentication as SharedDpopConsumerAuthentication,
  type DpopConsumerReplayPort,
  type DpopTokenKeyConfig,
  type DpopServiceUnavailable,
} from '@daoyuan/auth/server/dpop-consumer';
import type { AuthOriginRuntimeConfig } from '@daoyuan/auth/session/config';
import * as Effect from 'effect/Effect';

/** The facts of a verification this server could not finish, for the consumer's failure record. */
export type DpopSecurityFailure = Pick<DpopServiceUnavailable, 'stage' | 'reason'> & Readonly<{ cause?: unknown }>;

type DpopConsumerAuthentication =
  | Exclude<SharedDpopConsumerAuthentication, { kind: 'unavailable' }>
  | ({ kind: 'unavailable' } & DpopSecurityFailure);

/** Authenticates an applause request, the only resource of a consumer that the Wiki serves. */
export const authenticateDpopConsumerRequest = Effect.fn('auth.authenticate-dpop-consumer-request')(function* (
  request: Request,
  config: DpopTokenKeyConfig & AuthOriginRuntimeConfig,
  replay: DpopConsumerReplayPort,
  now: Date = new Date(),
): Effect.fn.Return<DpopConsumerAuthentication> {
  const authentication = yield* authenticateSharedDpopConsumerRequest(request, {
    policy: WIKI_APPLAUSE_CONSUMER_POLICY,
    tokenConfig: config,
    publicOrigin: config.authOrigin,
    replay,
    clock: { now: () => now },
  });
  if (authentication.kind !== 'unavailable') return authentication;
  const { cause } = authentication;
  return { kind: 'unavailable', stage: cause.stage, reason: cause.reason, cause };
});
