import { z } from 'zod';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import type { RegistryPublicCacheScope } from './public-cache-policy';

/** Optional additive GET header: older receivers safely perform their existing full refresh. */
export const REGISTRY_CONSUMER_CACHE_REFRESH_HEADER = 'X-DaoYuan-Registry-Cache-Refresh';

/** Bounds one header; a scheduled initial drain's committed requests must fit. */
export const REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS = 5;

const registryConsumerCacheRefreshTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('requests'),
    requestIds: z.array(z.uuidv7()).min(1).max(REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS),
  }),
  z.object({ kind: z.literal('publication'), releasePublicationId: z.uuidv7(), attemptId: z.uuidv7() }),
]);

const registryConsumerCacheRefreshEnvelopeSchema = createEnvelopeSchema(1, registryConsumerCacheRefreshTargetSchema);

export const registryConsumerCacheRefreshCodec = createVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: registryConsumerCacheRefreshTargetSchema,
  persistedSchema: registryConsumerCacheRefreshEnvelopeSchema,
  migrate: persisted => persisted.data,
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
