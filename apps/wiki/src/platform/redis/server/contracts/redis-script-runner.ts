import 'server-only';

export interface RedisScriptExecutor {
  execute(keys: readonly string[], args: readonly string[]): Promise<unknown>;
}

/** Provider-neutral cached Lua execution capability. */
export interface RedisScriptRunner {
  createScript(source: string): RedisScriptExecutor;
}
