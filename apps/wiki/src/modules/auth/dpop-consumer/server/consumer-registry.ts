import 'server-only';

import {
  DPOP_CONSUMER_POLICIES,
  getDpopConsumerPolicy,
  type DpopConsumerPolicy,
} from '@daoyuan/auth/server/dpop-consumer';
import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';

/**
 * Wiki owns the global OAuth/grant registry composition. The policy values
 * remain the immutable definitions exported by Shared Auth.
 */
export const DPOP_PERSISTENT_CONSUMER_POLICY_IDS = Object.freeze(
  (Object.keys(DPOP_CONSUMER_POLICIES) as ConsumerPolicyId[]).sort(),
);

export function getPersistentDpopConsumerPolicy(
  policyId: ConsumerPolicyId,
): DpopConsumerPolicy | null {
  return DPOP_PERSISTENT_CONSUMER_POLICY_IDS.includes(policyId)
    ? getDpopConsumerPolicy(policyId)
    : null;
}
