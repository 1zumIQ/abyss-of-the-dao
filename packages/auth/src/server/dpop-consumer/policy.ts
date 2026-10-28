import 'server-only';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  DPOP_ACCESS_TOKEN_TTL_SECONDS,
  DPOP_GRANT_TTL_SECONDS,
  consumerPolicyIdSchema,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import { z } from 'zod';

export const DPOP_CONSUMER_POLICY_SCHEMA_VERSION = 1 as const;
export { DPOP_ACCESS_TOKEN_TTL_SECONDS, DPOP_GRANT_TTL_SECONDS };
export const DPOP_PROOF_MAX_AGE_SECONDS = 60;
export const DPOP_PROOF_CLOCK_SKEW_SECONDS = 5;
export const DPOP_PROOF_REPLAY_TTL_SECONDS =
  DPOP_PROOF_MAX_AGE_SECONDS + 2 * DPOP_PROOF_CLOCK_SKEW_SECONDS + 1;

const consumerResourceSchema = z.strictObject({
  method: z.enum(['GET', 'HEAD', 'POST']),
  pathTemplate: z.string().regex(/^\/(?:[A-Za-z0-9._~-]+|:[A-Za-z][A-Za-z0-9]*)(?:\/(?:[A-Za-z0-9._~-]+|:[A-Za-z][A-Za-z0-9]*))*$/u),
  query: z.enum(['forbidden', 'resource-defined']),
});

const applauseQuotaSchema = z.strictObject({
  accountDaily: z.number().int().positive(),
  characterDaily: z.number().int().positive(),
  maxBatchDelta: z.number().int().positive(),
});

export const dpopConsumerPolicySchema = z.strictObject({
  schemaVersion: z.literal(DPOP_CONSUMER_POLICY_SCHEMA_VERSION),
  id: consumerPolicyIdSchema,
  accessClass: z.literal('consumer'),
  audience: z.string().min(1).max(256),
  scope: z.string().min(1).max(256),
  attemptTtlSeconds: z.number().int().positive(),
  grantTtlSeconds: z.number().int().positive(),
  tokenTtlSeconds: z.number().int().positive(),
  proofMaxAgeSeconds: z.number().int().positive(),
  proofClockSkewSeconds: z.number().int().nonnegative(),
  proofReplayTtlSeconds: z.number().int().positive(),
  resources: z.array(consumerResourceSchema).min(1).max(8),
  rateLimit: z.strictObject({
    maxRequests: z.number().int().positive(),
    windowSeconds: z.number().int().positive(),
  }),
  quota: applauseQuotaSchema.optional(),
});

export type DpopConsumerResource = z.infer<typeof consumerResourceSchema>;
export type DpopConsumerPolicy = z.infer<typeof dpopConsumerPolicySchema>;

function definePolicy<const Policy extends DpopConsumerPolicy>(
  input: Policy,
): Readonly<Policy> {
  dpopConsumerPolicySchema.parse(input);
  for (const resource of input.resources) Object.freeze(resource);
  Object.freeze(input.resources);
  Object.freeze(input.rateLimit);
  if (input.quota) Object.freeze(input.quota);
  return Object.freeze(input);
}

export const WIKI_APPLAUSE_CONSUMER_POLICY = definePolicy({
  schemaVersion: DPOP_CONSUMER_POLICY_SCHEMA_VERSION,
  id: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  accessClass: 'consumer',
  audience: 'urn:daoyuan:wiki:applause:v1',
  scope: 'applause:quota:read applause:write',
  attemptTtlSeconds: 5 * 60,
  grantTtlSeconds: DPOP_GRANT_TTL_SECONDS,
  tokenTtlSeconds: DPOP_ACCESS_TOKEN_TTL_SECONDS,
  proofMaxAgeSeconds: DPOP_PROOF_MAX_AGE_SECONDS,
  proofClockSkewSeconds: DPOP_PROOF_CLOCK_SKEW_SECONDS,
  proofReplayTtlSeconds: DPOP_PROOF_REPLAY_TTL_SECONDS,
  resources: [
    {
      method: 'POST',
      pathTemplate: '/api/v1/characters/applause',
      query: 'forbidden',
    },
    {
      method: 'GET',
      pathTemplate: '/api/v1/characters/applause/quota',
      query: 'resource-defined',
    },
    {
      method: 'HEAD',
      pathTemplate: '/api/v1/characters/applause/quota',
      query: 'resource-defined',
    },
  ],
  rateLimit: {
    maxRequests: 120,
    windowSeconds: 60,
  },
  quota: {
    accountDaily: 200,
    characterDaily: 80,
    maxBatchDelta: 100,
  },
} as const);

export const WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY = definePolicy({
  schemaVersion: DPOP_CONSUMER_POLICY_SCHEMA_VERSION,
  id: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  accessClass: 'consumer',
  audience: 'urn:daoyuan:workshop:artifact-download:v1',
  scope: 'workshop:artifact:read',
  attemptTtlSeconds: 5 * 60,
  grantTtlSeconds: DPOP_GRANT_TTL_SECONDS,
  tokenTtlSeconds: DPOP_ACCESS_TOKEN_TTL_SECONDS,
  proofMaxAgeSeconds: DPOP_PROOF_MAX_AGE_SECONDS,
  proofClockSkewSeconds: DPOP_PROOF_CLOCK_SKEW_SECONDS,
  proofReplayTtlSeconds: DPOP_PROOF_REPLAY_TTL_SECONDS,
  resources: [
    {
      method: 'GET',
      pathTemplate:
        '/workshop/api/registry/packages/:packageId/releases/:version/artifact',
      query: 'forbidden',
    },
    {
      method: 'HEAD',
      pathTemplate:
        '/workshop/api/registry/packages/:packageId/releases/:version/artifact',
      query: 'forbidden',
    },
    {
      method: 'GET',
      pathTemplate:
        '/workshop/api/registry/packages/:packageId/releases/:version/entries/:entryId/preview',
      query: 'forbidden',
    },
    {
      method: 'HEAD',
      pathTemplate:
        '/workshop/api/registry/packages/:packageId/releases/:version/entries/:entryId/preview',
      query: 'forbidden',
    },
    { method: 'GET', pathTemplate: '/workshop/api/registry/opening-directory', query: 'forbidden' },
    { method: 'HEAD', pathTemplate: '/workshop/api/registry/opening-directory', query: 'forbidden' },
  ],
  rateLimit: {
    maxRequests: 120,
    windowSeconds: 60,
  },
} as const);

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

function pathTemplateMatches(pathname: string, template: string): boolean {
  const pathnameSegments = pathname.split('/');
  const templateSegments = template.split('/');
  return pathnameSegments.length === templateSegments.length
    && templateSegments.every((segment, index) => (
      segment.startsWith(':')
        ? pathnameSegments[index].length > 0
        : pathnameSegments[index] === segment
    ));
}

export function matchesDpopConsumerResource(
  policy: DpopConsumerPolicy,
  method: string,
  pathWithQuery: string,
): boolean {
  let url: URL;
  try {
    url = new URL(pathWithQuery, 'https://daoyuan.invalid');
  } catch {
    return false;
  }
  if (
    url.origin !== 'https://daoyuan.invalid'
    || url.hash !== ''
    || `${url.pathname}${url.search}` !== pathWithQuery
  ) return false;
  const normalizedMethod = method.toUpperCase();
  return policy.resources.some((resource) => (
    resource.method === normalizedMethod
    && (resource.query === 'resource-defined' || url.search === '')
    && pathTemplateMatches(url.pathname, resource.pathTemplate)
  ));
}
