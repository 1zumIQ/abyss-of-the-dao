import 'server-only';

import { Redis, type RedisConfigNodejs } from '@upstash/redis';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import type { RedisRestConfig } from '@daoyuan/redis/config';
import type { RedisExpiry } from '../contracts/redis-string-store';
import { createRedisOperationDeadline } from '../operation-deadline';
import type { RedisStore } from '../redis-store';
import { redactCommandEcho } from './command-echo';
import { createRedisScriptExecutor } from './script-executor';

type UpstashRedisRuntimeConfig = RedisRestConfig & {
  operationDeadlineMs?: number;
  retry?: RedisConfigNodejs['retry'];
  automaticDeserialization?: boolean;
  enableAutoPipelining?: boolean;
  enableTelemetry?: boolean;
  /** Runs the operation deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
};

export type UpstashRedisStoreConfig = UpstashRedisRuntimeConfig & UpstashRedisClientOptions;

type UpstashRedisClient = Pick<Redis, 'get' | 'set' | 'getdel' | 'hmget' | 'createScript'>;
type UpstashRedisReadinessClient = Readonly<{
  ping(): Promise<unknown>;
}>;
type RunRedisOperation = <T>(operation: () => Promise<T>) => Promise<T>;

export type UpstashRedisClientOptions = Readonly<{
  /**
   * Caller-owned diagnostic namespace; commands record `<prefix>.get`,
   * `.set`, `.getdel`, `.hmget`, `.script` and `.ping` failure phases, and
   * that label replaces any command or response echo in their errors.
   */
  failurePhasePrefix: string;
  runOperation?: RunRedisOperation;
}>;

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

/** Runs one command under its failure phase; its errors leave without command echoes. */
function runCommand<T>(
  operation: string,
  runOperation: RunRedisOperation,
  command: () => Promise<T>,
): Promise<T> {
  return runFailurePhase(operation, () => runOperation(command).catch((error: unknown) => {
    throw redactCommandEcho(error, operation);
  }));
}

export function createUpstashRedisStoreFromClient(
  redis: UpstashRedisClient,
  {
    failurePhasePrefix: phase,
    runOperation = (operation) => operation(),
  }: UpstashRedisClientOptions,
): RedisStore {
  return {
    runOperation,
    get(key: string) {
      return runCommand(`${phase}.get`, runOperation, () => redis.get<unknown>(key));
    },
    async setIfAbsentWithExpiry(key: string, value: unknown, expiry: RedisExpiry) {
      const options = toUpstashSetOptions(expiry);
      return runCommand(`${phase}.set`, runOperation, async () => {
        const result = await redis.set(key, value, options);
        if (result !== 'OK' && result !== null) {
          throw new TypeError('Redis SET NX returned an invalid result');
        }
        return result === 'OK';
      });
    },
    getAndDelete(key: string) {
      return runCommand(`${phase}.getdel`, runOperation, () => redis.getdel<unknown>(key));
    },
    hmget(key: string, ...fields: string[]) {
      return runCommand(`${phase}.hmget`, runOperation, () => redis.hmget<Record<string, unknown>>(key, ...fields));
    },
    createScript(source) {
      const executor = createRedisScriptExecutor(redis, source);
      return {
        execute(keys, args) {
          return runCommand(`${phase}.script`, runOperation, () => executor.execute(keys, args));
        },
      };
    },
  };
}

export function createUpstashRedisRuntime(
  config: UpstashRedisRuntimeConfig & Partial<Pick<UpstashRedisClientOptions, 'failurePhasePrefix'>>,
): Readonly<{
  redis: Redis;
  runOperation: RunRedisOperation;
}> {
  const deadline = config.operationDeadlineMs === undefined
    ? null
    : createRedisOperationDeadline(config.operationDeadlineMs, {
      ...(config.failurePhasePrefix === undefined ? {} : { operation: config.failurePhasePrefix }),
      ...(config.runner === undefined ? {} : { runner: config.runner }),
    });
  const redisConfig: RedisConfigNodejs = {
    url: config.url,
    token: config.token,
  };

  if (config.retry !== undefined) redisConfig.retry = config.retry;
  if (config.automaticDeserialization !== undefined) {
    redisConfig.automaticDeserialization = config.automaticDeserialization;
  }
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
  {
    failurePhasePrefix: phase,
    runOperation = (operation) => operation(),
  }: UpstashRedisClientOptions,
): Promise<void> {
  const operation = `${phase}.ping`;
  await runFailurePhase(operation, async () => {
    const response = await runOperation(() => redis.ping()).catch((error: unknown) => {
      throw redactCommandEcho(error, operation);
    });
    if (response !== 'PONG') throw new Error('Redis readiness response is invalid');
  });
}

export async function probeUpstashRedisReadiness(
  config: UpstashRedisStoreConfig,
): Promise<void> {
  const runtime = createUpstashRedisRuntime(config);
  await probeUpstashRedisReadinessFromClient(runtime.redis, {
    failurePhasePrefix: config.failurePhasePrefix,
    runOperation: runtime.runOperation,
  });
}

export function createUpstashRedisStore(config: UpstashRedisStoreConfig): RedisStore {
  const runtime = createUpstashRedisRuntime(config);
  return createUpstashRedisStoreFromClient(runtime.redis, {
    failurePhasePrefix: config.failurePhasePrefix,
    runOperation: runtime.runOperation,
  });
}
