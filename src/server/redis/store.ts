import type { RedisScriptExecutor } from './script-executor';

/** Provider-neutral Redis capabilities used by server-side repositories. */
export interface RedisStore {
  hmget<T extends Record<string, unknown>>(
    key: string,
    ...fields: string[]
  ): Promise<T | null>;
  createScript(source: string): RedisScriptExecutor;
}
