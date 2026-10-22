import 'server-only';

import { parseRedisRestConfigSchema, type RedisRestConfig } from '@/platform/redis';

export type { RedisRestConfig } from '@/platform/redis';

export class RedisRestConfigError extends Error {
  /** Names of the missing or malformed variables; values are never kept. */
  constructor(readonly invalidVariables: readonly string[], options?: ErrorOptions) {
    super('Redis REST runtime is unavailable', options);
    this.name = 'RedisRestConfigError';
  }
}

export function readRedisRestConfig(
  env: Record<string, string | undefined> = process.env,
): RedisRestConfig {
  const { config, invalidVariables } = parseRedisRestConfigSchema(env);
  if (!config) throw new RedisRestConfigError(invalidVariables);
  return config;
}
