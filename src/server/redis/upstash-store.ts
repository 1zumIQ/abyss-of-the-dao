import 'server-only';

import { Redis } from '@upstash/redis';
import { createRedisOperationDeadline } from './operation-deadline';
import { createRedisScriptExecutor } from './script-executor';
import type { RedisStore } from './store';

export type UpstashRedisStoreConfig = {
  url: string;
  token: string;
  operationDeadlineMs: number;
};

type UpstashRedisClient = Pick<Redis, 'hmget' | 'createScript'>;
type RunRedisOperation = <T>(operation: () => Promise<T>) => Promise<T>;

export function createUpstashRedisStoreFromClient(
  redis: UpstashRedisClient,
  runOperation: RunRedisOperation = (operation) => operation(),
): RedisStore {
  return {
    hmget<T extends Record<string, unknown>>(key: string, ...fields: string[]) {
      return runOperation(() => redis.hmget<T>(key, ...fields));
    },
    createScript(source) {
      const executor = createRedisScriptExecutor(redis, source);
      return {
        execute(keys, args) {
          return runOperation(() => executor.execute(keys, args));
        },
      };
    },
  };
}

export function createUpstashRedisStore(config: UpstashRedisStoreConfig): RedisStore {
  const deadline = createRedisOperationDeadline(config.operationDeadlineMs);
  const redis = new Redis({
    url: config.url,
    token: config.token,
    retry: { retries: 0 },
    signal: deadline.signal,
    enableAutoPipelining: false,
    enableTelemetry: false,
  });

  return createUpstashRedisStoreFromClient(redis, deadline.run);
}
