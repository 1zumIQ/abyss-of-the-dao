import 'server-only';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';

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

export const SYSTEM_DPOP_CONSUMER_CLOCK: DpopConsumerClockPort = Object.freeze({
  now: () => new Date(),
});
