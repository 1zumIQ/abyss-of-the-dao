import 'server-only';

import { Redis, type RedisConfigNodejs } from '@upstash/redis';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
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

/** Redis answered a command with a value its protocol does not allow; the value is not kept. */
class RedisReplyInvalid extends Data.TaggedError('RedisReplyInvalid')<{
  readonly reason: 'invalid-set-reply' | 'invalid-ping-reply';
}> {
  readonly component = 'redis';
  override readonly message = `Redis answered with an ${this.reason.replaceAll('-', ' ')}`;
}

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

/**
 * One command under its failure phase; its errors leave without command
 * echoes. `check` validates the reply inside the phase.
 */
function commandStep<T, A = T>(
  operation: string,
  runOperation: RunRedisOperation,
  command: () => Promise<T>,
  check: (reply: T) => Effect.Effect<A, unknown> = (reply) => Effect.succeed(reply as unknown as A),
): Effect.Effect<A, unknown> {
  return portStep(() => runOperation(command)).pipe(
    Effect.flatMap(check),
    Effect.mapError((error) => redactCommandEcho(error, operation)),
    withFailurePhase(operation),
  );
}

function runCommand<T>(operation: string, runOperation: RunRedisOperation, command: () => Promise<T>): Promise<T> {
  return runPromise(commandStep(operation, runOperation, command));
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
    setIfAbsentWithExpiry(key: string, value: unknown, expiry: RedisExpiry) {
      return runPromise(Effect.suspend(() => {
        const options = toUpstashSetOptions(expiry);
        return commandStep(`${phase}.set`, runOperation, () => redis.set(key, value, options), (result) => (
          result === 'OK' || result === null
            ? Effect.succeed(result === 'OK')
            : Effect.fail(new RedisReplyInvalid({ reason: 'invalid-set-reply' }))
        ));
      }));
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

function readinessProbe(
  redis: UpstashRedisReadinessClient,
  { failurePhasePrefix: phase, runOperation = (operation) => operation() }: UpstashRedisClientOptions,
): Effect.Effect<void, unknown> {
  return commandStep(`${phase}.ping`, runOperation, () => redis.ping(), (response) => (
    response === 'PONG' ? Effect.void : Effect.fail(new RedisReplyInvalid({ reason: 'invalid-ping-reply' }))
  ));
}

export function probeUpstashRedisReadinessFromClient(
  redis: UpstashRedisReadinessClient,
  options: UpstashRedisClientOptions,
): Promise<void> {
  return runPromise(readinessProbe(redis, options));
}

export function probeUpstashRedisReadiness(
  config: UpstashRedisStoreConfig,
): Promise<void> {
  return runPromise(Effect.suspend(() => {
    const runtime = createUpstashRedisRuntime(config);
    return readinessProbe(runtime.redis, {
      failurePhasePrefix: config.failurePhasePrefix,
      runOperation: runtime.runOperation,
    });
  }));
}

export function createUpstashRedisStore(config: UpstashRedisStoreConfig): RedisStore {
  const runtime = createUpstashRedisRuntime(config);
  return createUpstashRedisStoreFromClient(runtime.redis, {
    failurePhasePrefix: config.failurePhasePrefix,
    runOperation: runtime.runOperation,
  });
}
