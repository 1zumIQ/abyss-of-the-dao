import 'server-only';

import { Redis, type RedisConfigNodejs } from '@upstash/redis';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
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
type UpstashRedisReadinessClient = Readonly<{
  ping(): Promise<unknown>;
}>;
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
    get(key: string) {
      return runFailurePhase('wiki.redis.get', () => runOperation(() => redis.get<unknown>(key)));
    },
    async setIfAbsentWithExpiry(key: string, value: unknown, expiry: RedisExpiry) {
      const options = toUpstashSetOptions(expiry);
      const result = await runFailurePhase('wiki.redis.set', () => runOperation(() => redis.set(key, value, options)));
      return result === 'OK';
    },
    getAndDelete(key: string) {
      return runFailurePhase('wiki.redis.getdel', () => runOperation(() => redis.getdel<unknown>(key)));
    },
    hmget(key: string, ...fields: string[]) {
      return runFailurePhase('wiki.redis.hmget', () => runOperation(() => redis.hmget<Record<string, unknown>>(key, ...fields)));
    },
    createScript(source) {
      const executor = createRedisScriptExecutor(redis, source);
      return {
        execute(keys, args) {
          return runFailurePhase('wiki.redis.script', () => runOperation(() => executor.execute(keys, args)));
        },
      };
    },
  };
}

function createUpstashRedisRuntime(config: UpstashRedisStoreConfig): Readonly<{
  redis: Redis;
  runOperation: RunRedisOperation;
}> {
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

  return Object.freeze({
    redis: new Redis(redisConfig),
    runOperation: deadline ? deadline.run : (operation) => operation(),
  });
}

export async function probeUpstashRedisReadinessFromClient(
  redis: UpstashRedisReadinessClient,
  runOperation: RunRedisOperation = (operation) => operation(),
): Promise<void> {
  await runFailurePhase('wiki.redis.ping', async () => {
    const response = await runOperation(() => redis.ping());
    if (response !== 'PONG') throw new Error('Redis readiness response is invalid');
  });
}

export async function probeUpstashRedisReadiness(
  config: UpstashRedisStoreConfig,
): Promise<void> {
  const runtime = createUpstashRedisRuntime(config);
  await probeUpstashRedisReadinessFromClient(
    runtime.redis,
    runtime.runOperation,
  );
}

export function createUpstashRedisStore(config: UpstashRedisStoreConfig): RedisStore {
  const runtime = createUpstashRedisRuntime(config);
  return createUpstashRedisStoreFromClient(
    runtime.redis,
    runtime.runOperation,
  );
}

export function createWikiRedisStore(
  config: RedisRestConfig,
  operationDeadlineMs: number,
): RedisStore {
  return createUpstashRedisStore({
    ...config,
    operationDeadlineMs,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
}
