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

/** Repository binding: one operation deadline, no retries or pipelining. */
export function createWikiRedisStore(
  config: RedisRestConfig,
  operationDeadlineMs: number,
  options: Pick<WikiRedisStoreOptions, 'runner'> = {},
): RedisStore {
  return createWikiRedisStoreWithPolicy(config, {
    ...options,
    operationDeadlineMs,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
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
  options: WikiRedisStoreOptions,
): Promise<void> {
  return probeUpstashRedisReadiness({
    ...config,
    ...options,
    failurePhasePrefix: WIKI_REDIS_FAILURE_PHASE_PREFIX,
  });
}
