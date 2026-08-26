import 'server-only';

import type {
  DpopTokenExchangeError,
  DpopTokenExchangeRequest,
  DpopTokenExchangeSuccess,
} from '@daoyuan/auth/contracts';
import {
  verifyDpopGrant,
  verifyDpopGrantExchangeProof,
} from '@daoyuan/auth/server/dpop-consumer';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import { mintDpopConsumerAccessToken } from './access-token';
import { getPersistentDpopConsumerPolicy } from './consumer-registry';
import type { DpopSecurityRepository } from './dpop-security-repository';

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

export async function exchangeDpopConsumerToken(
  request: Request,
  input: DpopTokenExchangeRequest,
  config: DpopTokenExchangeConfig,
  repository: DpopSecurityRepository,
  now = new Date(),
): Promise<DpopTokenExchangeResult> {
  const proof = readDpopProof(request);
  if (!proof) return { kind: 'error', error: 'invalid-dpop-proof' };

  const grant = await verifyDpopGrant(
    input.grant,
    config,
    { now: () => now },
  );
  if (!grant) return { kind: 'error', error: 'reauth-required' };

  const policy = getPersistentDpopConsumerPolicy(input.consumerPolicyId);
  if (!policy) return { kind: 'error', error: 'consumer-not-authorized' };

  const proofVerification = await verifyDpopGrantExchangeProof({
    proof,
    requestUrl: request.url,
    expectedJkt: grant.jkt,
    publicOrigin: config.authOrigin,
    policy,
    replay: {
      claimProof: (claim) => repository.claimProof(
        claim.policyId,
        claim.jkt,
        claim.proofId,
        claim.ttlSeconds,
      ),
    },
    clock: { now: () => now },
  });
  if (proofVerification.kind === 'unavailable') {
    return { kind: 'error', error: 'service-unavailable' };
  }
  if (proofVerification.kind === 'invalid') {
    return { kind: 'error', error: 'invalid-dpop-proof' };
  }
  if (!grant.consumerPolicyIds.includes(input.consumerPolicyId)) {
    return { kind: 'error', error: 'consumer-not-authorized' };
  }

  let rateLimit;
  try {
    rateLimit = await repository.consumeExchange(
      policy.id,
      grant.subject,
      policy.rateLimit.maxRequests,
      policy.rateLimit.windowSeconds,
    );
  } catch {
    return { kind: 'error', error: 'service-unavailable' };
  }
  if (!rateLimit.allowed) {
    return {
      kind: 'error',
      error: 'rate-limited',
      retryAfterSeconds: Math.max(1, rateLimit.retryAfterSeconds),
    };
  }

  const token = await mintDpopConsumerAccessToken(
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
}
