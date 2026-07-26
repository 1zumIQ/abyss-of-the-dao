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

export type DpopConsumerAuthentication =
  | {
      kind: 'authenticated';
      subject: string;
      policyId: ConsumerPolicyId;
    }
  | { kind: 'unauthorized' }
  | { kind: 'rate-limited'; retryAfterSeconds: number }
  | { kind: 'unavailable' };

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
  const authentication = await authenticateSharedDpopConsumerRequest(request, {
    policy,
    tokenConfig: config,
    publicOrigin: config.authOrigin,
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
  if (authentication.kind !== 'authenticated') return authentication;

  let rate;
  try {
    rate = await repository.consumeRequest(
      policy.id,
      authentication.subject,
      policy.rateLimit.maxRequests,
      policy.rateLimit.windowSeconds,
    );
  } catch {
    return { kind: 'unavailable' };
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
