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
 * Wiki's resource registry deliberately exposes only applause. The OAuth
 * grant registry is composed separately and may authorize policies whose
 * protected resources belong to another delivery unit.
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
