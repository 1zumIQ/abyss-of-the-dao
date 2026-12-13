import 'server-only';

import type {
  DpopTokenExchangeError,
  DpopTokenExchangeRequest,
  DpopTokenExchangeSuccess,
} from '@daoyuan/auth/contracts';
import {
  getDpopConsumerPolicy,
  verifyDpopGrant,
  verifyDpopGrantExchangeProof,
  type DpopConsumerReplayPort,
} from '@daoyuan/auth/server/dpop-consumer';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import type { SiteRequestLimiter } from '@daoyuan/redis/server';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { mintDpopConsumerAccessToken } from './access-token';

const MAX_DPOP_PROOF_CHARS = 8_192;

type DpopTokenExchangeConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  authOrigin: string;
}>;

export type DpopTokenExchangeResult =
  | Readonly<{
      kind: 'success';
      value: DpopTokenExchangeSuccess;
    }>
  | Readonly<{
      kind: 'error';
      error: DpopTokenExchangeError;
      cause?: unknown;
      retryAfterSeconds?: number;
    }>;

function readDpopProof(request: Request): string | null {
  const proof = request.headers.get('dpop');
  return (
    proof
    && proof.length <= MAX_DPOP_PROOF_CHARS
    && !proof.includes(',')
  )
    ? proof
    : null;
}

export const exchangeDpopConsumerToken = Effect.fn('auth.exchange-dpop-consumer-token')(function* (
  request: Request,
  input: DpopTokenExchangeRequest,
  config: DpopTokenExchangeConfig,
  { replay, admitSiteRequest }: Readonly<{
    replay: DpopConsumerReplayPort;
    admitSiteRequest: SiteRequestLimiter;
  }>,
  now: Date = new Date(),
): Effect.fn.Return<DpopTokenExchangeResult, unknown> {
  const proof = readDpopProof(request);
  if (!proof) return { kind: 'error', error: 'invalid-dpop-proof' };

  const grant = yield* verifyDpopGrant(
    input.grant,
    config,
    { now: () => now },
  );
  if (!grant) return { kind: 'error', error: 'reauth-required' };

  const policy = getDpopConsumerPolicy(input.consumerPolicyId);

  const proofVerification = yield* verifyDpopGrantExchangeProof({
    proof,
    requestUrl: request.url,
    expectedJkt: grant.jkt,
    publicOrigin: config.authOrigin,
    policy,
    replay,
    clock: { now: () => now },
  });
  if (proofVerification.kind === 'unavailable') {
    return { kind: 'error', error: 'service-unavailable', cause: proofVerification.cause };
  }
  if (proofVerification.kind === 'invalid') {
    return { kind: 'error', error: 'invalid-dpop-proof' };
  }
  if (!grant.consumerPolicyIds.includes(input.consumerPolicyId)) {
    return { kind: 'error', error: 'consumer-not-authorized' };
  }

  const admitted = yield* Effect.result(portStep(() => admitSiteRequest(grant.subject)));
  if (admitted._tag === 'Failure') {
    return { kind: 'error', error: 'service-unavailable', cause: admitted.failure };
  }
  const rateLimit = admitted.success;
  if (!rateLimit.allowed) {
    return {
      kind: 'error',
      error: 'rate-limited',
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    };
  }

  const token = yield* mintDpopConsumerAccessToken(
    policy,
    grant.subject,
    grant.jkt,
    grant.legalVersion,
    config,
    now,
  );
  return {
    kind: 'success',
    value: {
      consumerPolicyId: policy.id,
      tokenType: 'DPoP',
      ...token,
    },
  };
});
