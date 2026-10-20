import 'server-only';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  matchesDpopConsumerResource,
  type DpopConsumerPolicy,
} from '@daoyuan/auth/server/dpop-consumer';

export type ConsumerPolicy = DpopConsumerPolicy;
export { WIKI_APPLAUSE_CONSUMER_POLICY };

/**
 * Wiki's resource registry deliberately exposes only applause. The OAuth
 * grant registry is composed separately and may authorize policies whose
 * protected resources belong to another delivery unit.
 */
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
