import { z } from 'zod';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import type { RegistryPublicCacheScope } from './public-cache-policy';

/** Optional GET header for a request-scoped refresh. */
export const REGISTRY_CONSUMER_CACHE_REFRESH_HEADER = 'X-DaoYuan-Registry-Cache-Refresh';

/** Bounds the request IDs carried by one refresh header. */
export const REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS = 5;

const registryConsumerCacheRefreshTargetSchema = z.object({
  kind: z.literal('requests'),
  requestIds: z.array(z.uuidv7()).min(1).max(REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS),
});

export const registryConsumerCacheRefreshCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: registryConsumerCacheRefreshTargetSchema,
});

export type RegistryConsumerCacheRefreshTarget = z.infer<typeof registryConsumerCacheRefreshTargetSchema>;

/** A request-owned plan, rebuilt from durable mutation identity on every refresh/retry. */
export type RegistryConsumerCacheInvalidation =
  | Readonly<{ kind: 'all' }>
  | Readonly<{ kind: 'none' }>
  | Readonly<{
      kind: 'scoped';
      /** Canonical public page paths, including each affected historical release. */
      pagePaths: readonly string[];
      apiScopes: readonly RegistryPublicCacheScope[];
    }>;
