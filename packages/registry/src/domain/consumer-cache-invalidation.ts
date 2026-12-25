import * as z from 'zod';

import type { RegistryPublicCacheScope } from './public-cache-policy';

/** Optional GET header for a request-scoped refresh. */
export const REGISTRY_CONSUMER_CACHE_REFRESH_HEADER = 'X-DaoYuan-Registry-Cache-Refresh';

/** Bounds the request IDs carried by one refresh header. */
export const REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS = 5;

/**
 * The header value is plain strict JSON without an Envelope: a value the
 * receiver cannot decode is rejected, and the caller then falls back to one
 * full refresh, so no shape needs a historical reader.
 */
const registryConsumerCacheRefreshTargetSchema = z.strictObject({
  kind: z.literal('requests'),
  requestIds: z.array(z.uuidv7()).min(1).max(REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS),
});

export type RegistryConsumerCacheRefreshTarget = z.infer<typeof registryConsumerCacheRefreshTargetSchema>;

export function encodeRegistryConsumerCacheRefreshHeader(
  target: RegistryConsumerCacheRefreshTarget,
): string {
  return JSON.stringify(registryConsumerCacheRefreshTargetSchema.parse(target));
}

/** The refresh target named by a header value, or null when it is not one. */
export function decodeRegistryConsumerCacheRefreshHeader(
  raw: string,
): RegistryConsumerCacheRefreshTarget | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  const target = registryConsumerCacheRefreshTargetSchema.safeParse(parsed);
  return target.success ? target.data : null;
}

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
