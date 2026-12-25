import 'server-only';

import { createHash } from 'node:crypto';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';

export type DpopConsumerClockPort = Readonly<{
  now(): Date;
}>;

export type DpopConsumerReplayClaim = Readonly<{
  policyId: ConsumerPolicyId;
  jkt: string;
  proofId: string;
  ttlSeconds: number;
}>;

export interface DpopConsumerReplayPort {
  claimProof(claim: DpopConsumerReplayClaim): Promise<boolean>;
}

export function createDpopProofReplayKey(
  environment: AuthEnvironment,
  { policyId, jkt, proofId }: DpopConsumerReplayClaim,
): string {
  const digest = createHash('sha256')
    .update(`${policyId}\0${jkt}\0${proofId}`, 'utf8')
    .digest('hex');
  return `daoyuan:auth:${environment}:dpop-proof:v1:${digest}`;
}

export const SYSTEM_DPOP_CONSUMER_CLOCK: DpopConsumerClockPort = Object.freeze({
  now: () => new Date(),
});
