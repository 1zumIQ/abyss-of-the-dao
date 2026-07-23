import 'server-only';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  matchesDpopConsumerResource,
  type DpopConsumerPolicy,
} from '@daoyuan/auth/server/dpop-consumer';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';

export type ConsumerPolicy = DpopConsumerPolicy;
export { WIKI_APPLAUSE_CONSUMER_POLICY };

/**
 * DPoP v1 keeps only applause reachable until the v2 grant exchange and
 * browser credential transaction are installed. The policy value itself is
 * already owned by the shared server export.
 */
export function getConsumerPolicy(policyId: ConsumerPolicyId): ConsumerPolicy {
  if (policyId !== WIKI_APPLAUSE_CONSUMER_POLICY_ID) {
    throw new Error('DPoP consumer policy unavailable');
  }
  return WIKI_APPLAUSE_CONSUMER_POLICY;
}

export function matchConsumerPolicyResource(
  method: string,
  pathWithQuery: string,
): ConsumerPolicy | null {
  return matchesDpopConsumerResource(
    WIKI_APPLAUSE_CONSUMER_POLICY,
    method,
    pathWithQuery,
  )
    ? WIKI_APPLAUSE_CONSUMER_POLICY
    : null;
}
