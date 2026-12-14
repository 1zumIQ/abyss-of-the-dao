import 'server-only';

import { errors, type Redis } from '@upstash/redis';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { RedisScriptExecutor } from '../contracts/redis-script-runner';

export function isExplicitNoScriptError(error: unknown): boolean {
  return error instanceof errors.UpstashError
    && /^(?:Command failed:\s*)?NOSCRIPT(?:\s|$)/iu.test(error.message.trim());
}

export function createRedisScriptExecutor(
  redis: Pick<Redis, 'createScript'>,
  source: string,
): RedisScriptExecutor {
  const script = redis.createScript<unknown>(source);

  return {
    execute(keys, args) {
      const scriptKeys = [...keys];
      const scriptArgs = [...args];
      return runPromise(portStep(() => script.evalsha(scriptKeys, scriptArgs)).pipe(
        Effect.catchIf(isExplicitNoScriptError, () => portStep(() => script.eval(scriptKeys, scriptArgs))),
      ));
    },
  };
}
