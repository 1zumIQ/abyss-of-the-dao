import 'server-only';

import type { RedisRestConfig } from '@daoyuan/redis/config';
import {
  createUpstashRedisStore,
  createUpstashRedisStoreFromClient,
  probeUpstashRedisReadiness,
  type RedisStore,
  type UpstashRedisStoreConfig,
} from '@daoyuan/redis/server';

/** Wiki Redis diagnostics keep their `wiki.redis.*` failure phases. */
const WIKI_REDIS_FAILURE_PHASE_PREFIX = 'wiki.redis';

type WikiRedisStoreOptions = Omit<UpstashRedisStoreConfig, keyof RedisRestConfig | 'failurePhasePrefix'>;

export function createWikiRedisStoreWithPolicy(
  config: RedisRestConfig,
  options: WikiRedisStoreOptions = {},
): RedisStore {
  return createUpstashRedisStore({
    ...config,
    ...options,
    failurePhasePrefix: WIKI_REDIS_FAILURE_PHASE_PREFIX,
  });
}

/** How the repositories use Redis, which the readiness probe exercises: one attempt, no pipelining, no telemetry. */
const WIKI_REDIS_CLIENT_POLICY = {
  retry: { retries: 0 },
  enableAutoPipelining: false,
  enableTelemetry: false,
} as const satisfies WikiRedisStoreOptions;

/** Repository binding: one operation deadline under the client policy. */
export function createWikiRedisStore(
  config: RedisRestConfig,
  operationDeadlineMs: number,
  options: Pick<WikiRedisStoreOptions, 'runner'> = {},
): RedisStore {
  return createWikiRedisStoreWithPolicy(config, {
    ...options,
    ...WIKI_REDIS_CLIENT_POLICY,
    operationDeadlineMs,
  });
}

export function createWikiRedisStoreFromClient(
  redis: Parameters<typeof createUpstashRedisStoreFromClient>[0],
): RedisStore {
  return createUpstashRedisStoreFromClient(redis, {
    failurePhasePrefix: WIKI_REDIS_FAILURE_PHASE_PREFIX,
  });
}

export function probeWikiRedisReadiness(
  config: RedisRestConfig,
  operationDeadlineMs: number,
): Promise<void> {
  return probeUpstashRedisReadiness({
    ...config,
    ...WIKI_REDIS_CLIENT_POLICY,
    operationDeadlineMs,
    failurePhasePrefix: WIKI_REDIS_FAILURE_PHASE_PREFIX,
  });
}
