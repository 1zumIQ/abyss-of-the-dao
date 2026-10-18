import 'server-only';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';

export type DpopRateLimitResult = Readonly<{
  allowed: boolean;
  retryAfterSeconds: number;
}>;

export interface DpopSecurityRepository {
  claimProof(
    policyId: ConsumerPolicyId,
    jkt: string,
    proofId: string,
    ttlSeconds: number,
  ): Promise<boolean>;
  consumeRequest(
    policyId: ConsumerPolicyId,
    subject: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<DpopRateLimitResult>;
  consumeExchange(
    policyId: ConsumerPolicyId,
    subject: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<DpopRateLimitResult>;
}
