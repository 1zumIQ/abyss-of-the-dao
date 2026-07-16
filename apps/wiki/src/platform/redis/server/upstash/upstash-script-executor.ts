import 'server-only';

import { errors, type Redis } from '@upstash/redis';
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
    async execute(keys, args) {
      const scriptKeys = [...keys];
      const scriptArgs = [...args];
      try {
        return await script.evalsha(scriptKeys, scriptArgs);
      } catch (error) {
        if (!isExplicitNoScriptError(error)) throw error;
        return script.eval(scriptKeys, scriptArgs);
      }
    },
  };
}
