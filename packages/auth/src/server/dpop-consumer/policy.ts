import 'server-only';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  DPOP_ACCESS_TOKEN_TTL_SECONDS,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';

export const DPOP_PROOF_MAX_AGE_SECONDS = 60;
export const DPOP_PROOF_CLOCK_SKEW_SECONDS = 5;
export const DPOP_PROOF_REPLAY_TTL_SECONDS =
  DPOP_PROOF_MAX_AGE_SECONDS + 2 * DPOP_PROOF_CLOCK_SKEW_SECONDS + 1;

/** What the server fixes for one consumer; the requests it may make are `isDpopConsumerRequest`. */
export type DpopConsumerPolicy = Readonly<{
  id: ConsumerPolicyId;
  audience: string;
  scope: string;
  attemptTtlSeconds: number;
  tokenTtlSeconds: number;
  proofMaxAgeSeconds: number;
  proofClockSkewSeconds: number;
  proofReplayTtlSeconds: number;
}>;

/** Both consumers prove possession under the same time limits. */
const PROOF_LIFETIMES = {
  attemptTtlSeconds: 5 * 60,
  tokenTtlSeconds: DPOP_ACCESS_TOKEN_TTL_SECONDS,
  proofMaxAgeSeconds: DPOP_PROOF_MAX_AGE_SECONDS,
  proofClockSkewSeconds: DPOP_PROOF_CLOCK_SKEW_SECONDS,
  proofReplayTtlSeconds: DPOP_PROOF_REPLAY_TTL_SECONDS,
} as const;

export const WIKI_APPLAUSE_CONSUMER_POLICY = Object.freeze({
  ...PROOF_LIFETIMES,
  id: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  audience: 'urn:daoyuan:wiki:applause:v1',
  scope: 'applause:quota:read applause:write',
} as const satisfies DpopConsumerPolicy);

export const WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY = Object.freeze({
  ...PROOF_LIFETIMES,
  id: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  audience: 'urn:daoyuan:workshop:artifact-download:v1',
  scope: 'workshop:artifact:read',
} as const satisfies DpopConsumerPolicy);

export const DPOP_CONSUMER_POLICIES: Readonly<
  Record<ConsumerPolicyId, DpopConsumerPolicy>
> = Object.freeze({
  [WIKI_APPLAUSE_CONSUMER_POLICY_ID]: WIKI_APPLAUSE_CONSUMER_POLICY,
  [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID]:
    WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
});

export function getDpopConsumerPolicy(
  policyId: ConsumerPolicyId,
): DpopConsumerPolicy {
  return DPOP_CONSUMER_POLICIES[policyId];
}
