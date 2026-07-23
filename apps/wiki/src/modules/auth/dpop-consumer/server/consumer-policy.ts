import 'server-only';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';

export type ConsumerPolicy = Readonly<{
  id: ConsumerPolicyId;
  audience: string;
  scope: string;
  attemptTtlSeconds: number;
  tokenTtlSeconds: number;
  proofMaxAgeSeconds: number;
  proofClockSkewSeconds: number;
  resources: readonly Readonly<{
    method: 'GET' | 'HEAD' | 'POST';
    path: string;
  }>[];
  quota: Readonly<{
    accountDaily: number;
    characterDaily: number;
    maxBatchDelta: number;
  }>;
  rateLimit: Readonly<{
    maxRequests: number;
    windowSeconds: number;
  }>;
}>;

export const WIKI_APPLAUSE_CONSUMER_POLICY = Object.freeze({
  id: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  audience: 'urn:daoyuan:wiki:applause:v1',
  scope: 'applause:quota:read applause:write',
  attemptTtlSeconds: 5 * 60,
  tokenTtlSeconds: 5 * 60,
  proofMaxAgeSeconds: 60,
  proofClockSkewSeconds: 5,
  resources: Object.freeze([
    Object.freeze({ method: 'POST', path: '/api/v1/characters/applause' }),
    Object.freeze({ method: 'GET', path: '/api/v1/characters/applause/quota' }),
    Object.freeze({ method: 'HEAD', path: '/api/v1/characters/applause/quota' }),
  ]),
  quota: Object.freeze({
    accountDaily: 200,
    characterDaily: 80,
    maxBatchDelta: 100,
  }),
  rateLimit: Object.freeze({
    maxRequests: 120,
    windowSeconds: 60,
  }),
} as const satisfies ConsumerPolicy);

const CONSUMER_POLICIES: Readonly<Record<ConsumerPolicyId, ConsumerPolicy>> = Object.freeze({
  [WIKI_APPLAUSE_CONSUMER_POLICY_ID]: WIKI_APPLAUSE_CONSUMER_POLICY,
});

export function getConsumerPolicy(policyId: ConsumerPolicyId): ConsumerPolicy {
  return CONSUMER_POLICIES[policyId];
}

export function matchConsumerPolicyResource(
  method: string,
  pathWithQuery: string,
): ConsumerPolicy | null {
  let pathname: string;
  try {
    pathname = new URL(pathWithQuery, 'https://daoyuan.invalid').pathname;
  } catch {
    return null;
  }
  const normalizedMethod = method.toUpperCase();
  return WIKI_APPLAUSE_CONSUMER_POLICY.resources.some(
    (resource) => resource.method === normalizedMethod && resource.path === pathname,
  )
    ? WIKI_APPLAUSE_CONSUMER_POLICY
    : null;
}
