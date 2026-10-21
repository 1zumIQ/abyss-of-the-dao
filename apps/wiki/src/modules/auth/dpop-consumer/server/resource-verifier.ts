import 'server-only';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';
import {
  authenticateDpopConsumerRequest as authenticateSharedDpopConsumerRequest,
} from '@daoyuan/auth/server/dpop-consumer';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import type { DpopSecurityRepository } from './dpop-security-repository';
import { matchConsumerPolicyResource } from './consumer-policy';

type DpopVerifierConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  authOrigin: string;
}>;

export type DpopSecurityFailure = Readonly<{
  stage: 'auth-replay-store' | 'auth-rate-limit';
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
  | { kind: 'rate-limited'; retryAfterSeconds: number }
  | ({ kind: 'unavailable' } & DpopSecurityFailure);

export async function authenticateDpopConsumerRequest(
  request: Request,
  config: DpopVerifierConfig,
  repository: DpopSecurityRepository,
  now = new Date(),
): Promise<DpopConsumerAuthentication> {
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
  let replayFailureReason: DpopSecurityFailure['reason'] = 'store-unavailable';
  const authentication = await authenticateSharedDpopConsumerRequest(request, {
    policy,
    tokenConfig: config,
    publicOrigin: config.authOrigin,
    replay: {
      async claimProof(claim) {
        try {
          return await repository.claimProof(
            claim.policyId,
            claim.jkt,
            claim.proofId,
            claim.ttlSeconds,
          );
        } catch (error) {
          replayFailureReason = securityFailureReason(error);
          throw error;
        }
      },
    },
    clock: { now: () => now },
  });
  if (authentication.kind === 'unavailable') {
    return { kind: 'unavailable', stage: 'auth-replay-store', reason: replayFailureReason, cause: authentication.cause };
  }
  if (authentication.kind !== 'authenticated') return authentication;

  let rate;
  try {
    rate = await repository.consumeRequest(
      policy.id,
      authentication.subject,
      policy.rateLimit.maxRequests,
      policy.rateLimit.windowSeconds,
    );
  } catch (error) {
    return { kind: 'unavailable', stage: 'auth-rate-limit', reason: securityFailureReason(error), cause: error };
  }
  if (!rate.allowed) {
    return {
      kind: 'rate-limited',
      retryAfterSeconds: Math.max(1, rate.retryAfterSeconds),
    };
  }
  return {
    kind: 'authenticated',
    subject: authentication.subject,
    policyId: authentication.policyId,
  };
}
