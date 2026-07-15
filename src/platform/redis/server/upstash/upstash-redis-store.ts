import 'server-only';

import { Redis, type RedisConfigNodejs } from '@upstash/redis';
import type { RedisRestConfig } from '@/platform/redis';
import type { RedisExpiry } from '../contracts/redis-string-store';
import { createRedisOperationDeadline } from '../operation-deadline';
import type { RedisStore } from '../redis-store';
import { createRedisScriptExecutor } from './upstash-script-executor';

export type UpstashRedisStoreConfig = RedisRestConfig & {
  operationDeadlineMs?: number;
  retry?: RedisConfigNodejs['retry'];
  enableAutoPipelining?: boolean;
  enableTelemetry?: boolean;
};

type UpstashRedisClient = Pick<Redis, 'get' | 'set' | 'getdel' | 'hmget' | 'createScript'>;
type RunRedisOperation = <T>(operation: () => Promise<T>) => Promise<T>;

function validateExpiry(value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError('Redis expiry must be a positive integer');
  }
}

function toUpstashSetOptions(expiry: RedisExpiry):
  | { nx: true; ex: number }
  | { nx: true; px: number } {
  if (expiry.seconds !== undefined && expiry.milliseconds === undefined) {
    validateExpiry(expiry.seconds);
    return { nx: true, ex: expiry.seconds };
  }
  if (expiry.milliseconds !== undefined && expiry.seconds === undefined) {
    validateExpiry(expiry.milliseconds);
    return { nx: true, px: expiry.milliseconds };
  }
  throw new TypeError('Redis expiry must select exactly one unit');
}

export function createUpstashRedisStoreFromClient(
  redis: UpstashRedisClient,
  runOperation: RunRedisOperation = (operation) => operation(),
): RedisStore {
  return {
    get<T = unknown>(key: string) {
      return runOperation(() => redis.get<T>(key));
    },
    async setIfAbsentWithExpiry<T>(key: string, value: T, expiry: RedisExpiry) {
      const options = toUpstashSetOptions(expiry);
      const result = await runOperation(() => redis.set(key, value, options));
      return result === 'OK';
    },
    getAndDelete<T = unknown>(key: string) {
      return runOperation(() => redis.getdel<T>(key));
    },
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
  const deadline = config.operationDeadlineMs === undefined
    ? null
    : createRedisOperationDeadline(config.operationDeadlineMs);
  const redisConfig: RedisConfigNodejs = {
    url: config.url,
    token: config.token,
  };

  if (config.retry !== undefined) redisConfig.retry = config.retry;
  if (config.enableAutoPipelining !== undefined) {
    redisConfig.enableAutoPipelining = config.enableAutoPipelining;
  }
  if (config.enableTelemetry !== undefined) redisConfig.enableTelemetry = config.enableTelemetry;
  if (deadline) redisConfig.signal = deadline.signal;

  const redis = new Redis(redisConfig);
  return createUpstashRedisStoreFromClient(
    redis,
    deadline ? deadline.run : undefined,
  );
}
