import 'server-only';

import { createHash } from 'node:crypto';

import {
  consumerPolicyIdSchema,
  dpopJwkThumbprintSchema,
  dpopProofIdSchema,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import { runtimeEnvironmentSchema } from '@daoyuan/schema/runtime-environment';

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
  claim: DpopConsumerReplayClaim,
): string {
  const parsedEnvironment = runtimeEnvironmentSchema.parse(environment);
  const policyId = consumerPolicyIdSchema.parse(claim.policyId);
  const jkt = dpopJwkThumbprintSchema.parse(claim.jkt);
  const proofId = dpopProofIdSchema.parse(claim.proofId);
  const digest = createHash('sha256')
    .update(`${policyId}\0${jkt}\0${proofId}`, 'utf8')
    .digest('hex');
  return `daoyuan:auth:${parsedEnvironment}:dpop-proof:v1:${digest}`;
}

export const SYSTEM_DPOP_CONSUMER_CLOCK: DpopConsumerClockPort = Object.freeze({
  now: () => new Date(),
});
