import 'server-only';

import { errors, type Redis } from '@upstash/redis';
import { APPLAUSE_WRITE_SCRIPT } from './write-script';

export interface ApplauseScriptExecutor {
  execute(keys: readonly string[], args: readonly string[]): Promise<unknown>;
}

export type ApplauseWriteExecutor = ApplauseScriptExecutor;

export function isExplicitNoScriptError(error: unknown): boolean {
  return error instanceof errors.UpstashError
    && /^(?:Command failed:\s*)?NOSCRIPT(?:\s|$)/iu.test(error.message.trim());
}

export function createApplauseScriptExecutor(
  redis: Pick<Redis, 'createScript'>,
  source: string,
): ApplauseScriptExecutor {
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

export function createApplauseWriteExecutor(
  redis: Pick<Redis, 'createScript'>,
  source = APPLAUSE_WRITE_SCRIPT,
): ApplauseWriteExecutor {
  return createApplauseScriptExecutor(redis, source);
}
