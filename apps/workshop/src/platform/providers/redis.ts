import 'server-only';

import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStore, type RedisStore, type UpstashRedisStoreConfig } from '@daoyuan/redis/server';

export function readWorkshopRedisConfig(
  environment: Readonly<Record<string, string | undefined>>,
): UpstashRedisStoreConfig {
  return {
    ...requireRedisRestConfig(environment),
    failurePhasePrefix: 'workshop.redis',
    operationDeadlineMs: 10_000,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
  };
}

let artifactRedis: Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  store: RedisStore;
}> | undefined;

/** Count scripts decode their own JSON; replay only needs the raw SET result. */
export function getWorkshopArtifactRedisStore(
  environment: Readonly<Record<string, string | undefined>>,
): RedisStore {
  if (artifactRedis?.environment !== environment) {
    artifactRedis = {
      environment,
      store: createUpstashRedisStore({
        ...readWorkshopRedisConfig(environment),
        automaticDeserialization: false,
      }),
    };
  }
  return artifactRedis.store;
}
